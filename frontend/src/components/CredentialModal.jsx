import { useEffect, useState } from 'react';
import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  KeyIcon,
  TerminalIcon,
  XIcon,
} from './Icons';

function getRemainingMs(expiresAt) {
  if (!expiresAt) return null;
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  return Number.isNaN(diffMs) ? null : diffMs;
}

function formatRemaining(diffMs) {
  if (diffMs === null) return '';
  if (diffMs <= 0) return 'Expired';
  const totalSeconds = Math.floor(diffMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export default function CredentialModal({ credential, ticketId, onClose }) {
  const expiresAt = credential?.expiresAt ?? credential?.expires_at ?? null;
  const [copiedField, setCopiedField] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remainingMs, setRemainingMs] = useState(() => getRemainingMs(expiresAt));
  const [initialMs, setInitialMs] = useState(() => getRemainingMs(expiresAt));

  useEffect(() => {
    setCopiedField('');
    setShowPassword(false);
    const startMs = getRemainingMs(expiresAt);
    setInitialMs(startMs);
    setRemainingMs(startMs);

    if (!expiresAt) return undefined;
    const timer = setInterval(() => {
      setRemainingMs(getRemainingMs(expiresAt));
    }, 1000);
    return () => clearInterval(timer);
  }, [credential, expiresAt]);

  useEffect(() => {
    if (!credential) return undefined;
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [credential, onClose]);

  if (!credential) return null;

  const connection = credential.connection || {};
  const host = connection.host || '';
  const port = connection.port || '';
  const database = connection.database || connection.dbName || '';
  const connectionUri = connection.connectionUri || connection.connection_uri || '';
  const username = credential.username || '';
  const password = credential.password || '';
  const psqlCommand = connectionUri ? `psql "${connectionUri}"` : '';
  const remainingLabel = formatRemaining(remainingMs);
  const isExpired = remainingLabel === 'Expired';
  const isLow = remainingMs !== null && remainingMs > 0 && remainingMs <= 60000;
  const pct =
    initialMs && initialMs > 0 && remainingMs !== null
      ? Math.max(0, Math.min(100, (remainingMs / initialMs) * 100))
      : 0;

  async function copyValue(field, value) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((current) => (current === field ? '' : current));
      }, 1600);
    } catch {
      setCopiedField('');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060a]/80 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="credential-modal-title"
    >
      <div className="w-full max-w-xl cinema-surface rounded-2xl overflow-hidden animate-modal-in">
        {initialMs > 0 && (
          <div className="h-[2px] w-full bg-white/[0.06]">
            <div
              className={`h-full transition-all duration-1000 ease-linear ${
                isExpired
                  ? 'bg-rose-400/90'
                  : isLow
                  ? 'bg-amber-300/90'
                  : 'bg-emerald-300/80'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        )}

        <div className="p-6 sm:p-7">
          <div className="flex items-start justify-between gap-4 pb-5 mb-5 border-b border-white/[0.07]">
            <div className="flex items-start gap-3.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-300/[0.08] border border-emerald-300/25 text-emerald-200/90 flex items-center justify-center shrink-0">
                <KeyIcon className="w-4 h-4" />
              </div>
              <div>
                <div className="cinema-kicker text-[10px] text-emerald-200/80">
                  One-Time Secret Vault
                </div>
                <h2
                  id="credential-modal-title"
                  className="cinema-title text-lg font-medium text-white mt-0.5"
                >
                  Temporary PostgreSQL credentials
                </h2>
                <p className="font-mono text-xs text-zinc-500 mt-0.5">
                  {ticketId ? `Ticket ${ticketId}` : 'Ephemeral session lease'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {remainingLabel && (
                <span
                  className={`inline-flex items-center gap-1.5 font-mono text-xs px-2.5 py-1 rounded-full border ${
                    isExpired
                      ? 'bg-rose-500/[0.09] text-rose-200 border-rose-400/25'
                      : isLow
                      ? 'bg-amber-400/[0.09] text-amber-200 border-amber-300/25'
                      : 'bg-emerald-400/[0.09] text-emerald-200 border-emerald-300/25'
                  }`}
                >
                  <ClockIcon className="w-3.5 h-3.5" />
                  {remainingLabel}
                </span>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <XIcon className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-amber-200/90 bg-amber-400/[0.07] border border-amber-300/20 rounded-xl px-3.5 py-3 mb-5">
            <AlertIcon className="w-4 h-4 text-amber-300/90 shrink-0 mt-0.5" />
            <span className="font-light leading-relaxed">
              Copy what you need now. This credential has been consumed from Redis and cannot be revealed again once closed.
            </span>
          </div>

          <div className="space-y-3">
            {host && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-white/[0.07] bg-black/40 px-4 py-3">
                <div className="sm:col-span-2 min-w-0">
                  <div className="cinema-kicker text-[10px] text-zinc-500 mb-1">Host</div>
                  <div className="font-mono text-xs text-zinc-200 truncate">{host}</div>
                </div>
                <div className="flex gap-5">
                  <div>
                    <div className="cinema-kicker text-[10px] text-zinc-500 mb-1">Port</div>
                    <div className="font-mono text-xs text-zinc-200">{port}</div>
                  </div>
                  {database && (
                    <div>
                      <div className="cinema-kicker text-[10px] text-zinc-500 mb-1">DB</div>
                      <div className="font-mono text-xs text-zinc-200">{database}</div>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-black/40 px-4 py-3">
              <div className="min-w-0">
                <div className="cinema-kicker text-[10px] text-zinc-500 mb-1">Username</div>
                <div className="font-mono text-sm text-sky-200/95 break-all">{username}</div>
              </div>
              <button
                type="button"
                onClick={() => copyValue('username', username)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200 bg-white/[0.04] border border-white/[0.09] rounded-lg px-2.5 py-1.5 hover:bg-white/[0.08] shrink-0 transition-colors cursor-pointer"
              >
                {copiedField === 'username' ? (
                  <>
                    <CheckIcon className="w-3.5 h-3.5 text-emerald-300" />
                    Copied
                  </>
                ) : (
                  <>
                    <CopyIcon className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-black/40 px-4 py-3">
              <div className="min-w-0">
                <div className="cinema-kicker text-[10px] text-zinc-500 mb-1">Password</div>
                <div className="font-mono text-sm text-emerald-200/95 break-all">
                  {showPassword ? password : '••••••••••••••••••••••••'}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-300 bg-white/[0.04] border border-white/[0.09] rounded-lg px-2.5 py-1.5 hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOffIcon className="w-3.5 h-3.5" />
                  ) : (
                    <EyeIcon className="w-3.5 h-3.5" />
                  )}
                  {showPassword ? 'Hide' : 'Show'}
                </button>
                <button
                  type="button"
                  onClick={() => copyValue('password', password)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200 bg-white/[0.04] border border-white/[0.09] rounded-lg px-2.5 py-1.5 hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  {copiedField === 'password' ? (
                    <>
                      <CheckIcon className="w-3.5 h-3.5 text-emerald-300" />
                      Copied
                    </>
                  ) : (
                    <>
                      <CopyIcon className="w-3.5 h-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>

            {connectionUri && (
              <div className="rounded-xl border border-white/[0.07] bg-black/40 px-4 py-3">
                <div className="flex items-center justify-between gap-3 mb-2">
                  <div className="cinema-kicker text-[10px] text-zinc-500">Connection URI</div>
                  <button
                    type="button"
                    onClick={() => copyValue('uri', connectionUri)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200 bg-white/[0.04] border border-white/[0.09] rounded-lg px-2.5 py-1 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    {copiedField === 'uri' ? (
                      <>
                        <CheckIcon className="w-3.5 h-3.5 text-emerald-300" />
                        Copied
                      </>
                    ) : (
                      <>
                        <CopyIcon className="w-3.5 h-3.5" />
                        Copy URI
                      </>
                    )}
                  </button>
                </div>
                <div className="font-mono text-xs text-zinc-300 break-all bg-[#05070b] border border-white/[0.06] rounded-lg px-3 py-2.5">
                  {connectionUri}
                </div>
              </div>
            )}

            {psqlCommand && (
              <div className="rounded-xl border border-white/[0.07] bg-black/40 px-4 py-3">
                <div className="flex items-center justify-between gap-3 mb-2">
                  <div className="inline-flex items-center gap-1.5 cinema-kicker text-[10px] text-zinc-500">
                    <TerminalIcon className="w-3.5 h-3.5" />
                    psql command
                  </div>
                  <button
                    type="button"
                    onClick={() => copyValue('psql', psqlCommand)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200 bg-white/[0.04] border border-white/[0.09] rounded-lg px-2.5 py-1 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    {copiedField === 'psql' ? (
                      <>
                        <CheckIcon className="w-3.5 h-3.5 text-emerald-300" />
                        Copied
                      </>
                    ) : (
                      <>
                        <CopyIcon className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <div className="font-mono text-xs text-sky-200/90 break-all bg-[#05070b] border border-white/[0.06] rounded-lg px-3 py-2.5">
                  {psqlCommand}
                </div>
              </div>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-white/[0.07] flex items-center justify-between gap-3">
            <span className="font-mono text-[11px] text-zinc-500">
              {expiresAt ? `Expires ${new Date(expiresAt).toLocaleString()}` : ''}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="cinema-btn-sheen rounded-xl bg-zinc-100 hover:bg-white text-[#07090d] px-4 py-2 text-xs font-medium transition-colors cursor-pointer"
            >
              Done & clear view
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}