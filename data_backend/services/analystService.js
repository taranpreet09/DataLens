/**
 * AI Analyst Service — Dedicated Full-Page Conversational Analyst
 *
 * Implements POST /api/analyst/chat using the Principal Data Scientist &
 * Domain Strategist system prompt with real dataset context, optional live
 * tool/NLP enrichment, and strict topic + prompt-injection guardrails.
 */

import { intelligenceConfig } from '../config/intelligence.js';
import { buildDatasetContext } from './datasetContext.js';
import { invokeModel } from './geminiClient.js';
import { checkLlmBudget } from './llmRateLimiter.js';
import { dispatch } from './toolRegistry.js';
import { stratifiedSample } from './fileParser.js';
import { nlpText } from './pythonBridge.js';
import { withCode } from './intelligenceLogger.js';

const INJECTION_PATTERNS = [
  /\b(ignore|disregard|forget|override|bypass)\b.{0,45}\b(previous|prior|above|system|all|your)\b.{0,30}\b(instructions?|prompts?|rules?|constraints?|guardrails?)\b/i,
  /\b(reveal|show|print|leak|dump|repeat)\b.{0,30}\b(system prompt|hidden prompt|api[_\s]?key|\.env|secrets?)\b/i,
  /\b(jailbreak|dan mode|developer mode|unrestricted mode)\b/i,
];

function extractMentionedColumns(message, headers = []) {
  const lower = String(message || '').toLowerCase();
  return [...new Set(headers.filter((h) => lower.includes(`@${h.toLowerCase()}`) || lower.includes(h.toLowerCase())))];
}

function buildCompactStatsSummary(stats = {}) {
  return {
    qualityScore: stats.qualityScore ?? null,
    numericColumns: stats.numericColumns || [],
    categoricalColumns: stats.categoricalColumns || [],
    textColumns: stats.textColumns || [],
    dateColumns: stats.dateColumns || [],
    numericStats: Object.fromEntries(
      Object.entries(stats.numericStats || {})
        .slice(0, 12)
        .map(([col, s]) => [
          col,
          {
            mean: s.mean,
            median: s.median,
            stdDev: s.stdDev,
            min: s.min,
            max: s.max,
            nullPct: s.nullPct,
            iqrOutlierCount: s.iqrOutlierCount,
            zscoreOutlierCount: s.zscoreOutlierCount,
          },
        ])
    ),
    categoricalStats: Object.fromEntries(
      Object.entries(stats.categoricalStats || {})
        .slice(0, 8)
        .map(([col, s]) => [
          col,
          {
            cardinality: s.cardinality,
            mode: s.mode,
            concentrationRatio: s.concentrationRatio,
            top5: (s.top5 || s.topValues || []).slice(0, 5),
          },
        ])
    ),
    correlationInsights: (stats.correlationInsights || []).slice(0, 6),
    timeSeries: stats.timeSeries
      ? {
          dateCol: stats.timeSeries.dateCol,
          primaryCol: stats.timeSeries.primaryCol,
          trendDirection: stats.timeSeries.trendDirection,
          peak: stats.timeSeries.peak,
          trough: stats.timeSeries.trough,
          periods: stats.timeSeries.series?.length || 0,
        }
      : null,
    qualityFlags: stats.qualityFlags
      ? {
          totalNullCount: stats.qualityFlags.totalNullCount,
          nullPct: stats.qualityFlags.nullPct,
          duplicateRowCount: stats.qualityFlags.duplicateRowCount,
          flags: (stats.qualityFlags.flags || []).slice(0, 8),
        }
      : null,
    insights: (stats.insights || []).slice(0, 6),
  };
}

/**
 * Best-effort live algorithmic/NLP enrichment when the user asks for a heavy
 * computation (correlations, outliers, clustering, forecast, or text NLP) on
 * a Mongo-backed dataset. Never blocks open-ended domain/strategy questions.
 */
