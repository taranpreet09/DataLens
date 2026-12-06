import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Sparkles,
} from 'lucide-react';
import { renderMarkdown } from '../../lib/intelligenceMarkdown';

function MiniChart({ chart }) {
  if (!chart?.data?.length) return null;

  return (
    <div className="mt-4 rounded-2xl bg-white/[0.02] backdrop-blur-xl border border-white/[0.07] p-4 shadow-[0_8px_32px_rgba(0,0,0,0.35)]">
      {chart.title && (
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-zinc-300">
            {chart.title}
          </span>
          <span className="text-[11px] text-zinc-500">
            {chart.type === 'line' ? 'Trend' : 'Distribution'}
          </span>
        </div>
      )}
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {chart.type === 'line' ? (
            <LineChart data={chart.data} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.04)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#a1a1aa', fontSize: 10 }}
                axisLine={{ stroke: 'rgba(255,255,255,0.06)' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: '#a1a1aa', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'rgba(9, 10, 15, 0.92)',
                  backdropFilter: 'blur(12px)',
                  borderColor: 'rgba(255,255,255,0.12)',
                  borderRadius: '12px',
                  fontSize: '12px',
                  color: '#f4f4f5',
                }}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke="#818CF8"
                strokeWidth={2}
                dot={{ r: 2, fill: '#6366F1' }}
                activeDot={{ r: 4, fill: '#A5B4FC' }}
              />
            </LineChart>
          ) : (
            <BarChart data={chart.data} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.04)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#a1a1aa', fontSize: 10 }}
                axisLine={{ stroke: 'rgba(255,255,255,0.06)' }}
                tickLine={false}
                interval={0}
                tickFormatter={(v) => (String(v).length > 14 ? `${String(v).slice(0, 12)}…` : v)}
              />
              <YAxis
                tick={{ fill: '#a1a1aa', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'rgba(9, 10, 15, 0.92)',
                  backdropFilter: 'blur(12px)',
                  borderColor: 'rgba(255,255,255,0.12)',
                  borderRadius: '12px',
                  fontSize: '12px',
                  color: '#f4f4f5',
                }}
              />
              <Bar dataKey="value" fill="#6366F1" radius={[6, 6, 0, 0]} maxBarSize={40} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function MiniTable({ table }) {
  if (!table?.columns?.length || !table?.rows?.length) return null;

  return (
    <div className="mt-4 rounded-2xl bg-white/[0.02] backdrop-blur-xl border border-white/[0.07] overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.35)]">
      {table.title && (
        <div className="px-4 py-2.5 border-b border-white/[0.06] text-xs font-medium text-zinc-300">
          {table.title}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-white/[0.06] bg-white/[0.02] text-zinc-400">
              {table.columns.map((col) => (
                <th key={col} className="px-4 py-2.5 font-medium whitespace-nowrap">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.04]">
            {table.rows.map((row, idx) => (
              <tr key={idx} className="hover:bg-white/[0.02] transition-colors">
                {row.map((cell, cIdx) => (
                  <td
                    key={cIdx}
                    className={`px-4 py-2.5 whitespace-nowrap ${
                      cIdx === 0 ? 'font-medium text-zinc-200' : 'text-zinc-300 tabular-nums'
                    }`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LogicDrawer({ logic }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!logic) return null;

  const handleCopy = () => {
    if (!logic.pythonSnippet) return;
    navigator.clipboard?.writeText(logic.pythonSnippet).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div className="mt-3.5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
      >
        <Code2 className="w-3.5 h-3.5 text-indigo-400/80" />
        <span>Generated Logic / Stats</span>
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {open && (
        <div className="mt-2.5 rounded-2xl bg-white/[0.02] backdrop-blur-xl border border-white/[0.07] overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06]">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span className="font-mono text-indigo-300">{logic.tool}</span>
              {logic.executionTimeMs != null && (
                <span className="text-zinc-500">· {logic.executionTimeMs} ms</span>
              )}
            </div>
            {logic.pythonSnippet && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            )}
          </div>
          {logic.parameters && Object.keys(logic.parameters).length > 0 && (
            <div className="px-4 py-2 border-b border-white/[0.05] text-[11px] font-mono text-zinc-400">
              {JSON.stringify(logic.parameters)}
            </div>
          )}
          {logic.pythonSnippet && (
            <pre className="p-4 text-[11px] leading-relaxed font-mono text-indigo-200/90 overflow-x-auto">
              <code>{logic.pythonSnippet}</code>
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export default function AnalystChatMessage({ message }) {
  const isUser = message.role === 'user';

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] sm:max-w-[70%] rounded-2xl rounded-tr-sm bg-indigo-500/15 backdrop-blur-xl border border-indigo-400/25 text-zinc-100 px-4 py-2.5 shadow-[0_4px_24px_rgba(0,0,0,0.3)]">
          <p className="text-sm leading-relaxed whitespace-pre-wrap">{message.content}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3.5 pb-5 border-b border-white/[0.06] last:border-b-0">
      <div className="w-7 h-7 rounded-lg bg-white/[0.04] border border-white/[0.08] flex items-center justify-center shrink-0 mt-0.5">
        <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
      </div>

      <div className="flex-1 min-w-0">
        {/* Clean editorial header */}
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-zinc-200">DataLens Analyst</span>
            {message.model && message.model !== 'stats-engine' && (
              <span className="text-[11px] text-zinc-500 font-normal">
                · {message.model}
              </span>
            )}
          </div>
          {message.latencyMs > 0 && (
            <span className="text-[11px] text-zinc-500 tabular-nums">
              {(message.latencyMs / 1000).toFixed(2)}s
            </span>
          )}
        </div>

        {/* Clean markdown prose */}
        <div
          className="prose prose-invert prose-sm max-w-none text-zinc-300 leading-relaxed
            [&_h1]:text-base [&_h1]:font-semibold [&_h1]:text-white [&_h1]:mb-2
            [&_h2]:text-sm [&_h2]:font-semibold [&_h2]:text-white [&_h2]:mt-3 [&_h2]:mb-1.5
            [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:text-zinc-200 [&_h3]:mt-2.5 [&_h3]:mb-1
            [&_p]:text-sm [&_p]:text-zinc-300 [&_p]:my-1.5
            [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_ul]:my-1.5 [&_li]:text-sm [&_li]:text-zinc-300
            [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1 [&_ol]:my-1.5
            [&_strong]:text-white [&_strong]:font-semibold
            [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded-md [&_code]:bg-white/[0.06] [&_code]:text-indigo-300 [&_code]:text-xs [&_code]:font-mono
            [&_table]:w-full [&_table]:text-xs [&_table]:border-collapse [&_th]:border-b [&_th]:border-white/10 [&_th]:py-1.5 [&_th]:px-2 [&_th]:text-left [&_td]:py-1.5 [&_td]:px-2 [&_td]:border-b [&_td]:border-white/[0.05]"
          dangerouslySetInnerHTML={{ __html: renderMarkdown(message.content) }}
        />

        {/* Compact single-row inline schema summary bar */}
        {message.schemaSummary?.length > 0 && (
          <div className="mt-3 inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3.5 py-2 rounded-xl bg-white/[0.02] border border-white/[0.07] text-xs text-zinc-400">
            {message.schemaSummary.map((item, idx) => (
              <span key={item.label} className="inline-flex items-center gap-1.5">
                {idx > 0 && <span className="text-zinc-600 mr-1">·</span>}
                <span>{item.label}:</span>
                <span className="text-zinc-100 font-medium tabular-nums">{item.value}</span>
              </span>
            ))}
          </div>
        )}

        {/* Glass inline visualizations */}
        <MiniChart chart={message.chart} />
        <MiniTable table={message.table} />

        {/* Collapsible query / Python logic */}
        <LogicDrawer logic={message.logic} />
      </div>
    </div>
  );
}
