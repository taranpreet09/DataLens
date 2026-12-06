import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUp,
  AtSign,
  Database,
  Loader2,
  Plus,
  Sparkles,
} from 'lucide-react';
import { useDataset } from '../context/DatasetContext';
import { analystApi } from '../lib/api';
import AnalystChatMessage from '../components/intelligence/AnalystChatMessage';
import IntelligenceErrorBanner from '../components/intelligence/IntelligenceErrorBanner';

// ── Domain Inference & Dynamic Suggestions ────────────────────────────────────

function inferDatasetDomain(ds) {
  const cols = (ds?.headers || []).map((h) => h.toLowerCase()).join(' ');
  const name = (ds?.name || '').toLowerCase();
  const haystack = `${name} ${cols}`;

  if (/review|sentiment|helpful_votes|rating|feedback/.test(haystack)) {
    return 'Product Reviews & Customer Sentiment';
  }
  if (/mrr|churn|seats|subscription|saas|onboarding|expansion/.test(haystack)) {
    return 'SaaS Growth & Customer Retention';
  }
  if (/ad_spend|conversion|website_visits|campaign|impressions|roas/.test(haystack)) {
    return 'E-Commerce Growth & Attribution';
  }
  if (/order_id|shipping|unit_price|discount|sku|retail/.test(haystack)) {
    return 'Retail Orders & Operations';
  }
  if (/salary|attrition|department|employee|hr|tenure/.test(haystack)) {
    return 'HR & Workforce Analytics';
  }
  if (/invoice|tax|ledger|account_code|payment_terms|finance/.test(haystack)) {
    return 'Finance & Revenue Operations';
  }
  if (/ticket|resolution|sla|support|agent/.test(haystack)) {
    return 'Customer Support Operations';
  }
  return 'Tabular Data & Business Intelligence';
}

function buildDomainSuggestions(ds, domain) {
  const stats = ds?.stats || {};
  const chips = [];

  if (domain.includes('Product Reviews')) {
    const textCol = stats.textColumns?.[0];
    chips.push(
      { label: 'How can we reduce negative reviews?', prompt: 'Based on this dataset, what drives negative ratings and how can we reduce negative reviews?' },
      { label: 'Analyze sentiment & themes', prompt: textCol ? `Analyze sentiment, key topics, and recurring complaints in @${textCol}` : 'Summarize sentiment and rating patterns across products' },
      { label: 'What drives helpful votes?', prompt: 'What factors correlate with higher helpful_votes and extreme ratings?' },
    );
  } else if (domain.includes('SaaS')) {
    chips.push(
      { label: 'What drives churn risk?', prompt: 'Which metrics best explain high churn risk and how can we improve retention?' },
      { label: 'Expansion & MRR drivers', prompt: 'What differentiates high-MRR expanding accounts from low-utilization ones?' },
    );
  } else if (domain.includes('E-Commerce')) {
    chips.push(
      { label: 'Optimize ad spend ROI', prompt: 'How strongly does ad spend drive revenue and where are diminishing returns?' },
      { label: 'Forecast next 14 days', prompt: 'Forecast future revenue trends and weekly seasonality patterns' },
    );
  } else {
    chips.push(
      { label: 'Executive summary & KPIs', prompt: 'Give me an executive summary of the most important KPIs and patterns in this dataset' },
      { label: 'Strategic recommendations', prompt: 'What actionable business or operational recommendations emerge from these metrics?' },
    );
  }

  if ((stats.numericColumns?.length ?? 0) >= 2) {
    chips.push({
      label: 'Key correlations',
      prompt: 'Analyze the strongest correlations across numeric columns and explain what they mean',
    });
  }

  chips.push({
    label: 'Detect outliers & data issues',
    prompt: 'Identify the biggest anomalies, outliers, and data quality gaps to address first',
  });

  return chips.slice(0, 5);
}

function buildDatasetSummaryPayload(ds) {
  if (!ds) return null;
  const stats = ds.stats || {};
  return {
    name: ds.name,
    rowCount: ds.rowCount,
    headers: ds.headers,
    columnTypes: ds.columnTypes || stats.columnTypes || {},
    stats: {
      qualityScore: stats.qualityScore,
      numericColumns: stats.numericColumns,
      categoricalColumns: stats.categoricalColumns,
      textColumns: stats.textColumns,
      dateColumns: stats.dateColumns,
      numericStats: stats.numericStats,
      categoricalStats: stats.categoricalStats,
      correlationInsights: stats.correlationInsights,
      timeSeries: stats.timeSeries,
      qualityFlags: stats.qualityFlags,
      insights: stats.insights,
    },
    sampleRows: (ds.rows || []).slice(0, 5),
  };
}

