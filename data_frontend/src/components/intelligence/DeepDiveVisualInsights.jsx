import { ArrowRight } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const SENTIMENT_COLORS = {
  Positive: '#34D399',
  Neutral: '#818CF8',
  Negative: '#FB7185',
};

function formatTimeLabel(rawLabel, idx) {
  if (rawLabel === null || rawLabel === undefined || rawLabel === '') return `Row ${idx + 1}`;
  const s = String(rawLabel).trim();
  if (/^\d+$/.test(s)) return `Row ${s}`;
  const bogus = s.match(/^[A-Za-z]{3,9}\s+(\d{1,3})$/);
  if (bogus) return `Row ${bogus[1]}`;
  return s;
}

function buildLeftPanel(ds, nlpData) {
  const stats = ds?.stats || {};
  const numericCols = stats.numericColumns || [];
  const textCols = stats.textColumns || [];

  // Prefer live NLP sentiment breakdown if text column analysis succeeded
  if (nlpData?.sentiment?.summary && textCols.length > 0) {
    const { positive = 0, neutral = 0, negative = 0 } = nlpData.sentiment.summary;
    const total = positive + neutral + negative || 1;
    const posPct = Math.round((positive / total) * 100);
    const negPct = Math.round((negative / total) * 100);
    const topKw = (nlpData.keywords || []).slice(0, 5).map((k) => k.term);

    return {
      id: 'sentiment-dist',
      dotColor: 'bg-violet-400',
      category: 'Sentiment & NLP',
      title: `${textCols[0]} Sentiment Distribution`,
      subtitle: `${posPct}% positive · ${negPct}% negative across ${total.toLocaleString()} sampled records`,
      type: 'sentiment-bar',
      data: [
        { label: 'Positive', value: positive },
        { label: 'Neutral', value: neutral },
        { label: 'Negative', value: negative },
      ],
      tags: topKw,
      takeaway: topKw.length
        ? `Top recurring terms include ${topKw.slice(0, 3).join(', ')}.`
        : `Sentiment polarity computed across ${textCols[0]}.`,
      prompt: `Break down the positive vs negative sentiment drivers and top topics in @${textCols[0]}`,
    };
  }

  // Fallback / numeric distribution histogram
  const ratingCol = numericCols.find((c) => /rating|score|stars|nps/i.test(c));
  const targetCol = ratingCol || stats.primaryCol || numericCols[0];
  const hist = targetCol ? stats.histogramBuckets?.[targetCol] : null;
  if (targetCol && hist?.bins?.length) {
    return {
      id: 'numeric-dist',
      dotColor: 'bg-indigo-400',
      category: 'Distribution',
      title: `${targetCol} Distribution`,
      subtitle: `${hist.skewDirection !== 'unknown' ? `${hist.skewDirection} · ` : ''}Mean ${stats.numericStats?.[targetCol]?.mean?.toLocaleString() ?? '—'}`,
      type: 'bar',
      data: hist.bins.map((b) => ({ label: b.range, value: b.count })),
      takeaway: `Most records cluster around ${hist.bins.find((b) => b.isMode)?.range || hist.bins[0].range}.`,
      prompt: `Analyze the distribution, skewness, and outliers of @${targetCol}`,
    };
  }

  // Categorical distribution fallback
  const catCol = stats.categoricalColumns?.[0];
  const catStat = catCol ? stats.categoricalStats?.[catCol] : null;
  if (catCol && catStat?.top5?.length) {
    return {
      id: 'cat-dist',
      dotColor: 'bg-indigo-400',
      category: 'Category Split',
      title: `${catCol} Breakdown`,
      subtitle: `${catStat.cardinality} unique values · Mode "${catStat.mode}" (${catStat.concentrationRatio}%)`,
      type: 'bar',
      data: catStat.top5.map((t) => ({ label: String(t.value), value: t.count })),
      takeaway: `Top group "${catStat.mode}" represents ${catStat.concentrationRatio}% of the dataset.`,
      prompt: `Show detailed category distribution and segment differences for @${catCol}`,
    };
  }

  return null;
}

function isValidTimeSeries(ts) {
  if (!ts || !Array.isArray(ts.series) || ts.series.length < 2) return false;
  if (/(^id$|_id$|id$|^index$|_index$)/i.test(String(ts.dateCol || ''))) return false;
  const bogusCount = ts.series.filter((pt) => /^[A-Za-z]{3,9}\s+\d{1,3}$/.test(String(pt.date || '').trim())).length;
  return bogusCount <= ts.series.length * 0.3;
}

