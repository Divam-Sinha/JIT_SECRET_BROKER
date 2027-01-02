import { useState } from 'react';
import { api } from '../api/client';
import { AlertIcon, CheckIcon, ClockIcon, XIcon } from './Icons';

const STATUS_META = {
  PENDING: {
    pill: 'bg-amber-400/[0.08] text-amber-200/95 border-amber-300/25',
    dot: 'bg-amber-300 animate-pulse',
  },
  APPROVED: {
    pill: 'bg-emerald-400/[0.08] text-emerald-200/95 border-emerald-300/25',
    dot: 'bg-emerald-300',
  },
  ACTIVE: {
    pill: 'bg-emerald-400/[0.08] text-emerald-200/95 border-emerald-300/25',
    dot: 'bg-emerald-300 animate-pulse',
  },
  REVEALED: {
    pill: 'bg-sky-300/[0.08] text-sky-200/95 border-sky-300/25',
    dot: 'bg-sky-300',
  },
  REJECTED: {
    pill: 'bg-rose-400/[0.08] text-rose-200/95 border-rose-300/25',
    dot: 'bg-rose-300',
  },
  REVOKED: {
    pill: 'bg-rose-400/[0.08] text-rose-200/95 border-rose-300/25',
    dot: 'bg-rose-300',
  },
  EXPIRED: {
    pill: 'bg-white/[0.03] text-zinc-400 border-white/[0.09]',
    dot: 'bg-zinc-500',
  },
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

function getInitials(email) {
  if (!email || email === '-') return '?';
  return String(email).slice(0, 2).toUpperCase();
}

export default function ApprovalQueue({ requests = [], loading = false, onUpdated }) {
  const [filter, setFilter] = useState('ALL');
  const [busyId, setBusyId] = useState(null);
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [error, setError] = useState('');

  const counts = {
    ALL: requests.length,
    PENDING: requests.filter((r) => normalizeStatus(r.status) === 'PENDING').length,
    ACTIVE: requests.filter((r) => {
      const s = normalizeStatus(r.status);
      return s === 'APPROVED' || s === 'ACTIVE' || s === 'REVEALED';
    }).length,
    CLOSED: requests.filter((r) => {
      const s = normalizeStatus(r.status);
      return s === 'REJECTED' || s === 'REVOKED' || s === 'EXPIRED';
    }).length,
  };

  const filteredRequests = requests.filter((item) => {
    const status = normalizeStatus(item.status);
    if (filter === 'ALL') return true;
    if (filter === 'PENDING') return status === 'PENDING';
    if (filter === 'ACTIVE') return status === 'APPROVED' || status === 'ACTIVE' || status === 'REVEALED';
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
    { key: 'ACTIVE', label: 'Active' },
    { key: 'CLOSED', label: 'Closed' },
  ];

  return (
    <section className="cinema-surface rounded-2xl p-6 sm:p-7 animate-cinema-in stagger-2">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 mb-5 border-b border-white/[0.07]">
        <div>
          <div className="cinema-kicker text-[10px] text-emerald-200/80">Governance Queue</div>
          <h2 className="cinema-title text-lg font-medium text-white mt-0.5">
            Access approval queue
          </h2>
          <p className="text-xs text-zinc-400 font-light mt-1">
            Approve ticket-bound requests, deny unsafe access, or terminate active leases immediately.
          </p>
        </div>

        <div className="inline-flex flex-wrap gap-1 bg-black/45 p-1 rounded-xl border border-white/[0.07] self-start">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-all duration-200 cursor-pointer ${
                filter === tab.key
                  ? 'bg-emerald-300/[0.12] text-emerald-200 border-emerald-300/30'
                  : 'text-zinc-400 hover:text-zinc-200 border-transparent'
              }`}
            >
              {tab.label}
              <span className="font-mono text-[10px] opacity-75">{counts[tab.key]}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mb-5 flex items-start gap-2.5 text-xs text-rose-200/95 bg-rose-500/[0.09] border border-rose-400/25 rounded-xl px-3.5 py-2.5">
          <AlertIcon className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{error}</span>
        </div>
      )}

      {loading ? (
        <div className="py-14 flex flex-col items-center justify-center gap-3 text-zinc-400 text-xs">
          <span className="w-5 h-5 rounded-full border-2 border-white/10 border-t-emerald-300 animate-spin" />
          Loading requests...
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="text-xs text-zinc-500 font-light py-14 text-center border border-dashed border-white/[0.08] rounded-xl bg-black/25">
          No requests match this filter.
        </div>
      ) : (
        <div className="overflow-x-auto -mx-6 sm:-mx-7 px-6 sm:px-7">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-white/[0.07] cinema-kicker text-[10px] text-zinc-500">
                <th className="py-3 pr-4 font-normal">Ticket</th>
                <th className="py-3 pr-4 font-normal">Employee</th>
                <th className="py-3 pr-4 font-normal">Scope / TTL</th>
                <th className="py-3 pr-4 font-normal">Justification</th>
                <th className="py-3 pr-4 font-normal">Status</th>
                <th className="py-3 pr-4 font-normal">Expires</th>
                <th className="py-3 text-right font-normal">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {filteredRequests.map((item) => {
                const status = normalizeStatus(item.status);
                const meta = STATUS_META[status] || STATUS_META.EXPIRED;
                const ticketId = item.ticket_id ?? item.ticketId ?? '-';
                const requester =
                  item.requester_email ?? item.requesterEmail ?? item.user_email ?? '-';
                const accessLevel = item.access_level ?? item.accessLevel ?? '-';
                const ttlMinutes = item.ttl_minutes ?? item.ttlMinutes;
                const expiresAt = item.expires_at ?? item.expiresAt;
                const isBusy = busyId === item.id;
                const isRejecting = rejectingId === item.id;
                const canRevoke =
                  status === 'APPROVED' || status === 'ACTIVE' || status === 'REVEALED';

                return (
                  <tr
                    key={item.id}
                    className="align-top hover:bg-white/[0.02] transition-colors duration-150"
                  >
                    <td className="py-4 pr-4 whitespace-nowrap">
                      <span className="inline-flex items-center font-mono text-xs text-zinc-100 bg-black/50 border border-white/[0.09] rounded-lg px-2.5 py-1">
                        {ticketId}
                      </span>
                    </td>

                    <td className="py-4 pr-4 whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-full bg-white/[0.04] border border-white/[0.09] text-[10px] font-mono text-zinc-300 flex items-center justify-center shrink-0">
                          {getInitials(requester)}
                        </span>
                        <span className="text-xs text-zinc-200">{requester}</span>
                      </div>
                    </td>

                    <td className="py-4 pr-4 whitespace-nowrap">
                      <div className="font-mono text-xs text-zinc-200">{accessLevel}</div>
                      {ttlMinutes ? (
                        <div className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-500 mt-0.5">
                          <ClockIcon className="w-3 h-3" />
                          {ttlMinutes}m
                        </div>
                      ) : null}
                    </td>

                    <td className="py-4 pr-4 text-xs text-zinc-400 font-light max-w-xs break-words leading-relaxed">
                      {item.reason || '-'}
                    </td>

                    <td className="py-4 pr-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-mono ${meta.pill}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                        {status || 'UNKNOWN'}
                      </span>
                    </td>

                    <td className="py-4 pr-4 font-mono text-[11px] text-zinc-500 whitespace-nowrap">
                      {formatTime(expiresAt)}
                    </td>

                    <td className="py-4 text-right whitespace-nowrap">
                      {status === 'PENDING' && !isRejecting && (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleApprove(item.id)}
                            className="cinema-btn-sheen inline-flex items-center gap-1 rounded-lg bg-zinc-100 hover:bg-white px-3 py-1.5 text-xs font-medium text-[#07090d] disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            <CheckIcon className="w-3.5 h-3.5" />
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
                            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.09] bg-white/[0.03] hover:bg-white/[0.07] px-3 py-1.5 text-xs font-medium text-zinc-300 disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            <XIcon className="w-3.5 h-3.5" />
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
                            className="w-48 rounded-lg bg-black/55 border border-white/[0.1] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-rose-400/20 focus:border-rose-300/45"
                          />
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRejectConfirm(item.id)}
                              className="rounded-lg border border-rose-400/30 bg-rose-500/[0.12] px-2.5 py-1 text-xs font-medium text-rose-200 hover:bg-rose-500/[0.2] disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              {isBusy ? 'Denying...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectingId(null);
                                setRejectReason('');
                              }}
                              className="rounded-lg border border-white/[0.08] px-2.5 py-1 text-xs font-medium text-zinc-400 hover:bg-white/[0.05] disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {canRevoke && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRevoke(item.id)}
                          className="rounded-lg border border-rose-400/30 bg-rose-500/[0.09] px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/[0.18] disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          {isBusy ? 'Revoking...' : 'Revoke'}
                        </button>
                      )}

                      {status !== 'PENDING' && !canRevoke && (
                        <span className="text-xs text-zinc-600">-</span>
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