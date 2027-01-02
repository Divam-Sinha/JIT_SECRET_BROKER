import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import ApprovalQueue from '../components/ApprovalQueue';
import AuditTable from '../components/AuditTable';
import {
  ActivityIcon,
  AlertIcon,
  ClockIcon,
  KeyIcon,
  LinkIcon,
  LogoutIcon,
  RefreshIcon,
  ShieldIcon,
} from '../components/Icons';

function normalizeStatus(status) {
  return String(status || '').toUpperCase();
}

function extractRequests(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.requests)) return data.requests;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

function extractAuditEvents(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.events)) return data.events;
  if (Array.isArray(data?.logs)) return data.logs;
  if (Array.isArray(data?.entries)) return data.entries;
  if (Array.isArray(data?.auditLogs)) return data.auditLogs;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

export default function AdminView({ user, onLogout }) {
  const [activeTab, setActiveTab] = useState('QUEUE');
  const [requests, setRequests] = useState([]);
  const [auditEvents, setAuditEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadAll = useCallback(async (silent = false) => {
    setError('');
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const fetchRequests = api.listRequests || api.getRequests;
      const fetchAudit =
        api.listAudit || api.getAuditLogs || api.getAudit || api.auditLogs;

      const [reqResult, auditResult] = await Promise.allSettled([
        fetchRequests ? fetchRequests() : Promise.resolve([]),
        fetchAudit ? fetchAudit() : Promise.resolve([]),
      ]);

      const errors = [];

      if (reqResult.status === 'fulfilled') {
        setRequests(extractRequests(reqResult.value));
      } else {
        errors.push(reqResult.reason?.message || 'Failed to load approval queue.');
      }

      if (auditResult.status === 'fulfilled') {
        setAuditEvents(extractAuditEvents(auditResult.value));
      } else {
        errors.push(auditResult.reason?.message || 'Failed to load audit log.');
      }

      if (errors.length > 0) {
        setError(errors.join(' '));
      }
    } catch (err) {
      setError(err.message || 'Failed to load admin console data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  const pendingCount = requests.filter(
    (item) => normalizeStatus(item.status) === 'PENDING'
  ).length;

  const activeCount = requests.filter((item) => {
    const status = normalizeStatus(item.status);
    return status === 'APPROVED' || status === 'ACTIVE' || status === 'REVEALED';
  }).length;

  const stats = [
    {
      label: 'Pending Reviews',
      value: pendingCount,
      hint: 'Awaiting admin decision',
      icon: ClockIcon,
      highlight: pendingCount > 0,
    },
    {
      label: 'Active Leases',
      value: activeCount,
      hint: 'Approved or currently live',
      icon: KeyIcon,
      highlight: false,
    },
    {
      label: 'Total Requests',
      value: requests.length,
      hint: 'All recorded tickets',
      icon: ActivityIcon,
      highlight: false,
    },
    {
      label: 'Audit Entries',
      value: auditEvents.length,
      hint: 'SHA-256 chained events',
      icon: LinkIcon,
      highlight: false,
    },
  ];

  const isQueueTab = activeTab === 'QUEUE';

  return (
    <div className="cinema-stage cinema-stage-admin flex flex-col">
      <div className="cinema-grain" aria-hidden="true" />
      <div className="cinema-vignette" aria-hidden="true" />

      <header className="cinema-header sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-300/[0.08] border border-emerald-300/25 text-emerald-200/90 flex items-center justify-center shrink-0">
              <ShieldIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="cinema-title text-sm font-medium text-zinc-100 truncate">
                JIT Secret Broker
              </div>
              <div className="cinema-kicker text-[10px] text-emerald-200/75 truncate">
                Admin Governance Console
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.03] border border-white/[0.08]">
              <ShieldIcon className="w-3.5 h-3.5 text-emerald-200/80" />
              <span className="font-mono text-xs text-zinc-300">{user?.email || 'Admin'}</span>
              <span className="cinema-kicker text-[9px] text-emerald-200 bg-emerald-300/[0.1] border border-emerald-300/25 rounded-full px-2 py-0.5">
                Admin
              </span>
            </div>

            <button
              type="button"
              onClick={() => loadAll(true)}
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
            <div className="cinema-kicker text-[10px] text-emerald-200/80">
              Governance & Audit
            </div>
            <h1 className="cinema-title text-2xl sm:text-3xl font-medium text-white mt-1">
              Review leases and verify ledger integrity
            </h1>
            <p className="text-sm text-zinc-400 font-light mt-1.5 max-w-xl">
              Approve scoped tickets, revoke active sessions on demand, and validate the immutable hash chain.
            </p>
          </div>

          <div className="relative inline-grid grid-cols-2 p-1 rounded-xl bg-black/45 border border-white/[0.08] self-start md:self-auto min-w-[270px]">
            <div
              aria-hidden="true"
              className={`absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-lg bg-emerald-300/[0.12] border border-emerald-200/25 transition-transform duration-300 ease-out ${
                isQueueTab ? 'translate-x-0' : 'translate-x-full'
              }`}
            />

            <button
              type="button"
              onClick={() => setActiveTab('QUEUE')}
              className={`relative z-10 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                isQueueTab ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <span>Approval queue</span>
              <span className="font-mono text-[10px] opacity-80">{pendingCount}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('AUDIT')}
              className={`relative z-10 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                !isQueueTab ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <span>Audit log</span>
              <span className="font-mono text-[10px] opacity-80">{auditEvents.length}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-cinema-in stagger-1">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="cinema-surface-subtle rounded-2xl p-5 flex items-start justify-between gap-4"
              >
                <div>
                  <div className="cinema-kicker text-[10px] text-zinc-500">{stat.label}</div>
                  <div className="flex items-baseline gap-2 mt-2">
                    <span className="cinema-title text-3xl font-medium text-white">
                      {stat.value}
                    </span>
                    {stat.highlight && (
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" />
                    )}
                  </div>
                  <div className="text-xs text-zinc-500 font-light mt-1">{stat.hint}</div>
                </div>
                <div className="w-9 h-9 rounded-xl bg-white/[0.03] border border-white/[0.07] text-emerald-200/80 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
              </div>
            );
          })}
        </div>

        {error && (
          <div className="flex items-start gap-2.5 text-xs text-rose-200/95 bg-rose-500/[0.09] border border-rose-400/25 rounded-xl px-4 py-3 animate-cinema-in">
            <AlertIcon className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{error}</span>
          </div>
        )}

        {isQueueTab ? (
          <ApprovalQueue
            requests={requests}
            loading={loading}
            onUpdated={() => loadAll(true)}
          />
        ) : (
          <AuditTable events={auditEvents} loading={loading} />
        )}
      </main>
    </div>
  );
}