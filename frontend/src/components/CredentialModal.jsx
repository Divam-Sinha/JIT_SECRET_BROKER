import { useEffect, useState } from 'react';

function formatRemaining(expiresAt) {
  if (!expiresAt) return '';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (Number.isNaN(diffMs)) return '';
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
  const [copiedField, setCopiedField] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remaining, setRemaining] = useState(() => formatRemaining(credential?.expiresAt));

  useEffect(() => {
    if (!credential?.expiresAt) return undefined;
    setRemaining(formatRemaining(credential.expiresAt));
    const timer = setInterval(() => {
      setRemaining(formatRemaining(credential.expiresAt));
    }, 1000);
    return () => clearInterval(timer);
  }, [credential?.expiresAt]);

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
  const connectionUri = connection.connectionUri || '';
  const username = credential.username || '';
  const password = credential.password || '';
  const psqlCommand = connectionUri ? `psql "${connectionUri}"` : '';
  const isExpired = remaining === 'Expired';

  async function copyValue(field, value) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((current) => (current === field ? '' : current));
      }, 1500);
    } catch {
      setCopiedField('');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="credential-modal-title"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-lg p-6 shadow-sm">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 id="credential-modal-title" className="text-base font-semibold text-slate-900">
              Temporary database credentials
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              {ticketId ? `Ticket ${ticketId}` : 'One-time secret reveal'}
            </p>
          </div>
          {remaining && (
            <span
              className={`text-xs font-mono px-2.5 py-1 rounded border shrink-0 ${
                isExpired
                  ? 'bg-red-50 text-red-700 border-red-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              {isExpired ? 'Expired' : `${remaining} left`}
            </span>
          )}
        </div>

        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 mb-5">
          Save these details now. This credential is shown once and clears from view when closed.
        </p>

        <div className="space-y-3">
          {host && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm border border-slate-200 rounded-md px-3 py-2.5 bg-slate-50">
              <div className="sm:col-span-2 min-w-0">
                <div className="text-xs text-slate-500 mb-0.5">Host</div>
                <div className="font-mono text-slate-900 truncate">{host}</div>
              </div>
              <div className="flex gap-4">
                <div>
                  <div className="text-xs text-slate-500 mb-0.5">Port</div>
                  <div className="font-mono text-slate-900">{port}</div>
                </div>
                {database && (
                  <div>
                    <div className="text-xs text-slate-500 mb-0.5">Database</div>
                    <div className="font-mono text-slate-900">{database}</div>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 border border-slate-200 rounded-md px-3 py-2.5">
            <div className="min-w-0">
              <div className="text-xs text-slate-500 mb-0.5">Username</div>
              <div className="font-mono text-sm text-slate-900 break-all">{username}</div>
            </div>
            <button
              type="button"
              onClick={() => copyValue('username', username)}
              className="text-xs font-medium text-slate-700 border border-slate-300 rounded-md px-2.5 py-1.5 hover:bg-slate-50 shrink-0 cursor-pointer"
            >
              {copiedField === 'username' ? 'Copied' : 'Copy'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 border border-slate-200 rounded-md px-3 py-2.5">
            <div className="min-w-0">
              <div className="text-xs text-slate-500 mb-0.5">Password</div>
              <div className="font-mono text-sm text-slate-900 break-all">
                {showPassword ? password : '••••••••••••••••••••'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="text-xs font-medium text-slate-700 border border-slate-300 rounded-md px-2.5 py-1.5 hover:bg-slate-50 cursor-pointer"
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
              <button
                type="button"
                onClick={() => copyValue('password', password)}
                className="text-xs font-medium text-slate-700 border border-slate-300 rounded-md px-2.5 py-1.5 hover:bg-slate-50 cursor-pointer"
              >
                {copiedField === 'password' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {connectionUri && (
            <div className="border border-slate-200 rounded-md px-3 py-2.5">
              <div className="flex items-center justify-between gap-3 mb-1">
                <div className="text-xs text-slate-500">Connection URI</div>
                <button
                  type="button"
                  onClick={() => copyValue('uri', connectionUri)}
                  className="text-xs font-medium text-slate-700 border border-slate-300 rounded-md px-2.5 py-1 hover:bg-slate-50 cursor-pointer"
                >
                  {copiedField === 'uri' ? 'Copied' : 'Copy URI'}
                </button>
              </div>
              <div className="font-mono text-xs text-slate-900 break-all bg-slate-50 border border-slate-200 rounded px-2.5 py-2">
                {connectionUri}
              </div>
            </div>
          )}

          {psqlCommand && (
            <div className="border border-slate-200 rounded-md px-3 py-2.5">
              <div className="flex items-center justify-between gap-3 mb-1">
                <div className="text-xs text-slate-500">psql command</div>
                <button
                  type="button"
                  onClick={() => copyValue('psql', psqlCommand)}
                  className="text-xs font-medium text-slate-700 border border-slate-300 rounded-md px-2.5 py-1 hover:bg-slate-50 cursor-pointer"
                >
                  {copiedField === 'psql' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="font-mono text-xs text-slate-900 break-all bg-slate-50 border border-slate-200 rounded px-2.5 py-2">
                {psqlCommand}
              </div>
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500">
            {credential.expiresAt
              ? `Expires ${new Date(credential.expiresAt).toLocaleString()}`
              : ''}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}