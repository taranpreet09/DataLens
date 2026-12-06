import { ArrowRight } from 'lucide-react';

const DOT_COLORS = {
  anomaly: 'bg-amber-400',
  correlation: 'bg-indigo-400',
  sentiment: 'bg-violet-400',
  trend: 'bg-emerald-400',
  quality: 'bg-sky-400',
  segment: 'bg-purple-400',
  metric: 'bg-indigo-400',
};

const CATEGORY_FALLBACK_LABELS = {
  anomaly: 'Anomaly Signal',
  correlation: 'Correlation',
  sentiment: 'Sentiment',
  trend: 'Trend',
  quality: 'Data Health',
  segment: 'Segment',
  metric: 'Key Metric',
};

export default function ProactiveInsightsStrip({
  insights = [],
  loading = false,
  onDigDeeper,
  disabled = false,
}) {
  if (loading && insights.length === 0) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl bg-white/[0.02] backdrop-blur-xl border border-white/[0.07] p-4 space-y-3 animate-pulse shadow-[0_8px_32px_rgba(0,0,0,0.4)]"
          >
            <div className="h-3.5 w-24 rounded bg-white/[0.06]" />
            <div className="h-7 w-28 rounded bg-white/[0.08]" />
            <div className="space-y-1.5">
              <div className="h-3 w-full rounded bg-white/[0.05]" />
              <div className="h-3 w-4/5 rounded bg-white/[0.05]" />
            </div>
            <div className="h-3.5 w-20 rounded bg-indigo-500/20" />
          </div>
        ))}
      </div>
    );
  }

  if (!insights.length) return null;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
      {insights.map((card, index) => {
        const dotColor = DOT_COLORS[card.category] || 'bg-indigo-400';
        const label = card.badge || CATEGORY_FALLBACK_LABELS[card.category] || 'Insight';

        return (
          <div
            key={card.id || index}
            className="group flex flex-col justify-between rounded-2xl bg-white/[0.02] backdrop-blur-xl border border-white/[0.07] shadow-[0_8px_32px_rgba(0,0,0,0.4)] p-4 hover:bg-white/[0.04] hover:border-white/[0.14] hover:-translate-y-0.5 transition-all duration-200"
          >
            <div>
              {/* Understated category label with 6px dot */}
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                  <span>{label}</span>
                </span>
              </div>

              {/* Hero metric + subtle title */}
              <div className="mb-1.5">
                <div className="text-2xl font-semibold tracking-tight text-white tabular-nums leading-snug">
                  {card.metric}
                </div>
                <h3 className="text-xs font-medium text-zinc-300 mt-0.5">
                  {card.title}
                </h3>
              </div>

              {/* Full, concise explanation */}
              <p className="text-xs text-zinc-400 leading-relaxed">
                {card.summary}
              </p>
            </div>

            {/* Dig Deeper trigger */}
            <div className="mt-3 pt-2.5 border-t border-white/[0.06]">
              <button
                type="button"
                disabled={disabled}
                onClick={() => onDigDeeper?.(card)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400/90 hover:text-indigo-300 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span>Dig deeper</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
