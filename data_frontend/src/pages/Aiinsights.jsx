import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Database,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useDataset } from '../context/DatasetContext';
import { intelligenceApi } from '../lib/api';
import ProactiveInsightsStrip from '../components/intelligence/ProactiveInsightsStrip';
import DeepDiveVisualInsights from '../components/intelligence/DeepDiveVisualInsights';

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDateOrRowLabel(rawLabel, fallbackIndex = null) {
  if (rawLabel === null || rawLabel === undefined || rawLabel === '') {
    return fallbackIndex != null ? `Row ${fallbackIndex + 1}` : '—';
  }
  const s = String(rawLabel).trim();
  if (/^\d+$/.test(s)) return `Row ${s}`;
  // Guard against JS Date("159") parsing numeric indices as year 0159 ("Jan 159")
  const bogusYearMatch = s.match(/^[A-Za-z]{3,9}\s+(\d{1,3})$/);
  if (bogusYearMatch) return `Row ${bogusYearMatch[1]}`;
  return s;
}

function buildLocalFallbackInsights(ds) {
  const stats = ds?.stats || {};
  const headers = ds?.headers || [];
  const numericCols = stats.numericColumns || [];
  const textCols = stats.textColumns || [];
  const catCols = stats.categoricalColumns || [];
  const cards = [];

  if (textCols.length > 0) {
    cards.push({
      id: 'local-sentiment',
      category: 'sentiment',
      badge: 'Sentiment',
      title: `${textCols[0]} Text Signals`,
      metric: `${textCols.length} Text Col${textCols.length > 1 ? 's' : ''}`,
      summary: `Free-text field "${textCols[0]}" is ready for sentiment polarity, topics, and keyword extraction across ${(ds.rowCount || 0).toLocaleString()} rows.`,
      followUpPrompt: `Analyze review sentiment, key topics, and negative drivers in @${textCols[0]}`,
    });
  } else if (
    stats.timeSeries?.series?.length > 1 &&
    !/(^id$|_id$|id$|^index$|_index$)/i.test(String(stats.timeSeries.dateCol || ''))
  ) {
    const ts = stats.timeSeries;
    const peakLabel = formatDateOrRowLabel(ts.peak?.date, ts.peak?.index);
    const prep = peakLabel.startsWith('Row ') ? 'at' : 'on';
    cards.push({
      id: 'local-trend',
      category: 'trend',
      badge: 'Trend',
      title: `${ts.primaryCol} Trajectory`,
      metric: String(ts.trendDirection || 'Steady'),
      summary: `Across ${ts.series.length} periods, ${ts.primaryCol} peaked at ${ts.peak?.value?.toLocaleString() ?? '—'} ${prep} ${peakLabel}.`,
      followUpPrompt: `Forecast future values and seasonality for @${ts.primaryCol}`,
    });
  } else if (catCols.length > 0) {
    const c0 = catCols[0];
    const cs = stats.categoricalStats?.[c0];
    cards.push({
      id: 'local-seg-primary',
      category: 'segment',
      badge: 'Segment',
      title: `${c0} Breakdown`,
      metric: `${cs?.cardinality ?? '—'} Groups`,
      summary: `Top value "${cs?.mode ?? '—'}" accounts for ${cs?.concentrationRatio ?? '—'}% of all records.`,
      followUpPrompt: `Break down key metrics and distribution across @${c0}`,
    });
  }

  if (stats.correlationInsights?.length > 0) {
    const top = stats.correlationInsights[0];
    cards.push({
      id: 'local-corr',
      category: 'correlation',
      badge: 'Correlation',
      title: 'Strongest Numeric Link',
      metric: top.r != null ? `r = ${Number(top.r).toFixed(2)}` : 'Detected',
      summary: top.text || 'Strong linear relationship detected between numeric variables in the dataset.',
      followUpPrompt: 'Show top correlations and regression drivers in this dataset',
    });
  } else if (catCols.length > 1) {
    const c1 = catCols[1];
    const cs = stats.categoricalStats?.[c1];
    cards.push({
      id: 'local-seg',
      category: 'segment',
      badge: 'Segment',
      title: `${c1} Concentration`,
      metric: `${cs?.cardinality ?? '—'} Groups`,
      summary: `Top value "${cs?.mode ?? '—'}" accounts for ${cs?.concentrationRatio ?? '—'}% of all records.`,
      followUpPrompt: `Break down category distribution and key metrics across @${c1}`,
    });
  }

  let outlierCol = numericCols[0];
  let maxOut = 0;
  for (const col of numericCols) {
    const s = stats.numericStats?.[col];
    const c = (s?.iqrOutlierCount || 0) + (s?.zscoreOutlierCount || 0);
    if (c > maxOut) {
      maxOut = c;
      outlierCol = col;
    }
  }
  if (outlierCol) {
    cards.push({
      id: 'local-anomaly',
      category: 'anomaly',
      badge: maxOut > 0 ? 'Anomaly Signal' : 'Key Metric',
      title: maxOut > 0 ? `Outliers in ${outlierCol}` : `${outlierCol} Benchmark`,
      metric:
        maxOut > 0
          ? `${maxOut} Flagged`
          : `μ = ${stats.numericStats?.[outlierCol]?.mean?.toLocaleString() ?? '—'}`,
      summary:
        maxOut > 0
          ? `${outlierCol} shows ${maxOut} statistical outliers—the highest concentration in the dataset.`
          : `Numeric distribution profiled across ${(ds.rowCount || 0).toLocaleString()} records.`,
      followUpPrompt: `Find outliers and anomalies in @${outlierCol} and explain what might cause them`,
    });
  }

  const qScore = stats.qualityScore ?? 100;
  cards.push({
    id: 'local-quality',
    category: 'quality',
    badge: 'Data Health',
    title: 'Quality & Integrity',
    metric: `${qScore}/100`,
    summary:
      (stats.qualityFlags?.totalNullCount || 0) > 0 || (stats.qualityFlags?.duplicateRowCount || 0) > 0
        ? `${stats.qualityFlags.nullPct ?? 0}% missing cells and ${stats.qualityFlags.duplicateRowCount ?? 0} duplicate rows across ${headers.length} columns.`
        : `Clean structure across ${headers.length} columns with minimal missingness or formatting noise.`,
    followUpPrompt: 'Audit data quality issues, missing values, and recommended cleaning steps',
  });

  return cards.slice(0, 4);
}

