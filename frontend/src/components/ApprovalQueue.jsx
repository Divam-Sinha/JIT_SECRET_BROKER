import { useState } from 'react';
import { api } from '../api/client';

const STATUS_STYLES = {
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
  REVOKED: 'bg-red-50 text-red-700 border-red-200',
  EXPIRED: 'bg-slate-100 text-slate-600 border-slate-200',
};

function formatTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString();
}

function normalizeStatus(status) {
  return String(status || '').toUpperCase();
}

export default function ApprovalQueue({ requests = [], loading = false, onUpdated }) {
  const [filter, setFilter] = useState('ALL');
  const [busyId, setBusyId] = useState(null);
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [error, setError] = useState('');

  const filteredRequests = requests.filter((item) => {
    const status = normalizeStatus(item.status);
    if (filter === 'ALL') return true;
    if (filter === 'PENDING') return status === 'PENDING';
    if (filter === 'ACTIVE') return status === 'APPROVED' || status === 'ACTIVE';
    return status === 'REJECTED' || status === 'REVOKED' || status === 'EXPIRED';
  });

  async function runAction(id, action) {
    setError('');
    setBusyId(id);
    try {
      await action();
      setRejectingId(null);
      setRejectReason('');
      if (onUpdated) {
        await onUpdated();
      }
    } catch (err) {
      setError(err.message || 'Action failed.');
    } finally {
      setBusyId(null);
    }
  }

  function handleApprove(id) {
    runAction(id, () => api.approveRequest(id));
  }

  function handleRejectConfirm(id) {
    const trimmed = rejectReason.trim();
    const payload = trimmed ? { reason: trimmed } : {};
    runAction(id, () => api.rejectRequest(id, payload));
  }

  function handleRevoke(id) {
    runAction(id, () => api.revokeRequest(id));
  }

  const tabs = [
    { key: 'ALL', label: 'All' },
    { key: 'PENDING', label: 'Pending' },
    { key: 'ACTIVE', label: 'Approved / Active' },
    { key: 'CLOSED', label: 'Closed' },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Access requests</h2>
          <p className="text-sm text-slate-500 mt-1">
            Approve pending tickets, reject invalid requests, or revoke active leases.
          </p>
        </div>

        <div className="inline-flex flex-wrap gap-1 bg-slate-100 p-1 rounded-md border border-slate-200 self-start">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                filter === tab.key
                  ? 'bg-white text-slate-900 border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-slate-500 py-8 text-center">Loading requests...</p>
      ) : filteredRequests.length === 0 ? (
        <p className="text-sm text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-md">
          No requests match this view.
        </p>
      ) : (
        <div className="overflow-x-auto -mx-6 px-6">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 uppercase tracking-wide">
                <th className="py-2.5 pr-4">Ticket</th>
                <th className="py-2.5 pr-4">Requester</th>
                <th className="py-2.5 pr-4">Access</th>
                <th className="py-2.5 pr-4">Reason</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 pr-4">Expires</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredRequests.map((item) => {
                const status = normalizeStatus(item.status);
                const badgeClass =
                  STATUS_STYLES[status] || 'bg-slate-100 text-slate-700 border-slate-200';
                const ticketId = item.ticket_id ?? item.ticketId ?? '-';
                const requester =
                  item.requester_email ?? item.requesterEmail ?? item.user_email ?? '-';
                const accessLevel = item.access_level ?? item.accessLevel ?? '-';
                const ttlMinutes = item.ttl_minutes ?? item.ttlMinutes;
                const expiresAt = item.expires_at ?? item.expiresAt;
                const isBusy = busyId === item.id;
                const isRejecting = rejectingId === item.id;

                return (
                  <tr key={item.id} className="align-top">
                    <td className="py-3 pr-4 font-mono text-xs text-slate-900 whitespace-nowrap">
                      {ticketId}
                    </td>
                    <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">{requester}</td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <div className="font-mono text-xs text-slate-900">{accessLevel}</div>
                      {ttlMinutes ? (
                        <div className="text-xs text-slate-500 mt-0.5">{ttlMinutes} min</div>
                      ) : null}
                    </td>
                    <td className="py-3 pr-4 text-slate-600 max-w-xs break-words">
                      {item.reason || '-'}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-medium ${badgeClass}`}
                      >
                        {status || 'UNKNOWN'}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-500 whitespace-nowrap">
                      {formatTime(expiresAt)}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {status === 'PENDING' && !isRejecting && (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleApprove(item.id)}
                            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                          >
                            {isBusy ? 'Working...' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRejectingId(item.id);
                              setRejectReason('');
                              setError('');
                            }}
                            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      )}

                      {status === 'PENDING' && isRejecting && (
                        <div className="flex flex-col items-end gap-2">
                          <input
                            type="text"
                            maxLength={200}
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="Reason (optional)"
                            className="w-44 rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
                          />
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRejectConfirm(item.id)}
                              className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                            >
                              {isBusy ? 'Rejecting...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectingId(null);
                                setRejectReason('');
                              }}
                              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {(status === 'APPROVED' || status === 'ACTIVE') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRevoke(item.id)}
                          className="rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? 'Revoking...' : 'Revoke'}
                        </button>
                      )}

                      {status !== 'PENDING' &&
                        status !== 'APPROVED' &&
                        status !== 'ACTIVE' && (
                          <span className="text-xs text-slate-400">-</span>
                        )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}