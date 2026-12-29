import { useState } from 'react';
import { api } from '../api/client';

function formatTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString();
}

function shortHash(value) {
  if (!value) return '-';
  const text = String(value);
  if (text.length <= 16) return text;
  return `${text.slice(0, 12)}...`;
}

function formatDetails(details) {
  if (details === null || details === undefined || details === '') return '-';
  if (typeof details === 'string') return details;
  const entries = Object.entries(details);
  if (entries.length === 0) return '-';
  try {
    return JSON.stringify(details);
  } catch {
    return '-';
  }
}

export default function AuditTable({ events = [], loading = false }) {
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState(null);
  const [verifyError, setVerifyError] = useState('');

  async function handleVerify() {
    setVerifyError('');
    setVerifying(true);
    try {
      const result = await api.verifyAudit();
      setVerification(result);
    } catch (err) {
      setVerification(null);
      setVerifyError(err.message || 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  }

  const totalEntries = verification?.totalEntries ?? verification?.total_entries;
  const headHash = verification?.headHash ?? verification?.head_hash;
  const verifiedAt = verification?.verifiedAt ?? verification?.verified_at;
  const brokenAt =
    verification?.brokenAtSeq ?? verification?.broken_at_seq ?? verification?.brokenAt;

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Audit log</h2>
          <p className="text-sm text-slate-500 mt-1">
            Append-only event trail linked by cryptographic hashes.
          </p>
        </div>

        <button
          type="button"
          disabled={verifying}
          onClick={handleVerify}
          className="inline-flex items-center justify-center rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 self-start cursor-pointer"
        >
          {verifying ? 'Verifying...' : 'Verify chain'}
        </button>
      </div>

      {verifyError && (
        <p className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {verifyError}
        </p>
      )}

      {verification && verification.valid && (
        <div className="mb-4 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2.5 space-y-1">
          <div className="font-medium">
            Chain verified{totalEntries !== undefined ? ` (${totalEntries} entries)` : ''}
          </div>
          <div className="text-xs text-emerald-700 flex flex-wrap gap-x-4 gap-y-1">
            {headHash && (
              <span className="font-mono break-all" title={headHash}>
                Head: {shortHash(headHash)}
              </span>
            )}
            {verifiedAt && <span>Checked {formatTime(verifiedAt)}</span>}
          </div>
        </div>
      )}

      {verification && !verification.valid && (
        <div className="mb-4 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md px-3 py-2.5 space-y-1">
          <div className="font-medium">
            Chain integrity check failed
            {brokenAt !== undefined && brokenAt !== null ? ` at seq #${brokenAt}` : ''}
          </div>
          {verification.reason && (
            <div className="text-xs text-red-700">{verification.reason}</div>
          )}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500 py-8 text-center">Loading audit events...</p>
      ) : events.length === 0 ? (
        <p className="text-sm text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-md">
          No audit events recorded yet.
        </p>
      ) : (
        <div className="overflow-x-auto -mx-6 px-6">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 uppercase tracking-wide">
                <th className="py-2.5 pr-4">Seq</th>
                <th className="py-2.5 pr-4">Time</th>
                <th className="py-2.5 pr-4">Event</th>
                <th className="py-2.5 pr-4">Ticket</th>
                <th className="py-2.5 pr-4">Actor</th>
                <th className="py-2.5 pr-4">Details</th>
                <th className="py-2.5 pr-4">Prev hash</th>
                <th className="py-2.5">Event hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {events.map((event, index) => {
                const seq = event.seq ?? index;
                const eventType = event.eventType ?? event.event_type ?? '-';
                const ticketId = event.ticketId ?? event.ticket_id ?? '-';
                const actor =
                  event.actorEmail ??
                  event.actor_email ??
                  event.actorId ??
                  event.actor_id ??
                  '-';
                const details = formatDetails(event.details ?? event.metadata);
                const prevHash = event.prevHash ?? event.prev_hash ?? '';
                const eventHash =
                  event.eventHash ?? event.event_hash ?? event.entry_hash ?? '';
                const createdAt = event.createdAt ?? event.created_at;

                return (
                  <tr key={event.seq ?? event.id ?? index} className="align-top">
                    <td className="py-3 pr-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {seq}
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-500 whitespace-nowrap">
                      {formatTime(createdAt)}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span className="inline-flex items-center px-2 py-0.5 rounded border border-slate-200 bg-slate-50 font-mono text-xs text-slate-800">
                        {eventType}
                      </span>
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-900 whitespace-nowrap">
                      {ticketId}
                    </td>
                    <td
                      className="py-3 pr-4 font-mono text-xs text-slate-600 whitespace-nowrap max-w-[160px] truncate"
                      title={String(actor)}
                    >
                      {actor}
                    </td>
                    <td
                      className="py-3 pr-4 font-mono text-xs text-slate-600 max-w-xs break-all"
                      title={details !== '-' ? details : undefined}
                    >
                      {details}
                    </td>
                    <td
                      className="py-3 pr-4 font-mono text-xs text-slate-500 whitespace-nowrap"
                      title={prevHash || undefined}
                    >
                      {shortHash(prevHash)}
                    </td>
                    <td
                      className="py-3 font-mono text-xs text-slate-700 whitespace-nowrap"
                      title={eventHash || undefined}
                    >
                      {shortHash(eventHash)}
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