// ── Main Component ────────────────────────────────────────────────────────────

export default function AIInsights() {
  const { activeDataset, datasets, setActive } = useDataset();
  const readyDatasets = useMemo(
    () => datasets.filter((d) => d.status === 'ready'),
    [datasets]
  );

  return (
    <AiInsightsDiscovery
      key={activeDataset?.id || 'empty'}
      ds={activeDataset}
      readyDatasets={readyDatasets}
      setActive={setActive}
    />
  );
}

function AiInsightsDiscovery({ ds, readyDatasets, setActive }) {
  const navigate = useNavigate();
  const stats = ds?.stats;

  const [insights, setInsights] = useState(() => (ds ? buildLocalFallbackInsights(ds) : []));
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [nlpData, setNlpData] = useState(null);

  const loadProactiveInsights = useCallback(
    async (regenerate = false) => {
      if (!ds?.dbId) return;

      setInsightsLoading(true);
      try {
        const data = await intelligenceApi.proactiveInsights(ds.dbId, regenerate);
        setInsights(data.insights || buildLocalFallbackInsights(ds));
        setAiConfigured(Boolean(data.aiConfigured));
      } catch {
        setInsights(buildLocalFallbackInsights(ds));
      } finally {
        setInsightsLoading(false);
      }
    },
    [ds]
  );

  useEffect(() => {
    if (!ds?.dbId) return;
    let cancelled = false;

    intelligenceApi
      .proactiveInsights(ds.dbId, false)
      .then((data) => {
        if (cancelled) return;
        setInsights(data.insights || buildLocalFallbackInsights(ds));
        setAiConfigured(Boolean(data.aiConfigured));
      })
      .catch(() => {
        // Keep seeded local insights
      });

    const firstTextCol = ds.stats?.textColumns?.[0];
    if (firstTextCol) {
      intelligenceApi
        .nlpText(ds.dbId, { column: firstTextCol })
        .then((res) => {
          if (!cancelled) setNlpData(res);
        })
        .catch(() => {
          // Non-critical if Python service isn't running
        });
    }

    return () => {
      cancelled = true;
    };
  }, [ds]);

  const navigateToAnalyst = (prompt, cardTitle = null, cardContext = null) => {
    if (prompt) {
      const encoded = encodeURIComponent(prompt);
      navigate(`/ai-analyst?initialPrompt=${encoded}`, {
        state: { initialPrompt: prompt, cardTitle, cardContext },
      });
    } else {
      navigate('/ai-analyst');
    }
  };

  const handleDigDeeper = (card) => {
    const prompt = card.followUpPrompt || `Dig deeper into "${card.title}" (${card.metric}): ${card.summary}`;
    navigateToAnalyst(prompt, card.title, card.summary);
  };

  return (
    <div
      className="min-h-[calc(100vh-64px)] bg-[#090A0F] text-zinc-100 px-6 sm:px-8 py-6"
      style={{
        backgroundImage: 'radial-gradient(ellipse at top, rgba(99, 102, 241, 0.08), transparent 60%)',
      }}
    >
      <div className="max-w-6xl w-full mx-auto space-y-7 pb-10">
        {/* ── Header ── */}
        <header className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-lg font-semibold tracking-tight text-white">AI Insights</h1>

            {ds && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs text-zinc-300 bg-white/[0.03] border border-white/[0.08] backdrop-blur-md">
                <Database className="w-3 h-3 text-indigo-400" />
                <span className="text-zinc-100 font-medium">{ds.name}</span>
                <span className="text-zinc-600">·</span>
                <span className="text-zinc-400 tabular-nums">{ds.rowCount?.toLocaleString() ?? 0} rows</span>
              </span>
            )}

            <span className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  aiConfigured ? 'bg-emerald-400' : 'bg-zinc-400'
                }`}
              />
              <span>Ready</span>
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {readyDatasets.length > 1 && (
              <select
                value={ds?.id ?? ''}
                onChange={(e) => setActive(e.target.value)}
                className="bg-white/[0.03] border border-white/[0.08] text-xs rounded-lg px-2.5 py-1.5 text-zinc-200 font-medium focus:outline-none focus:border-indigo-500/50 cursor-pointer"
              >
                {readyDatasets.map((d) => (
                  <option key={d.id} value={d.id} className="bg-[#090A0F] text-zinc-100">
                    {d.name}
                  </option>
                ))}
              </select>
            )}

            {ds && (
              <>
                <button
                  type="button"
                  title="Regenerate Insights"
                  onClick={() => loadProactiveInsights(true)}
                  disabled={insightsLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white bg-white/[0.02] hover:bg-white/[0.06] border border-white/[0.07] transition-colors cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${insightsLoading ? 'animate-spin text-indigo-400' : ''}`} />
                  <span>Regenerate</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateToAnalyst(null)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-medium text-white bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 backdrop-blur-xl shadow-[0_4px_20px_rgba(99,102,241,0.22)] transition-all cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                  <span>Launch AI Analyst</span>
                  <ArrowRight className="w-3.5 h-3.5 text-indigo-300" />
                </button>
              </>
            )}
          </div>
        </header>

        {/* ── No Dataset Selected State ── */}
        {!ds && (
          <div className="min-h-[60vh] flex items-center justify-center">
            <div className="max-w-sm w-full text-center rounded-2xl bg-white/[0.02] backdrop-blur-xl border border-white/[0.08] p-10 shadow-[0_8px_32px_rgba(0,0,0,0.4)]">
              <div className="w-11 h-11 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center mx-auto mb-4">
                <Sparkles className="w-5 h-5 text-indigo-400" />
              </div>
              <h2 className="text-base font-semibold text-white mb-1.5">No Dataset Selected</h2>
              <p className="text-zinc-400 text-xs leading-relaxed">
                Upload a CSV or Excel dataset from Datasets, then return here for automated discovery insights.
              </p>
            </div>
          </div>
        )}

        {/* ── Spacious Discovery Dashboard ── */}
        {ds && stats && (
          <div className="space-y-7">
            <section aria-label="Auto-Generated Insights" className="space-y-3">
              <h2 className="text-xs font-medium text-zinc-400">Auto-Generated Insights</h2>
              <ProactiveInsightsStrip
                insights={insights}
                loading={insightsLoading}
                onDigDeeper={handleDigDeeper}
              />
            </section>

            <DeepDiveVisualInsights
              ds={ds}
              nlpData={nlpData}
              onAskCopilot={(prompt) => navigateToAnalyst(prompt)}
            />
          </div>
        )}
      </div>
    </div>
  );
}