import { useState, useEffect } from 'react';
import { AlertCircle, AlertTriangle } from 'lucide-react';

/**
 * Maps structured intelligence-layer error envelopes to friendly banners.
 *
 * Props:
 *   error — { code, message, retryable, retryAfterSeconds? }
 *           OR a plain Error object
 */
export default function IntelligenceErrorBanner({ error }) {
  if (!error) return null;

  const code = error.code ?? null;
  const retryable = error.retryable ?? false;
  const retryAfterSeconds = error.retryAfterSeconds ?? null;
  const rawMessage = error.message ?? 'An unexpected error occurred.';

  return (
    <BannerContent
      code={code}
      retryable={retryable}
      retryAfterSeconds={retryAfterSeconds}
      rawMessage={rawMessage}
    />
  );
}

function BannerContent({ code, retryable, retryAfterSeconds, rawMessage }) {
  const [countdown, setCountdown] = useState(retryAfterSeconds ?? 0);

  useEffect(() => {
    if (!retryAfterSeconds) return;
    const id = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [retryAfterSeconds]);

  let message;
  let hint = null;

  if (code === 'LLM_NOT_CONFIGURED' || code === 'INTELLIGENCE_DISABLED' || code === 'BEDROCK_NOT_CONFIGURED') {
    message = 'Groq API key is not configured yet.';
    hint = 'Add GROQ_API_KEY=gsk_... to data_backend/.env and save to connect DataLens AI Analyst.';
  } else if (code === 'LLM_RATE_LIMITED') {
    const secs = countdown > 0 ? countdown : retryAfterSeconds ?? 0;
    message = `AI rate limit reached. Please wait ${secs}s before trying again.`;
    if (countdown > 0) hint = 'Controls will re-enable automatically.';
  } else if (code === 'PAYLOAD_TOO_LARGE' || code === 'TOKEN_BUDGET_EXCEEDED') {
    message = 'This dataset context exceeded the token limit. Try a narrower question or fewer columns.';
  } else {
    message = rawMessage || 'An unexpected error occurred. Please try again.';
  }

  const isRetryable = retryable || code === 'LLM_RATE_LIMITED';
  const containerClass = isRetryable
    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
    : 'bg-rose-500/10 border-rose-500/30 text-rose-200';

  const Icon = isRetryable ? AlertTriangle : AlertCircle;

  return (
    <div
      role="alert"
      className={`flex items-start gap-3 rounded-2xl border backdrop-blur-xl px-4 py-3 text-sm ${containerClass}`}
    >
      <Icon className="w-4 h-4 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="font-medium leading-snug">{message}</p>
        {hint && <p className="text-xs mt-1 opacity-80">{hint}</p>}
      </div>
    </div>
  );
}
