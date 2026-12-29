import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import ApprovalQueue from '../components/ApprovalQueue';
import AuditTable from '../components/AuditTable';

function normalizeStatus(status) {
  return String(status || '').toUpperCase();
}

function isLeaseActive(item) {
  const status = normalizeStatus(item.status);
  if (status !== 'APPROVED' && status !== 'ACTIVE' && status !== 'REVEALED') {
    return false;
  }
  const expiresAt = item.expires_at ?? item.expiresAt;
  if (!expiresAt) return true;
  const expiryTime = new Date(expiresAt).getTime();
  return Number.isNaN(expiryTime) || expiryTime > Date.now();
}

export default function AdminView({ user, onLogout }) {
  const [activeTab, setActiveTab] = useState('REQUESTS');
  const [requests, setRequests] = useState([]);
  const [events, setEvents] = useState([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [loadingAudit, setLoadingAudit] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    const [reqResult, auditResult] = await Promise.allSettled([
      api.listRequests(),
      api.listAudit(),
    ]);

    const errors = [];

    if (reqResult.status === 'fulfilled') {
      const data = reqResult.value;
      setRequests(Array.isArray(data) ? data : data.requests || []);
    } else {
      errors.push(reqResult.reason?.message || 'Failed to load requests.');
    }

    if (auditResult.status === 'fulfilled') {
      const data = auditResult.value;
      setEvents(Array.isArray(data) ? data : data.events || data.logs || []);
    } else {
      errors.push(auditResult.reason?.message || 'Failed to load audit events.');
    }

    setError(errors.join(' '));
    setLoadingRequests(false);
    setLoadingAudit(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadAll();
    const pollTimer = setInterval(loadAll, 10000);
    return () => clearInterval(pollTimer);
  }, [loadAll]);

  async function handleManualRefresh() {
    setRefreshing(true);
    await loadAll();
  }

  const pendingCount = requests.filter(
    (item) => normalizeStatus(item.status) === 'PENDING'
  ).length;
  const activeCount = requests.filter(isLeaseActive).length;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-sm font-semibold text-slate-900 whitespace-nowrap">
              JIT Secret Broker
            </h1>
            <span className="text-xs font-mono px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-600">
              {user?.role || 'ADMIN'}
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

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
            <div className="text-xs font-medium text-slate-500">Pending approval</div>
            <div className="text-2xl font-semibold text-slate-900 mt-1">{pendingCount}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
            <div className="text-xs font-medium text-slate-500">Active leases</div>
            <div className="text-2xl font-semibold text-slate-900 mt-1">{activeCount}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
            <div className="text-xs font-medium text-slate-500">Audit events</div>
            <div className="text-2xl font-semibold text-slate-900 mt-1">{events.length}</div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="inline-flex gap-1 bg-slate-100 p-1 rounded-md border border-slate-200 self-start">
            <button
              type="button"
              onClick={() => setActiveTab('REQUESTS')}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                activeTab === 'REQUESTS'
                  ? 'bg-white text-slate-900 border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              Approval queue ({pendingCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('AUDIT')}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                activeTab === 'AUDIT'
                  ? 'bg-white text-slate-900 border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              Audit log
            </button>
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={handleManualRefresh}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 self-start sm:self-auto cursor-pointer"
          >
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        {error && (
          <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {error}
          </p>
        )}

        {activeTab === 'REQUESTS' ? (
          <ApprovalQueue
            requests={requests}
            loading={loadingRequests}
            onUpdated={loadAll}
          />
        ) : (
          <AuditTable events={events} loading={loadingAudit} />
        )}
      </main>
    </div>
  );
}