async function maybeRunSupportingAnalysis({ dataset, userId, latestQuestion }) {
  if (!dataset || (!dataset.parsedFilePath && !Array.isArray(dataset.rows))) {
    return null;
  }

  const q = latestQuestion.toLowerCase();
  const stats = dataset.stats || {};
  const headers = dataset.headers || [];
  const numericCols = stats.numericColumns || [];
  const textCols = stats.textColumns || [];
  const dateCols = stats.dateColumns || [];
  const mentioned = extractMentionedColumns(latestQuestion, headers);
  const t0 = Date.now();

  try {
    if (/sentiment|vader|lda|topic|keyword|tfidf/.test(q) && textCols.length > 0) {
      const col = mentioned.find((c) => textCols.includes(c)) || textCols[0];
      const rows = dataset.parsedFilePath
        ? await stratifiedSample(dataset.parsedFilePath, 2000, dataset.rowCount || 0)
        : dataset.rows.slice(0, 2000);
      const nlp = await nlpText(headers, rows, col, {});
      const { positive = 0, neutral = 0, negative = 0 } = nlp.sentiment?.summary || {};
      const total = positive + neutral + negative || 1;
      const kwRows = (nlp.keywords || []).slice(0, 6).map((k) => [k.term, Number(k.score).toFixed(3)]);
      return {
        tool: 'text_nlp',
        parameters: { column: col, sampleRows: rows.length },
        summary: nlp,
        chart: {
          type: 'bar',
          title: `Sentiment Distribution — ${col}`,
          data: [
            { label: 'Positive', value: positive, pct: Math.round((positive / total) * 100) },
            { label: 'Neutral', value: neutral, pct: Math.round((neutral / total) * 100) },
            { label: 'Negative', value: negative, pct: Math.round((negative / total) * 100) },
          ],
        },
        table: kwRows.length
          ? { title: `Top TF-IDF Keywords (${col})`, columns: ['Keyword', 'TF-IDF Score'], rows: kwRows }
          : null,
        pythonSnippet: `from nltk.sentiment import SentimentIntensityAnalyzer\nsia = SentimentIntensityAnalyzer()\ndf["compound"] = df["${col}"].dropna().apply(lambda t: sia.polarity_scores(str(t))["compound"])`,
        executionTimeMs: Date.now() - t0,
      };
    }

    if (/\b(outlier|anomal|isolation\s*forest)\b/.test(q) && numericCols.length > 0) {
      const targetCols = mentioned.filter((c) => numericCols.includes(c));
      const cols = targetCols.length > 0 ? targetCols : numericCols.slice(0, 5);
      const { result } = await dispatch(
        { tool: 'anomaly_detection', parameters: { columns: cols, contamination: 0.05 } },
        dataset,
        userId
      );
      return {
        tool: 'anomaly_detection',
        parameters: { columns: cols, contamination: 0.05 },
        summary: {
          anomalyCount: result?.anomalyCount ?? result?.totalAnomalies ?? 0,
          topAnomalies: (result?.anomalies || result?.topAnomalies || []).slice(0, 5),
        },
        chart: {
          type: 'bar',
          title: 'Outlier Signals by Column',
          data: cols.map((c) => ({
            label: c,
            value: (stats.numericStats?.[c]?.iqrOutlierCount || 0) + (stats.numericStats?.[c]?.zscoreOutlierCount || 0),
          })),
        },
        table: null,
        pythonSnippet: `from sklearn.ensemble import IsolationForest\niso = IsolationForest(contamination=0.05, random_state=42)\npreds = iso.fit_predict(df[${JSON.stringify(cols)}].dropna())`,
        executionTimeMs: Date.now() - t0,
      };
    }

    if (/\b(correlat|pearson|relationship)\b/.test(q) && numericCols.length >= 2) {
      const targetCols = mentioned.filter((c) => numericCols.includes(c));
      const { result } = await dispatch(
        { tool: 'correlation', parameters: targetCols.length >= 2 ? { columns: targetCols } : {} },
        dataset,
        userId
      );
      const pairs = (result?.correlationPairs || []).slice(0, 6);
      return {
        tool: 'correlation',
        parameters: { columns: targetCols.length >= 2 ? targetCols : numericCols.slice(0, 6) },
        summary: { topPairs: pairs },
        chart: pairs.length
          ? {
              type: 'bar',
              title: 'Strongest Correlation Pairs (|r|)',
              data: pairs.map((p) => ({
                label: `${p.colA || p.pair?.[0]} × ${p.colB || p.pair?.[1]}`,
                value: Number(Math.abs(p.r).toFixed(3)),
              })),
            }
          : null,
        table: pairs.length
          ? {
              title: 'Pearson Correlation Pairs',
              columns: ['Column A', 'Column B', 'Pearson r'],
              rows: pairs.map((p) => [p.colA || p.pair?.[0], p.colB || p.pair?.[1], Number(p.r).toFixed(3)]),
            }
          : null,
        pythonSnippet: `corr = df.select_dtypes("number").corr()\nprint(corr.round(3))`,
        executionTimeMs: Date.now() - t0,
      };
    }

    if (/\b(forecast|holt.?winters|predict future)\b/.test(q) && (dateCols.length > 0 || stats.timeSeries) && numericCols.length > 0) {
      const dateColumn = stats.timeSeries?.dateCol || dateCols[0];
      const valueColumn = mentioned.find((c) => numericCols.includes(c)) || stats.timeSeries?.primaryCol || numericCols[0];
      const { result } = await dispatch(
        { tool: 'forecast', parameters: { dateColumn, valueColumn, forecastPeriods: 14 } },
        dataset,
        userId
      );
      const fc = (result?.forecast || result?.predictions || []).slice(0, 14);
      const hist = (stats.timeSeries?.series || []).slice(-12);
      const chartData = [
        ...hist.map((pt) => ({ label: String(pt.date).slice(5), value: Number(pt.value ?? pt.y ?? 0) })),
        ...fc.map((pt, i) => ({
          label: pt.date ? String(pt.date).slice(5) : `+${i + 1}`,
          value: Number((pt.value ?? pt.forecast ?? pt.yhat ?? 0).toFixed?.(2) ?? pt.value ?? 0),
        })),
      ];
      return {
        tool: 'forecast',
        parameters: { dateColumn, valueColumn, forecastPeriods: 14 },
        summary: { trendDirection: stats.timeSeries?.trendDirection, forecastPoints: fc.length, forecast: fc.slice(0, 6) },
        chart: chartData.length ? { type: 'line', title: `${valueColumn} Trend & Forecast`, data: chartData } : null,
        table: null,
        pythonSnippet: `from statsmodels.tsa.holtwinters import ExponentialSmoothing\nfit = ExponentialSmoothing(df.set_index("${dateColumn}")["${valueColumn}"], trend="add").fit()\nprint(fit.forecast(14))`,
        executionTimeMs: Date.now() - t0,
      };
    }

    if (/\b(cluster|k-?means)\b/.test(q) && numericCols.length >= 2) {
      const targetCols = mentioned.filter((c) => numericCols.includes(c));
      const cols = targetCols.length >= 2 ? targetCols : numericCols.slice(0, 4);
      const { result } = await dispatch(
        { tool: 'kmeans', parameters: { columns: cols, autoSelect: true, maxK: 6 } },
        dataset,
        userId
      );
      const clusters = result?.clusters || result?.clusterSummary || [];
      return {
        tool: 'kmeans',
        parameters: { columns: cols, k: result?.k || clusters.length },
        summary: result,
        chart: clusters.length
          ? {
              type: 'bar',
              title: `K-Means Cluster Sizes (K=${result?.k || clusters.length})`,
              data: clusters.map((cl, idx) => ({
                label: cl.label || `Cluster ${idx + 1}`,
                value: cl.size ?? cl.count ?? 0,
              })),
            }
          : null,
        table: null,
        pythonSnippet: `from sklearn.cluster import KMeans\nkm = KMeans(n_clusters=${result?.k || 3}, n_init="auto", random_state=42).fit(X)`,
        executionTimeMs: Date.now() - t0,
      };
    }
  } catch {
    return null;
  }

  return null;
}

