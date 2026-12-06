// Configuration loader for the Intelligence Layer.
//
// Reads relevant environment variables on every call so tests (and operators
// changing the environment at runtime) see the latest values.

const DEFAULT_GROK_MODEL_ID = 'grok-3-mini';
const DEFAULT_GROQ_MODEL_ID = 'openai/gpt-oss-120b';
const DEFAULT_GEMINI_MODEL_ID = 'gemini-2.5-flash';
const DEFAULT_GROK_BASE_URL = 'https://api.x.ai/v1';
const DEFAULT_GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
const DEFAULT_TOKEN_BUDGET = 12000;
const DEFAULT_TIMEOUT_MS = 60000;

function isRealValue(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.toLowerCase().startsWith('your_')) return false;
  return true;
}

function parsePositiveInt(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

export function intelligenceConfig() {
  const env = process.env;

  const enabled =
    (env.INTELLIGENCE_LAYER_ENABLED ?? 'true').toLowerCase() !== 'false';

  const grokKey = [env.GROK_API_KEY, env.XAI_API_KEY].find(isRealValue)?.trim() || null;
  const groqKey = isRealValue(env.GROQ_API_KEY) ? env.GROQ_API_KEY.trim() : null;
  const geminiKey = isRealValue(env.GEMINI_API_KEY) ? env.GEMINI_API_KEY.trim() : null;

  const explicitProvider = (env.LLM_PROVIDER || '').trim().toLowerCase();

  let provider = 'groq';
  if (explicitProvider === 'gemini' || explicitProvider === 'grok' || explicitProvider === 'groq') {
    provider = explicitProvider;
  } else if (groqKey) {
    provider = 'groq';
  } else if (grokKey) {
    provider = grokKey.startsWith('gsk_') ? 'groq' : 'grok';
  } else if (geminiKey) {
    provider = 'gemini';
  }

  let apiKey = null;
  let baseUrl = null;
  let modelId = DEFAULT_GROQ_MODEL_ID;

  if (provider === 'groq') {
    apiKey = groqKey || (grokKey?.startsWith('gsk_') ? grokKey : null);
    baseUrl = isRealValue(env.GROQ_BASE_URL || env.GROK_BASE_URL)
      ? (env.GROQ_BASE_URL || env.GROK_BASE_URL).trim().replace(/\/+$/, '')
      : DEFAULT_GROQ_BASE_URL;
    modelId = isRealValue(env.GROQ_MODEL_ID)
      ? env.GROQ_MODEL_ID.trim()
      : isRealValue(env.GROK_MODEL_ID)
        ? env.GROK_MODEL_ID.trim()
        : DEFAULT_GROQ_MODEL_ID;
  } else if (provider === 'gemini') {
    apiKey = geminiKey;
    modelId = isRealValue(env.GEMINI_MODEL_ID)
      ? env.GEMINI_MODEL_ID.trim()
      : DEFAULT_GEMINI_MODEL_ID;
  } else {
    apiKey = grokKey;
    baseUrl = isRealValue(env.GROK_BASE_URL)
      ? env.GROK_BASE_URL.trim().replace(/\/+$/, '')
      : DEFAULT_GROK_BASE_URL;
    modelId = isRealValue(env.GROK_MODEL_ID)
      ? env.GROK_MODEL_ID.trim()
      : DEFAULT_GROK_MODEL_ID;
  }

  const tokenBudget = parsePositiveInt(env.GEMINI_TOKEN_BUDGET || env.LLM_TOKEN_BUDGET, DEFAULT_TOKEN_BUDGET);
  const timeoutMs = parsePositiveInt(env.GEMINI_TIMEOUT_MS || env.LLM_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);

  const credentialsResolved = Boolean(apiKey);

  return {
    enabled,
    provider,
    apiKey,
    baseUrl,
    modelId,
    tokenBudget,
    timeoutMs,
    credentialsResolved,
  };
}

