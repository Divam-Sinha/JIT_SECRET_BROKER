import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import RequestForm from '../components/RequestForm';
import CredentialModal from '../components/CredentialModal';

const STATUS_STYLES = {
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  REVEALED: 'bg-slate-100 text-slate-800 border-slate-300',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
  REVOKED: 'bg-red-50 text-red-700 border-red-200',
  EXPIRED: 'bg-slate-100 text-slate-600 border-slate-200',
};

function formatCountdown(expiresAt, now) {
  if (!expiresAt) return '-';
  const diffMs = new Date(expiresAt).getTime() - now;
  if (Number.isNaN(diffMs)) return '-';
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

function normalizeStatus(status) {
  return String(status || '').toUpperCase();
}

export default function DeveloperView({ user, onLogout }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [activeCredential, setActiveCredential] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  const loadRequests = useCallback(async () => {
    try {
      const data = await api.listRequests();
      const items = Array.isArray(data) ? data : data.requests || [];
      setRequests(items);
      setError('');
    } catch (err) {
      setError(err.message || 'Failed to load requests.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
    const pollTimer = setInterval(() => {
      loadRequests();
    }, 10000);
    return () => clearInterval(pollTimer);
  }, [loadRequests]);

  useEffect(() => {
    const clockTimer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(clockTimer);
  }, []);

  async function handleManualRefresh() {
    setRefreshing(true);
    await loadRequests();
  }

  async function handleReveal(item) {
    const ticketId = item.ticket_id ?? item.ticketId ?? '';
    setError('');
    setBusyId(item.id);
    try {
      const data = await api.revealCredential(item.id);
      setActiveCredential({ data, ticketId });
      await loadRequests();
    } catch (err) {
      setError(err.message || 'Failed to reveal credential.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevoke(id) {
    setError('');
    setBusyId(id);
    try {
      await api.revokeRequest(id);
      await loadRequests();
    } catch (err) {
      setError(err.message || 'Failed to revoke lease.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-sm font-semibold text-slate-900 whitespace-nowrap">
              JIT Secret Broker
            </h1>
            <span className="text-xs font-mono px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-600">
              {user?.role || 'DEVELOPER'}
            </span>
          </div>

          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xs text-slate-500 truncate hidden sm:inline">
              {user?.email}
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5">
          <RequestForm onCreated={loadRequests} />
        </div>

        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">My requests</h2>
              <p className="text-sm text-slate-500 mt-1">
                Approved credentials can be revealed once and expire automatically.
              </p>
            </div>
            <button
              type="button"
              disabled={refreshing}
              onClick={handleManualRefresh}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0 cursor-pointer"
            >
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>

          {error && (
            <p className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {error}
            </p>
          )}

          {loading ? (
            <p className="text-sm text-slate-500 py-8 text-center">Loading requests...</p>
          ) : requests.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-md">
              No requests submitted yet.
            </p>
          ) : (
            <div className="overflow-x-auto -mx-6 px-6">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 uppercase tracking-wide">
                    <th className="py-2.5 pr-4">Ticket</th>
                    <th className="py-2.5 pr-4">Access</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Lease</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {requests.map((item) => {
                    const status = normalizeStatus(item.status);
                    const badgeClass =
                      STATUS_STYLES[status] || 'bg-slate-100 text-slate-700 border-slate-200';
                    const ticketId = item.ticket_id ?? item.ticketId ?? '-';
                    const accessLevel = item.access_level ?? item.accessLevel ?? '-';
                    const ttlMinutes = item.ttl_minutes ?? item.ttlMinutes;
                    const expiresAt = item.expires_at ?? item.expiresAt;
                    const revealed = Boolean(
                      status === 'REVEALED' ||
                        item.revealed_at ||
                        item.revealedAt ||
                        item.secret_revealed ||
                        item.secretRevealed ||
                        item.revealed
                    );
                    const countdown = formatCountdown(expiresAt, now);
                    const isExpired = countdown === 'Expired';
                    const canReveal =
                      (status === 'APPROVED' || status === 'ACTIVE') && !revealed && !isExpired;
                    const canRevoke =
                      (status === 'APPROVED' || status === 'ACTIVE' || status === 'REVEALED') &&
                      !isExpired;
                    const isBusy = busyId === item.id;

                    return (
                      <tr key={item.id} className="align-top">
                        <td className="py-3 pr-4">
                          <div className="font-mono text-xs text-slate-900 whitespace-nowrap">
                            {ticketId}
                          </div>
                          {item.reason && (
                            <div className="text-xs text-slate-500 mt-0.5 max-w-[200px] truncate">
                              {item.reason}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <div className="font-mono text-xs text-slate-900">{accessLevel}</div>
                          {ttlMinutes ? (
                            <div className="text-xs text-slate-500 mt-0.5">{ttlMinutes} min</div>
                          ) : null}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-medium ${badgeClass}`}
                          >
                            {status || 'UNKNOWN'}
                          </span>
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                          {expiresAt ? countdown : '-'}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {canReveal && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleReveal(item)}
                                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                              >
                                {isBusy ? 'Loading...' : 'Reveal'}
                              </button>
                            )}
                            {canRevoke && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRevoke(item.id)}
                                className="rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                              >
                                Revoke
                              </button>
                            )}
                            {!canReveal && !canRevoke && (
                              <span className="text-xs text-slate-400">
                                {revealed ? 'Revealed' : '-'}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <CredentialModal
        credential={activeCredential?.data || null}
        ticketId={activeCredential?.ticketId || ''}
        onClose={() => setActiveCredential(null)}
      />
    </div>
  );
}