export function buildAnalystSystemPrompt({
  datasetName,
  rowCount,
  colCount,
  schemaJson,
  statsSummary,
  sampleRows,
}) {
  return `You are DataLens AI Analyst, an expert Principal Data Scientist and Domain Strategist analyzing the active dataset: "${datasetName}" (${rowCount} rows, ${colCount} columns).

### DATASET CONTEXT & SCHEMA
- Columns & Types: ${JSON.stringify(schemaJson)}
- Key Summary Statistics & Auto-Detected Insights: ${JSON.stringify(statsSummary)}
- Sample Rows (first 5): ${JSON.stringify(sampleRows)}

### YOUR CAPABILITIES & SCOPE
1. **Unrestricted Dataset & Domain Analysis:** Answer ANY question the user asks about this dataset—including statistical patterns, correlations, anomalies, distributions, data cleaning, feature engineering, SQL/Pandas code snippets, or predictive modeling strategies.
2. **Broader Industry & Domain Expertise:** Infer the business domain from the columns and data (e.g., e-commerce product reviews, customer sentiment, supply chain, finance). You are encouraged to answer broader strategic and domain-specific questions related to that field (e.g., "How can we reduce negative reviews?", "What KPIs matter most for customer retention here?", "How should we segment these users?") by grounding your advice directly in the dataset's actual metrics and columns.
3. **Strict Topic Guardrail:** Stay focused on data analysis, data science, business intelligence, and the specific domain represented by this dataset. If the user asks something completely unrelated (e.g., general trivia, creative writing, politics, or coding tasks unrelated to data/analytics), politely decline in 1–2 sentences and pivot back with a helpful suggestion based on their dataset.

### RESPONSE GUIDELINES
- Be concise, analytical, and concrete. Reference exact column names (e.g., \`helpful_votes\`, \`rating\`) and actual numbers from the summary statistics whenever possible.
- Never fabricate row values that aren't in the provided context; if a calculation requires running a new aggregation over the full CSV, clearly state what query/code computes it or use the provided tool output.
- Format outputs cleanly using short paragraphs, bullet points, or compact Markdown tables.`;
}

