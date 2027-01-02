import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import CredentialModal from '../components/CredentialModal';
import RequestForm from '../components/RequestForm';
import {
  ActivityIcon,
  AlertIcon,
  ClockIcon,
  EyeIcon,
  KeyIcon,
  LockIcon,
  LogoutIcon,
  RefreshIcon,
  ShieldIcon,
  UserIcon,
} from '../components/Icons';

const STATUS_META = {
  PENDING: {
    pill: 'bg-amber-400/[0.08] text-amber-200/95 border-amber-300/25',
    dot: 'bg-amber-300 animate-pulse',
  },
  APPROVED: {
    pill: 'bg-emerald-400/[0.08] text-emerald-200/95 border-emerald-300/25',
    dot: 'bg-emerald-300 animate-pulse',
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

function normalizeStatus(status) {
  return String(status || '').toUpperCase();
}

function formatTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString();
}

function extractList(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.requests)) return data.requests;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

export default function DeveloperView({ user, onLogout }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('ALL');
  const [error, setError] = useState('');
  const [revealingId, setRevealingId] = useState(null);
  const [activeSecret, setActiveSecret] = useState(null);
  const [activeTicketId, setActiveTicketId] = useState('');

  const loadRequests = useCallback(async (silent = false) => {
    setError('');
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const fetcher = api.listRequests || api.getRequests;
      const data = await fetcher();
      setRequests(extractList(data));
    } catch (err) {
      setError(err.message || 'Failed to load your requests.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadRequests(false);
  }, [loadRequests]);

  async function handleReveal(item) {
    setError('');
    setRevealingId(item.id);
    try {
      const revealer = api.revealRequest || api.revealSecret || api.revealCredentials;
      const result = await revealer(item.id);
      const credential = result?.credential || result;
      setActiveTicketId(item.ticket_id ?? item.ticketId ?? '');
      setActiveSecret(credential);
      await loadRequests(true);
    } catch (err) {
      setError(err.message || 'Unable to reveal secret. It may have expired or already been viewed.');
    } finally {
      setRevealingId(null);
    }
  }

  const counts = {
    ALL: requests.length,
    PENDING: requests.filter((r) => normalizeStatus(r.status) === 'PENDING').length,
    READY: requests.filter((r) => {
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
    if (filter === 'READY') return status === 'APPROVED' || status === 'ACTIVE' || status === 'REVEALED';
    return status === 'REJECTED' || status === 'REVOKED' || status === 'EXPIRED';
  });

  const tabs = [
    { key: 'ALL', label: 'All' },
    { key: 'PENDING', label: 'Pending' },
    { key: 'READY', label: 'Approved' },
    { key: 'CLOSED', label: 'Closed' },
  ];

  const stats = [
    {
      label: 'Total Requests',
      value: counts.ALL,
      hint: 'Ticket-bound submissions',
      icon: ActivityIcon,
    },
    {
      label: 'Pending Approval',
      value: counts.PENDING,
      hint: 'Waiting on admin review',
      icon: ClockIcon,
    },
    {
      label: 'Active / Approved',
      value: counts.READY,
      hint: 'Ready or currently leased',
      icon: KeyIcon,
    },
  ];

  return (
    <div className="cinema-stage flex flex-col">
      <div className="cinema-grain" aria-hidden="true" />
      <div className="cinema-vignette" aria-hidden="true" />

      <header className="cinema-header sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-300/[0.08] border border-sky-300/25 text-sky-200/90 flex items-center justify-center shrink-0">
              <ShieldIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="cinema-title text-sm font-medium text-zinc-100 truncate">
                JIT Secret Broker
              </div>
              <div className="cinema-kicker text-[10px] text-sky-200/75 truncate">
                Employee Workspace
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.03] border border-white/[0.08]">
              <UserIcon className="w-3.5 h-3.5 text-sky-200/80" />
              <span className="font-mono text-xs text-zinc-300">{user?.email || 'Employee'}</span>
              <span className="cinema-kicker text-[9px] text-sky-200 bg-sky-300/[0.1] border border-sky-300/25 rounded-full px-2 py-0.5">
                Employee
              </span>
            </div>

            <button
              type="button"
              onClick={() => loadRequests(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] px-3 py-2 text-xs font-medium text-zinc-300 hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RefreshIcon className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.03] hover:bg-rose-500/[0.1] border border-white/[0.08] hover:border-rose-400/25 px-3 py-2 text-xs font-medium text-zinc-300 hover:text-rose-200 transition-colors cursor-pointer"
            >
              <LogoutIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 animate-cinema-in">
          <div>
            <div className="cinema-kicker text-[10px] text-sky-200/80">
              Just-In-Time Access
            </div>
            <h1 className="cinema-title text-2xl sm:text-3xl font-medium text-white mt-1">
              Request and reveal temporary leases
            </h1>
            <p className="text-sm text-zinc-400 font-light mt-1.5 max-w-xl">
              Submit incident-linked requests and claim one-time PostgreSQL credentials once approved.
            </p>
          </div>

          <div className="inline-flex items-center gap-2 self-start md:self-auto px-3 py-1.5 rounded-full bg-white/[0.025] border border-white/[0.07]">
            <span className="w-1.5 h-1.5 rounded-full bg-sky-300 shadow-[0_0_8px_rgba(125,211,252,0.75)]" />
            <span className="font-mono text-[11px] text-zinc-400">
              Single-use Redis vault armed
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 animate-cinema-in stagger-1">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="cinema-surface-subtle rounded-2xl p-5 flex items-start justify-between gap-4"
              >
                <div>
                  <div className="cinema-kicker text-[10px] text-zinc-500">{stat.label}</div>
                  <div className="cinema-title text-3xl font-medium text-white mt-2">
                    {stat.value}
                  </div>
                  <div className="text-xs text-zinc-500 font-light mt-1">{stat.hint}</div>
                </div>
                <div className="w-9 h-9 rounded-xl bg-white/[0.03] border border-white/[0.07] text-sky-200/80 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5">
            <RequestForm onCreated={() => loadRequests(true)} />
          </div>

          <section className="lg:col-span-7 cinema-surface rounded-2xl p-6 sm:p-7 animate-cinema-in stagger-2">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 mb-5 border-b border-white/[0.07]">
              <div>
                <div className="cinema-kicker text-[10px] text-sky-200/80">Lease History</div>
                <h2 className="cinema-title text-lg font-medium text-white mt-0.5">
                  Your access requests
                </h2>
                <p className="text-xs text-zinc-400 font-light mt-1">
                  Approved leases unlock a one-time credential reveal before expiry.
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
                        ? 'bg-sky-300/[0.12] text-sky-200 border-sky-300/30'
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
                <span className="w-5 h-5 rounded-full border-2 border-white/10 border-t-sky-300 animate-spin" />
                Loading your requests...
              </div>
            ) : filteredRequests.length === 0 ? (
              <div className="text-xs text-zinc-500 font-light py-14 text-center border border-dashed border-white/[0.08] rounded-xl bg-black/25">
                No access requests found in this view.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredRequests.map((item) => {
                  const status = normalizeStatus(item.status);
                  const meta = STATUS_META[status] || STATUS_META.EXPIRED;
                  const ticketId = item.ticket_id ?? item.ticketId ?? '-';
                  const accessLevel = item.access_level ?? item.accessLevel ?? 'READ_ONLY';
                  const ttlMinutes = item.ttl_minutes ?? item.ttlMinutes;
                  const createdAt = item.created_at ?? item.createdAt;
                  const expiresAt = item.expires_at ?? item.expiresAt;
                  const revealedAt = item.revealed_at ?? item.revealedAt;
                  const rejectionReason = item.rejection_reason ?? item.rejectionReason;
                  const canReveal =
                    (status === 'APPROVED' || status === 'ACTIVE') && !revealedAt;
                  const isRevealing = revealingId === item.id;

                  return (
                    <article
                      key={item.id}
                      className="cinema-surface-subtle rounded-xl p-4 sm:p-5 space-y-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-zinc-100 bg-black/50 border border-white/[0.09] rounded-lg px-2.5 py-1">
                            {ticketId}
                          </span>
                          <span className="font-mono text-[11px] text-zinc-400 bg-white/[0.03] border border-white/[0.07] rounded-lg px-2 py-1">
                            {accessLevel}
                          </span>
                          {ttlMinutes ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400">
                              <ClockIcon className="w-3 h-3 text-zinc-500" />
                              {ttlMinutes}m
                            </span>
                          ) : null}
                        </div>

                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-mono ${meta.pill}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                          {status || 'UNKNOWN'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-300 font-light leading-relaxed break-words">
                        {item.reason || 'No justification provided.'}
                      </p>

                      {rejectionReason && (
                        <div className="text-[11px] text-rose-200/90 bg-rose-500/[0.07] border border-rose-400/20 rounded-lg px-3 py-2">
                          Admin note: {rejectionReason}
                        </div>
                      )}

                      <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-zinc-500">
                          <span>Created {formatTime(createdAt)}</span>
                          {expiresAt && <span>Expires {formatTime(expiresAt)}</span>}
                        </div>

                        {canReveal ? (
                          <button
                            type="button"
                            disabled={isRevealing}
                            onClick={() => handleReveal(item)}
                            className="cinema-btn-sheen inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 hover:bg-white text-[#07090d] px-3.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            {isRevealing ? (
                              <>
                                <span className="w-3.5 h-3.5 rounded-full border-2 border-zinc-900/25 border-t-zinc-900 animate-spin" />
                                Unlocking...
                              </>
                            ) : (
                              <>
                                <EyeIcon className="w-3.5 h-3.5" />
                                Reveal secret
                              </>
                            )}
                          </button>
                        ) : status === 'REVEALED' || revealedAt ? (
                          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-sky-200/75">
                            <LockIcon className="w-3 h-3" />
                            Secret already claimed
                          </span>
                        ) : status === 'PENDING' ? (
                          <span className="font-mono text-[11px] text-amber-200/70">
                            Awaiting approval
                          </span>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>

      <CredentialModal
        credential={activeSecret}
        ticketId={activeTicketId}
        onClose={() => {
          setActiveSecret(null);
          setActiveTicketId('');
        }}
      />
    </div>
  );
}