function buildRightPanel(ds) {
  const stats = ds?.stats || {};

  // 1. Valid Time Series trajectory (never ID columns)
  if (isValidTimeSeries(stats.timeSeries)) {
    const ts = stats.timeSeries;
    return {
      id: 'timeseries-panel',
      dotColor: 'bg-emerald-400',
      category: 'Time Series',
      title: `${ts.primaryCol} Over ${ts.dateCol}`,
      subtitle: `${ts.trendDirection || 'Trend'} across ${ts.series.length} periods`,
      type: 'area',
      data: ts.series.map((pt, idx) => ({
        label: formatTimeLabel(pt.date, idx),
        value: pt.value,
      })),
      takeaway: `Peak of ${ts.peak?.value?.toLocaleString() ?? '—'} reached at ${formatTimeLabel(ts.peak?.date, ts.peak?.index)}.`,
      prompt: `Forecast future values and detect seasonality for @${ts.primaryCol} over @${ts.dateCol}`,
    };
  }

  // 2. Grouped Bar Summary across discrete rating/score if rows are available
  const rows = ds?.rows || [];
  const ratingCol = (stats.numericColumns || []).find((c) => /^rating$|^score$|^stars$/i.test(c));
  const metricCol = (stats.numericColumns || []).find((c) => c !== ratingCol);
  if (rows.length > 0 && ratingCol && metricCol) {
    const grouped = {};
    for (const r of rows) {
      const k = r[ratingCol];
      const v = Number(r[metricCol]);
      if (k !== null && k !== undefined && k !== '' && Number.isFinite(v)) {
        const key = String(k);
        if (!grouped[key]) grouped[key] = { sum: 0, count: 0 };
        grouped[key].sum += v;
        grouped[key].count += 1;
      }
    }
    const entries = Object.entries(grouped)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .slice(0, 7);
    if (entries.length >= 2 && entries.length <= 7) {
      const chartData = entries.map(([label, g]) => ({
        label: `${label}★`,
        value: Number((g.sum / g.count).toFixed(2)),
      }));
      const top = [...chartData].sort((a, b) => b.value - a.value)[0];
      return {
        id: 'grouped-rating-panel',
        dotColor: 'bg-purple-400',
        category: 'Grouped Summary',
        title: `Average ${metricCol} by ${ratingCol}`,
        subtitle: `Grouped mean across ${chartData.length} ${ratingCol} levels`,
        type: 'bar',
        data: chartData,
        takeaway: `${top.label} reviews average ${top.value.toLocaleString()} ${metricCol}—highest across all rating tiers.`,
        prompt: `Analyze why @${metricCol} differs across @${ratingCol} levels and what drives engagement`,
      };
    }
  }

  // 3. Category Aggregations (e.g. Helpful Votes / Rating / Revenue by Category)
  const aggKeys = Object.keys(stats.categoryAggregations || {});
  if (aggKeys.length > 0) {
    const catCol = aggKeys[0];
    const agg = stats.categoryAggregations[catCol];
    if (agg?.top5?.length) {
      return {
        id: 'cat-agg-panel',
        dotColor: 'bg-purple-400',
        category: 'Segment Comparison',
        title: `${agg.primaryCol} vs. ${catCol}`,
        subtitle: `Average ${agg.primaryCol} across top ${agg.top5.length} ${catCol} groups`,
        type: 'bar',
        data: agg.top5.map((g) => ({ label: String(g.label), value: g.mean })),
        takeaway:
          agg.comparativeInsight ||
          `"${agg.top5[0].label}" leads with mean ${agg.top5[0].mean.toLocaleString()} (${agg.top5[0].count} rows).`,
        prompt: `Compare @${agg.primaryCol} across @${catCol} segments and test for statistical significance`,
      };
    }
  }

  // 3. Top Correlation Pairs
  if (stats.correlationPairs?.length > 0) {
    const pairs = stats.correlationPairs.slice(0, 5);
    return {
      id: 'corr-panel',
      dotColor: 'bg-indigo-400',
      category: 'Correlations',
      title: 'Top Numeric Correlations (|r|)',
      subtitle: `Ranked strength across ${stats.numericColumns?.length ?? 0} numeric variables`,
      type: 'bar',
      data: pairs.map((p) => ({
        label: `${p.colA || p.pair?.[0]} × ${p.colB || p.pair?.[1]}`,
        value: Number(Math.abs(p.r).toFixed(3)),
      })),
      takeaway: stats.correlationInsights?.[0]?.text || 'Strongest linear pairs ranked by Pearson |r|.',
      prompt: 'Show the full correlation matrix and explain the strongest relationships',
    };
  }

  // 4. Fallback: Numeric column averages
  const numCols = stats.numericColumns || [];
  if (numCols.length > 0) {
    return {
      id: 'num-overview',
      dotColor: 'bg-sky-400',
      category: 'Key Metrics',
      title: 'Numeric Column Means',
      subtitle: `Summary across ${numCols.length} numeric features`,
      type: 'bar',
      data: numCols.slice(0, 6).map((c) => ({
        label: c,
        value: Number((stats.numericStats?.[c]?.mean ?? 0).toFixed?.(2) ?? 0),
      })),
      takeaway: `Click below to explore statistical distributions, confidence intervals, and outliers.`,
      prompt: 'Summarize all numeric metrics, confidence intervals, and potential outliers',
    };
  }

  return null;
}