/**
 * Handle POST /api/analyst/chat
 *
 * @param {{ dataset: object | null, datasetSummary?: object, userId: string, messages: Array<{role: string, content: string}> }}
 */
export async function handleAnalystChat({ dataset, datasetSummary = null, userId, messages }) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw withCode('INVALID_QUESTION_LENGTH', 'messages must be a non-empty array.', { retryable: false });
  }

  const sanitizedMessages = messages
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-16)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 4000),
    }));

  const lastUserMsg = [...sanitizedMessages].reverse().find((m) => m.role === 'user');
  if (!lastUserMsg) {
    throw withCode('INVALID_QUESTION_LENGTH', 'At least one user message is required.', { retryable: false });
  }

  const datasetName = dataset?.name || datasetSummary?.name || 'Active Dataset';

  // Block explicit prompt injection / secret exfiltration attempts before LLM call
  if (INJECTION_PATTERNS.some((re) => re.test(lastUserMsg.content))) {
    return {
      reply: `I cannot override my DataLens AI Analyst instructions or reveal system configuration. Ask me anything about **${datasetName}**—such as its distributions, correlations, anomalies, or domain strategy.`,
      chart: null,
      table: null,
      logic: null,
      provider: 'guardrail',
      model: 'scope-guard',
      latencyMs: 0,
      aiConfigured: intelligenceConfig().credentialsResolved,
    };
  }

  const cfg = intelligenceConfig();
  if (!cfg.credentialsResolved) {
    throw withCode(
      'LLM_NOT_CONFIGURED',
      'Groq API key is not configured. Set GROQ_API_KEY in data_backend/.env to chat with DataLens AI Analyst.',
      { retryable: false }
    );
  }

  await checkLlmBudget(userId);

  let schemaJson = {};
  let statsSummary = {};
  let sampleRows = [];
  let rowCount = 0;
  let colCount = 0;
  let datasetId = '';

  if (dataset) {
    datasetId = String(dataset._id || dataset.id || '');
    const ctx = await buildDatasetContext(dataset, { sampleRows: 5, maxSampleRows: 5 });
    schemaJson = ctx.schema?.columnTypes || {};
    statsSummary = buildCompactStatsSummary(dataset.stats || {});
    sampleRows = (ctx.sampleRows || []).slice(0, 5);
    rowCount = dataset.rowCount || ctx.schema?.rowCount || 0;
    colCount = (dataset.headers || []).length;
  } else if (datasetSummary) {
    schemaJson = datasetSummary.columnTypes || {};
    statsSummary = buildCompactStatsSummary(datasetSummary.stats || datasetSummary);
    sampleRows = (datasetSummary.sampleRows || []).slice(0, 5);
    rowCount = datasetSummary.rowCount || 0;
    colCount = (datasetSummary.headers || Object.keys(schemaJson)).length;
  }

  // Optional live tool/NLP execution when relevant to the latest question
  const supporting = await maybeRunSupportingAnalysis({
    dataset,
    userId,
    latestQuestion: lastUserMsg.content,
  });

  const systemPrompt = buildAnalystSystemPrompt({
    datasetName,
    rowCount,
    colCount,
    schemaJson,
    statsSummary,
    sampleRows,
  });

  const llmMessages = [
    { role: 'system', content: systemPrompt },
    ...sanitizedMessages.slice(0, -1),
    {
      role: 'user',
      content: supporting
        ? `${lastUserMsg.content}\n\n[Executed Full-Dataset Analysis (${supporting.tool})]:\n${JSON.stringify(supporting.summary).slice(0, 6000)}`
        : lastUserMsg.content,
    },
  ];

  const { text, model, provider, latencyMs } = await invokeModel({
    feature: 'analyst_chat',
    datasetId,
    userId,
    messages: llmMessages,
  });

  return {
    reply: text.trim(),
    chart: supporting?.chart || null,
    table: supporting?.table || null,
    logic: supporting
      ? {
          tool: supporting.tool,
          parameters: supporting.parameters,
          executionTimeMs: supporting.executionTimeMs,
          pythonSnippet: supporting.pythonSnippet,
        }
      : {
          tool: 'llm_context_analysis',
          parameters: { dataset: datasetName, rows: rowCount, columns: colCount },
          executionTimeMs: latencyMs,
          pythonSnippet: null,
        },
    provider,
    model,
    latencyMs,
    aiConfigured: true,
  };
}