function buildWelcomeMessage(ds, domain) {
  const stats = ds?.stats || {};
  const headers = ds?.headers || [];
  const schemaSummary = [];
  if (stats.numericColumns?.length) schemaSummary.push({ label: 'Numeric', value: stats.numericColumns.length });
  if (stats.textColumns?.length) schemaSummary.push({ label: 'Text', value: stats.textColumns.length });
  if (stats.categoricalColumns?.length) schemaSummary.push({ label: 'Categorical', value: stats.categoricalColumns.length });
  if (stats.dateColumns?.length) schemaSummary.push({ label: 'Date', value: stats.dateColumns.length });

  return {
    id: `welcome-${ds.id}`,
    role: 'assistant',
    model: null,
    content: `Connected to **${ds.name}** (**${(ds.rowCount ?? 0).toLocaleString()} rows** × **${headers.length} columns**) in the **${domain}** domain.\n\nAsk any statistical, strategic, or column-specific question below—or use \`@column_name\` to target specific fields.`,
    schemaSummary,
    chart: null,
    logic: null,
  };
}

// ── Main Component ────────────────────────────────────────────────────────────

export default function AiAnalyst() {
  const { activeDataset, datasets, setActive } = useDataset();
  const readyDatasets = useMemo(
    () => datasets.filter((d) => d.status === 'ready'),
    [datasets]
  );

  return (
    <AiAnalystWorkspace
      key={activeDataset?.id || 'empty'}
      ds={activeDataset}
      readyDatasets={readyDatasets}
      setActive={setActive}
    />
  );
}

