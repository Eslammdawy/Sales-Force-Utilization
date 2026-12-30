import { useState, type FormEvent } from 'react';
import { AlertCircle, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { useSfuStore } from '../store/sfuStore.ts';

export function AccessKeyGate() {
  const [keyInput, setKeyInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const authError = useSfuStore((s) => s.authError);
  const submitAccessKey = useSfuStore((s) => s.submitAccessKey);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const trimmed = keyInput.trim();
    if (!trimmed) {
      setLocalError('Please paste your access key.');
      return;
    }
    setSubmitting(true);
    try {
      await submitAccessKey(trimmed);
      setKeyInput('');
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Invalid access key or network error.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = localError ?? authError;

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 shadow-lg">
        <div className="flex items-center gap-3 mb-5">
          <img
            src="/hpg-logo.jpg"
            alt="Hefny Pharma Group logo"
            className="h-11 w-11 shrink-0 rounded-xl bg-white object-contain p-0.5 border border-slate-200 dark:border-slate-700 shadow-xs"
          />
          <div>
            <h1 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-tight">
              Sales Force Utilization
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Google Sheets Backend · Access Key Required
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
          Enter your personal <strong>owner</strong> key or read-only{' '}
          <strong>viewer</strong> key to connect to the live Google Sheet. The
          key is stored only in this browser and sent with every request.
        </p>

        {displayError && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 px-3 py-2.5 text-xs text-red-800 dark:text-red-200"
          >
            <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <span>{displayError}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <div>
            <label
              htmlFor="sfu-access-key-input"
              className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              Access Key
            </label>
            <div className="relative">
              <KeyRound className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="sfu-access-key-input"
                type="password"
                autoComplete="off"
                autoFocus
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="sfuo_... or sfuv_..."
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-9 pr-3 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors cursor-pointer disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Verifying key...
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                Unlock Workspace
              </>
            )}
          </button>
        </form>

        <p className="mt-4 text-[10.5px] text-slate-500 dark:text-slate-400 leading-snug">
          Salaries are never cached in browser storage (IndexedDB). You can
          remove this key anytime via the role menu (&ldquo;Forget key&rdquo;).
        </p>
      </div>
    </div>
  );
}
