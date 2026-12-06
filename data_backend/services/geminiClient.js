/**
 * LLM Client — supports xAI Grok, Groq (OpenAI-compatible), and Google Gemini.
 *
 * Maintains the `invokeModel` interface so all Intelligence Layer services
 * (nlQueryService, narrativeService, aiInsightsService) work across providers.
 */

import { GoogleGenerativeAI } from '@google/generative-ai';
import { intelligenceConfig } from '../config/intelligence.js';
import { logEvent, withCode } from './intelligenceLogger.js';

// ─── Constants ────────────────────────────────────────────────────────────────

const MAX_PAYLOAD_BYTES = 200_000;
const RETRY_BASE_MS = 500;
const MAX_ATTEMPTS = 3;

// ─── Gemini Singleton ─────────────────────────────────────────────────────────

let _genAI = null;
let _model = null;
let _cachedGeminiKey = null;
let _cachedGeminiModel = null;

function getGeminiModel(apiKey, modelId) {
  if (_model && _cachedGeminiKey === apiKey && _cachedGeminiModel === modelId) {
    return _model;
  }
  _genAI = new GoogleGenerativeAI(apiKey);
  _model = _genAI.getGenerativeModel({ model: modelId });
  _cachedGeminiKey = apiKey;
  _cachedGeminiModel = modelId;
  return _model;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryable(err) {
  const status = err?.status;
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = err?.message || '';
  if (msg.includes('429') || msg.includes('quota') || msg.includes('rate')) return true;
  if (msg.includes('500') || msg.includes('503') || msg.includes('unavailable') || msg.includes('timeout')) return true;
  return false;
}

function normalizeMessages(messages) {
  return messages.map((msg) => {
    const text = typeof msg.content === 'string'
      ? msg.content
      : Array.isArray(msg.content)
        ? msg.content.map((b) => b.text || '').join('\n')
        : JSON.stringify(msg.content);
    const role = msg.role === 'assistant' || msg.role === 'system' ? msg.role : 'user';
    return { role, content: text };
  });
}

function messagesToGeminiContent(messages) {
  const parts = [];
  for (const msg of normalizeMessages(messages)) {
    if (msg.role === 'system' || msg.role === 'user') {
      parts.push(msg.content);
    } else if (msg.role === 'assistant') {
      parts.push(`Assistant: ${msg.content}`);
    }
  }
  return parts.join('\n\n');
}

async function invokeOpenAICompatible({ baseUrl, apiKey, modelId, messages, timeoutMs }) {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: modelId,
      messages: normalizeMessages(messages),
      temperature: 0.25,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiMsg = data?.error?.message || data?.message || `HTTP ${res.status}`;
    const err = new Error(apiMsg);
    err.status = res.status;
    throw err;
  }

  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('Empty response received from LLM provider');
  }
  return {
    text,
    usage: data?.usage || null,
  };
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Invoke configured LLM (Grok, Groq, or Gemini) with retry & structured logging.
 */
export async function invokeModel({
  feature,
  messages,
  datasetId = null,
  userId = null,
  modelOverride = null,
}) {
  const cfg = intelligenceConfig();
  const modelId = modelOverride || cfg.modelId;

  // ── Credential check ──────────────────────────────────────────────────────
  if (!cfg.credentialsResolved || !cfg.apiKey) {
    logEvent({
      event: 'llm.invoke',
      feature,
      userId,
      datasetId,
      model: modelId,
      provider: cfg.provider,
      outcome: 'not_configured',
    });
    throw withCode(
      'LLM_NOT_CONFIGURED',
      'LLM API key is not configured. Set GROQ_API_KEY (or GEMINI_API_KEY) in data_backend/.env.',
      { retryable: false }
    );
  }

  // ── Payload size guard ────────────────────────────────────────────────────
  const serializedPrompt = messagesToGeminiContent(messages);
  if (serializedPrompt.length > MAX_PAYLOAD_BYTES) {
    logEvent({
      event: 'llm.invoke',
      feature,
      userId,
      datasetId,
      model: modelId,
      provider: cfg.provider,
      outcome: 'payload_too_large',
      payloadBytes: serializedPrompt.length,
    });
    throw withCode(
      'PAYLOAD_TOO_LARGE',
      `Prompt is ${serializedPrompt.length} bytes, exceeding the 200 KB limit`,
      { retryable: false }
    );
  }

  // ── Retry loop ────────────────────────────────────────────────────────────
  const start = Date.now();
  let lastErr = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      let text;
      let inputTokensEstimate = Math.ceil(serializedPrompt.length / 4);
      let outputTokensEstimate = 0;

      if (cfg.provider === 'gemini') {
        const model = getGeminiModel(cfg.apiKey, modelId);
        const result = await model.generateContent(serializedPrompt);
        const response = await result.response;
        text = response.text();
        outputTokensEstimate = Math.ceil(text.length / 4);
      } else {
        const out = await invokeOpenAICompatible({
          baseUrl: cfg.baseUrl,
          apiKey: cfg.apiKey,
          modelId,
          messages,
          timeoutMs: cfg.timeoutMs,
        });
        text = out.text;
        inputTokensEstimate = out.usage?.prompt_tokens ?? inputTokensEstimate;
        outputTokensEstimate = out.usage?.completion_tokens ?? Math.ceil(text.length / 4);
      }

      const latencyMs = Date.now() - start;

      logEvent({
        event: 'llm.invoke',
        feature,
        userId,
        datasetId,
        provider: cfg.provider,
        model: modelId,
        inputTokensEstimate,
        outputTokensEstimate,
        latencyMs,
        attempts: attempt + 1,
        outcome: 'success',
      });

      return {
        text,
        model: modelId,
        provider: cfg.provider,
        latencyMs,
        inputTokensEstimate,
        outputTokensEstimate,
      };
    } catch (err) {
      lastErr = err;

      if (!isRetryable(err)) break;

      if (attempt < MAX_ATTEMPTS - 1) {
        await sleep(RETRY_BASE_MS * 2 ** attempt);
      }
    }
  }

  // All attempts exhausted
  const latencyMs = Date.now() - start;
  logEvent({
    event: 'llm.invoke',
    feature,
    userId,
    datasetId,
    provider: cfg.provider,
    model: modelId,
    latencyMs,
    attempts: MAX_ATTEMPTS,
    outcome: 'error',
    errorName: lastErr?.message?.slice(0, 100),
  });

  if (lastErr?.name === 'TimeoutError' || lastErr?.name === 'AbortError') {
    throw withCode(
      'LLM_TIMEOUT',
      'LLM request timed out. Please try again.',
      { retryable: true }
    );
  }

  const errMsg = lastErr?.message || '';
  const isRateLimit =
    lastErr?.status === 429 ||
    errMsg.includes('429') ||
    errMsg.toLowerCase().includes('quota') ||
    errMsg.toLowerCase().includes('rate');

  if (isRateLimit) {
    const retryMatch = errMsg.match(/retry in (\d+(?:\.\d+)?)\s*s/i);
    const retryAfterSeconds = retryMatch ? Math.ceil(parseFloat(retryMatch[1])) : 60;

    throw withCode(
      'LLM_RATE_LIMITED',
      'API rate limit exceeded. Please wait before trying again.',
      { retryable: true, retryAfterSeconds }
    );
  }

  throw withCode(
    'LLM_ERROR',
    lastErr?.message || 'LLM invocation failed after retries',
    { retryable: false }
  );
}

export function _resetClient() {
  _genAI = null;
  _model = null;
  _cachedGeminiKey = null;
  _cachedGeminiModel = null;
}