function AiAnalystWorkspace({ ds, readyDatasets, setActive }) {
  const location = useLocation();
  const navigate = useNavigate();

  const domain = useMemo(() => (ds ? inferDatasetDomain(ds) : ''), [ds]);
  const suggestions = useMemo(() => (ds ? buildDomainSuggestions(ds, domain) : []), [ds, domain]);

  const [pendingInitialPrompt] = useState(() => {
    if (!ds) return null;
    const params = new URLSearchParams(location.search);
    const raw = params.get('initialPrompt') || location.state?.initialPrompt;
    if (!raw) return null;
    const title = location.state?.cardTitle;
    return title ? `Regarding "${title}": ${raw}` : raw;
  });

  const [messages, setMessages] = useState(() => {
    if (!ds) return [];
    const base = [buildWelcomeMessage(ds, domain)];
    if (pendingInitialPrompt) {
      base.push({ id: 'user-initial', role: 'user', content: pendingInitialPrompt });
    }
    return base;
  });
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(() => Boolean(ds && pendingInitialPrompt));
  const [chatError, setChatError] = useState(null);

  // @column_name autocomplete state
  const [mentionQuery, setMentionQuery] = useState(null);
  const [mentionIndex, setMentionIndex] = useState(0);

  const chatEndRef = useRef(null);
  const inputRef = useRef(null);
  const msgSeqRef = useRef(1);
  const initialTriggeredRef = useRef(false);
  const nextMsgId = (prefix) => `${prefix}-${msgSeqRef.current++}`;

  const filteredColumns = useMemo(() => {
    if (mentionQuery === null || !ds?.headers) return [];
    const q = mentionQuery.toLowerCase();
    return ds.headers
      .filter((h) => h.toLowerCase().includes(q))
      .slice(0, 8)
      .map((h) => ({
        name: h,
        type: ds.stats?.columnBasics?.[h]?.type || ds.columnTypes?.[h] || 'field',
      }));
  }, [mentionQuery, ds]);

  const sendMessage = async (promptText) => {
    const text = (promptText ?? input).trim();
    if (!text || !ds || sending) return;

    setChatError(null);
    setMentionQuery(null);
    if (!promptText) setInput('');

    const userMsg = {
      id: nextMsgId('user'),
      role: 'user',
      content: text,
    };

    const nextThread = [
      ...messages
        .filter((m) => m.id && !m.id.startsWith('welcome-'))
        .map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: text },
    ];

    setMessages((prev) => [...prev, userMsg]);
    setSending(true);

    try {
      const data = await analystApi.chat({
        dataset_id: ds.dbId || ds.id,
        messages: nextThread,
        dataset_summary: buildDatasetSummaryPayload(ds),
      });

      setMessages((prev) => [
        ...prev,
        {
          id: nextMsgId('ai'),
          role: 'assistant',
          content: data.reply,
          chart: data.chart,
          table: data.table,
          logic: data.logic,
          model: data.model,
          latencyMs: data.latencyMs,
        },
      ]);
    } catch (err) {
      setChatError(err);
    } finally {
      setSending(false);
    }
  };

  // Auto-send initial prompt passed via ?initialPrompt=... or router state
  useEffect(() => {
    if (!ds || !pendingInitialPrompt || initialTriggeredRef.current) return;
    initialTriggeredRef.current = true;
    navigate('/ai-analyst', { replace: true, state: null });

    let cancelled = false;
    analystApi
      .chat({
        dataset_id: ds.dbId || ds.id,
        messages: [{ role: 'user', content: pendingInitialPrompt }],
        dataset_summary: buildDatasetSummaryPayload(ds),
      })
      .then((data) => {
        if (cancelled) return;
        setMessages((prev) => [
          ...prev,
          {
            id: nextMsgId('ai'),
            role: 'assistant',
            content: data.reply,
            chart: data.chart,
            table: data.table,
            logic: data.logic,
            model: data.model,
            latencyMs: data.latencyMs,
          },
        ]);
      })
      .catch((err) => {
        if (!cancelled) setChatError(err);
      })
      .finally(() => {
        if (!cancelled) setSending(false);
      });

    return () => {
      cancelled = true;
    };
  }, [ds, pendingInitialPrompt, navigate]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, sending]);

  const handleNewChat = () => {
    if (!ds || sending) return;
    setMessages([buildWelcomeMessage(ds, domain)]);
    setChatError(null);
    inputRef.current?.focus();
  };

  const handleInputChange = (e) => {
    const val = e.target.value;
    setInput(val);

    const cursor = e.target.selectionStart ?? val.length;
    const beforeCursor = val.slice(0, cursor);
    const match = beforeCursor.match(/(?:^|\s)@([a-zA-Z0-9_.-]*)$/);
    if (match) {
      setMentionQuery(match[1]);
      setMentionIndex(0);
    } else {
      setMentionQuery(null);
    }
  };

  const insertColumnMention = (colName) => {
    const el = inputRef.current;
    const cursor = el?.selectionStart ?? input.length;
    const before = input.slice(0, cursor);
    const after = input.slice(cursor);

    const replaced = before.match(/(?:^|\s)@([a-zA-Z0-9_.-]*)$/)
      ? before.replace(/@([a-zA-Z0-9_.-]*)$/, `@${colName} `)
      : `${before}${before && !before.endsWith(' ') ? ' ' : ''}@${colName} `;

    setInput(replaced + after);
    setMentionQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = replaced.length;
      el?.setSelectionRange(pos, pos);
    });
  };

  const handleKeyDown = (e) => {
    if (mentionQuery !== null && filteredColumns.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % filteredColumns.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + filteredColumns.length) % filteredColumns.length);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        insertColumnMention(filteredColumns[mentionIndex].name);
        return;
      }
      if (e.key === 'Escape') {
        setMentionQuery(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div
      className="h-[calc(100vh-64px)] flex flex-col overflow-hidden bg-[#090A0F] text-zinc-100"
      style={{
        backgroundImage: 'radial-gradient(ellipse at top, rgba(99, 102, 241, 0.07), transparent 55%)',
      }}
    >
      {/* ── Top Context Strip (shrink-0) ── */}
      <header className="shrink-0 px-6 sm:px-8 py-3.5 border-b border-white/[0.06] bg-[#090A0F]/80 backdrop-blur-xl">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            <Link
              to="/ai-insights"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to AI Insights</span>
            </Link>

            {ds && (
              <>
                <span className="text-zinc-700">/</span>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs text-zinc-300 bg-white/[0.03] border border-white/[0.08]">
                  <Database className="w-3 h-3 text-indigo-400" />
                  <span className="text-zinc-100 font-medium">{ds.name}</span>
                  <span className="text-zinc-600">·</span>
                  <span className="text-zinc-400 tabular-nums">{ds.rowCount?.toLocaleString() ?? 0} rows</span>
                  <span className="text-zinc-600">·</span>
                  <span className="text-zinc-400 tabular-nums">{ds.headers?.length ?? 0} columns</span>
                </span>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs text-indigo-300/90 bg-indigo-500/10 border border-indigo-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
                  <span>Domain: {domain}</span>
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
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
              <button
                type="button"
                onClick={handleNewChat}
                disabled={sending}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-400" />
                <span>New Chat</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* ── No Dataset Selected State ── */}
      {!ds && (
        <div className="flex-1 min-h-0 flex items-center justify-center px-6">
          <div className="max-w-sm w-full text-center rounded-2xl bg-white/[0.02] backdrop-blur-xl border border-white/[0.08] p-10 shadow-[0_8px_32px_rgba(0,0,0,0.4)]">
            <div className="w-11 h-11 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center mx-auto mb-4">
              <Sparkles className="w-5 h-5 text-indigo-400" />
            </div>
            <h2 className="text-base font-semibold text-white mb-1.5">No Dataset Selected</h2>
            <p className="text-zinc-400 text-xs leading-relaxed">
              Upload a CSV or Excel dataset from Datasets, then return here to converse with DataLens AI Analyst.
            </p>
          </div>
        </div>
      )}

      {/* ── Spacious Centered Chat Stream (flex-1 min-h-0 overflow-y-auto) ── */}
      {ds && (
        <>
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="max-w-4xl mx-auto w-full px-6 py-8 space-y-6">
              {messages.map((msg) => (
                <AnalystChatMessage key={msg.id} message={msg} />
              ))}

              {sending && (
                <div className="flex items-center gap-3 pb-4">
                  <div className="w-7 h-7 rounded-lg bg-white/[0.04] border border-white/[0.08] flex items-center justify-center shrink-0">
                    <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin" />
                  </div>
                  <span className="text-xs text-zinc-400">
                    Analyzing dataset &amp; domain context…
                  </span>
                </div>
              )}

              {chatError && (
                <div className="pt-1">
                  <IntelligenceErrorBanner error={chatError} />
                </div>
              )}

              <div ref={chatEndRef} />
            </div>
          </div>

          {/* ── Floating Bottom Input Dock (shrink-0) ── */}
          <div className="shrink-0 px-4 sm:px-6 pt-3 pb-6 bg-[#090A0F] border-t border-white/[0.06]">
            <div className="max-w-3xl mx-auto w-full space-y-3">
              {/* Dynamic Domain-Relevant Suggestion Chips */}
              <div className="flex flex-wrap gap-2">
                {suggestions.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    disabled={sending}
                    onClick={() => sendMessage(chip.prompt)}
                    className="px-3 py-1.5 rounded-full text-xs font-medium bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] hover:border-white/[0.16] backdrop-blur-md text-zinc-300 hover:text-white transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {/* Glassmorphic Input Pill */}
              <div className="relative">
                {mentionQuery !== null && filteredColumns.length > 0 && (
                  <div className="absolute bottom-full left-0 mb-2.5 w-72 max-h-56 overflow-y-auto rounded-2xl bg-[#0F1118]/95 backdrop-blur-2xl border border-white/[0.12] shadow-[0_12px_40px_rgba(0,0,0,0.65)] z-30 py-1.5">
                    <div className="px-3.5 py-1.5 text-[11px] font-medium text-zinc-400 border-b border-white/[0.06]">
                      Columns
                    </div>
                    {filteredColumns.map((col, idx) => (
                      <button
                        key={col.name}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          insertColumnMention(col.name);
                        }}
                        className={`w-full flex items-center justify-between px-3.5 py-2 text-left text-xs transition-colors ${
                          idx === mentionIndex
                            ? 'bg-indigo-500/20 text-white'
                            : 'text-zinc-300 hover:bg-white/[0.05]'
                        }`}
                      >
                        <span className="font-mono truncate">@{col.name}</span>
                        <span className="text-[11px] text-zinc-500 ml-2 shrink-0">{col.type}</span>
                      </button>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendMessage();
                  }}
                  className="flex items-center gap-2 rounded-2xl bg-white/[0.04] backdrop-blur-2xl border border-white/[0.1] shadow-[0_12px_40px_rgba(0,0,0,0.6)] focus-within:border-indigo-500/50 px-3 py-2 transition-all"
                >
                  <button
                    type="button"
                    title="Mention a column (@column_name)"
                    onClick={() => {
                      setMentionQuery(mentionQuery === null ? '' : null);
                      setMentionIndex(0);
                      inputRef.current?.focus();
                    }}
                    className="p-2 rounded-xl text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
                  >
                    <AtSign className="w-4 h-4" />
                  </button>

                  <input
                    ref={inputRef}
                    type="text"
                    value={input}
                    onChange={handleInputChange}
                    onKeyDown={handleKeyDown}
                    disabled={sending}
                    placeholder="Ask any statistical, strategic, or @column question..."
                    className="flex-1 bg-transparent border-none text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-0 py-1"
                  />

                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    aria-label="Send message"
                    className="w-8 h-8 rounded-xl flex items-center justify-center bg-indigo-500 hover:bg-indigo-400 text-white transition-all active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0 shadow-md shadow-indigo-500/25"
                  >
                    {sending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowUp className="w-4 h-4" />
                    )}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