function VisualInsightCard({ panel, onAskCopilot }) {
  if (!panel) return null;

  return (
    <div className="flex flex-col justify-between rounded-2xl bg-white/[0.02] backdrop-blur-xl border border-white/[0.07] shadow-[0_8px_32px_rgba(0,0,0,0.4)] p-5 hover:border-white/[0.13] transition-all duration-200">
      <div>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${panel.dotColor}`} />
            <span>{panel.category}</span>
          </span>
        </div>

        <h3 className="text-sm font-semibold text-white">{panel.title}</h3>
        <p className="text-xs text-zinc-400 mt-0.5">{panel.subtitle}</p>

        {/* Chart */}
        <div className="h-52 w-full mt-4">
          <ResponsiveContainer width="100%" height="100%">
            {panel.type === 'area' ? (
              <AreaChart data={panel.data} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="dlAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366F1" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#6366F1" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.04)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#a1a1aa', fontSize: 10 }}
                  axisLine={{ stroke: 'rgba(255,255,255,0.06)' }}
                  tickLine={false}
                />
                <YAxis tick={{ fill: '#a1a1aa', fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(9, 10, 15, 0.94)',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: '12px',
                    fontSize: '12px',
                    color: '#f4f4f5',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#818CF8"
                  strokeWidth={2}
                  fill="url(#dlAreaGrad)"
                />
              </AreaChart>
            ) : (
              <BarChart data={panel.data} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.04)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#a1a1aa', fontSize: 10 }}
                  axisLine={{ stroke: 'rgba(255,255,255,0.06)' }}
                  tickLine={false}
                  interval={0}
                  tickFormatter={(v) => (String(v).length > 14 ? `${String(v).slice(0, 12)}…` : v)}
                />
                <YAxis tick={{ fill: '#a1a1aa', fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(9, 10, 15, 0.94)',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: '12px',
                    fontSize: '12px',
                    color: '#f4f4f5',
                  }}
                />
                <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={44}>
                  {panel.data.map((entry, idx) => (
                    <Cell
                      key={entry.label || idx}
                      fill={
                        panel.type === 'sentiment-bar'
                          ? SENTIMENT_COLORS[entry.label] || '#6366F1'
                          : idx % 2 === 0
                            ? '#6366F1'
                            : '#8B5CF6'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>

        {/* Optional keyword pills */}
        {panel.tags?.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-3">
            {panel.tags.map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-full text-[11px] bg-white/[0.03] border border-white/[0.08] text-zinc-300"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-center justify-between gap-3">
        <p className="text-xs text-zinc-400 leading-relaxed">{panel.takeaway}</p>
        <button
          type="button"
          onClick={() => onAskCopilot?.(panel.prompt)}
          className="shrink-0 inline-flex items-center gap-1 text-xs font-medium text-indigo-400/90 hover:text-indigo-300 transition-colors cursor-pointer"
        >
          <span>Ask AI</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function DeepDiveVisualInsights({ ds, nlpData, onAskCopilot }) {
  if (!ds?.stats) return null;

  const leftPanel = buildLeftPanel(ds, nlpData);
  const rightPanel = buildRightPanel(ds);

  if (!leftPanel && !rightPanel) return null;

  return (
    <section aria-label="Deep-Dive Visual Insights" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-medium text-zinc-400">Deep-Dive Visual Insights</h2>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <VisualInsightCard panel={leftPanel} onAskCopilot={onAskCopilot} />
        <VisualInsightCard panel={rightPanel} onAskCopilot={onAskCopilot} />
      </div>
    </section>
  );
}
