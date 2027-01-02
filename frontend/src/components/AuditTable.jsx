import { useState } from 'react';
import { api } from '../api/client';
import {
  AlertIcon,
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  LinkIcon,
  ShieldIcon,
} from './Icons';

function formatTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString();
}

function shortHash(value) {
  if (!value) return 'GENESIS';
  const text = String(value);
  if (text.length <= 14) return text;
  return `${text.slice(0, 8)}...${text.slice(-4)}`;
}

function formatDetails(details) {
  if (details === null || details === undefined || details === '') return '-';
  if (typeof details === 'string') return details;
  if (typeof details === 'object' && Object.keys(details).length === 0) return '-';
  try {
    return JSON.stringify(details);
  } catch {
    return '-';
  }
}

function getEventBadgeClass(type) {
  const normalized = String(type || '').toUpperCase();
  if (normalized.includes('APPROV') || normalized.includes('VERIFY')) {
    return 'bg-emerald-400/[0.08] text-emerald-200/95 border-emerald-300/25';
  }
  if (normalized.includes('REVOKE') || normalized.includes('REJECT') || normalized.includes('FAIL')) {
    return 'bg-rose-400/[0.08] text-rose-200/95 border-rose-300/25';
  }
  if (normalized.includes('REVEAL') || normalized.includes('REQUEST')) {
    return 'bg-sky-300/[0.08] text-sky-200/95 border-sky-300/25';
  }
  if (normalized.includes('EXPIRE')) {
    return 'bg-amber-400/[0.08] text-amber-200/95 border-amber-300/25';
  }
  return 'bg-white/[0.04] text-zinc-300 border-white/[0.1]';
}

export default function AuditTable({ events = [], loading = false }) {
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState(null);
  const [verifyError, setVerifyError] = useState('');
  const [copiedHash, setCopiedHash] = useState('');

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

  async function copyHash(hash) {
    if (!hash) return;
    try {
      await navigator.clipboard.writeText(String(hash));
      setCopiedHash(String(hash));
      setTimeout(() => {
        setCopiedHash((current) => (current === String(hash) ? '' : current));
      }, 1400);
    } catch {
      setCopiedHash('');
    }
  }

  const isValid = verification?.valid !== false;
  const totalEntries = verification?.totalEntries ?? verification?.total_entries;
  const headHash = verification?.headHash ?? verification?.head_hash;
  const verifiedAt = verification?.verifiedAt ?? verification?.verified_at;
  const brokenAt =
    verification?.brokenAtSeq ?? verification?.broken_at_seq ?? verification?.brokenAt;

  return (
    <section className="cinema-surface rounded-2xl p-6 sm:p-7 animate-cinema-in stagger-2">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 mb-5 border-b border-white/[0.07]">
        <div>
          <div className="cinema-kicker text-[10px] text-emerald-200/80">
            Cryptographic Ledger
          </div>
          <h2 className="cinema-title text-lg font-medium text-white mt-0.5">
            Immutable audit log
          </h2>
          <p className="text-xs text-zinc-400 font-light mt-1">
            Append-only access lifecycle events sealed with SHA-256 hash chaining.
          </p>
        </div>

        <button
          type="button"
          disabled={verifying}
          onClick={handleVerify}
          className="cinema-btn-sheen inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-100 hover:bg-white text-[#07090d] px-4 py-2 text-xs font-medium shadow-[0_12px_32px_-14px_rgba(255,255,255,0.4)] disabled:opacity-50 self-start transition-colors cursor-pointer"
        >
          {verifying ? (
            <>
              <span className="w-3.5 h-3.5 rounded-full border-2 border-zinc-900/25 border-t-zinc-900 animate-spin" />
              Verifying chain...
            </>
          ) : (
            <>
              <ShieldIcon className="w-3.5 h-3.5" />
              Verify hash chain
            </>
          )}
        </button>
      </div>

      {verifyError && (
        <div className="mb-5 flex items-start gap-2.5 text-xs text-rose-200/95 bg-rose-500/[0.09] border border-rose-400/25 rounded-xl px-4 py-3">
          <AlertIcon className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{verifyError}</span>
        </div>
      )}

      {verification && (
        <div
          className={`mb-5 rounded-xl border px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
            isValid
              ? 'bg-emerald-400/[0.07] border-emerald-300/25 text-emerald-200'
              : 'bg-rose-500/[0.09] border-rose-400/30 text-rose-200'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${
                isValid
                  ? 'bg-emerald-300/[0.12] border-emerald-300/30 text-emerald-200'
                  : 'bg-rose-400/[0.12] border-rose-400/30 text-rose-200'
              }`}
            >
              {isValid ? <CheckIcon className="w-3.5 h-3.5" /> : <AlertIcon className="w-3.5 h-3.5" />}
            </div>
            <div>
              <div className="text-xs font-medium text-white">
                {isValid
                  ? 'Hash chain integrity verified'
                  : `Chain integrity mismatch detected${brokenAt ? ` at sequence #${brokenAt}` : ''}`}
              </div>
              <div className="font-mono text-[11px] opacity-80 mt-0.5">
                {totalEntries !== undefined ? `${totalEntries} entries checked` : 'Audit ledger verified'}
                {verifiedAt ? ` · ${formatTime(verifiedAt)}` : ''}
              </div>
            </div>
          </div>

          {headHash && (
            <button
              type="button"
              onClick={() => copyHash(headHash)}
              className="inline-flex items-center gap-1.5 font-mono text-[11px] bg-black/40 border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-zinc-200 hover:bg-black/60 transition-colors self-start sm:self-auto cursor-pointer"
            >
              <LinkIcon className="w-3 h-3 text-emerald-300" />
              <span>Head {shortHash(headHash)}</span>
              {copiedHash === String(headHash) ? (
                <CheckIcon className="w-3 h-3 text-emerald-300" />
              ) : (
                <CopyIcon className="w-3 h-3 text-zinc-400" />
              )}
            </button>
          )}
        </div>
      )}

      {loading ? (
        <div className="py-14 flex flex-col items-center justify-center gap-3 text-zinc-400 text-xs">
          <span className="w-5 h-5 rounded-full border-2 border-white/10 border-t-emerald-300 animate-spin" />
          Loading audit ledger...
        </div>
      ) : events.length === 0 ? (
        <div className="text-xs text-zinc-500 font-light py-14 text-center border border-dashed border-white/[0.08] rounded-xl bg-black/25">
          No audit events recorded yet.
        </div>
      ) : (
        <div className="overflow-x-auto -mx-6 sm:-mx-7 px-6 sm:px-7">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-white/[0.07] cinema-kicker text-[10px] text-zinc-500">
                <th className="py-3 pr-4 font-normal">Seq</th>
                <th className="py-3 pr-4 font-normal">Timestamp</th>
                <th className="py-3 pr-4 font-normal">Event</th>
                <th className="py-3 pr-4 font-normal">Actor</th>
                <th className="py-3 pr-4 font-normal">Details</th>
                <th className="py-3 text-right font-normal">Hash Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {events.map((item, idx) => {
                const seq = item.seq ?? item.id ?? idx + 1;
                const createdAt = item.created_at ?? item.createdAt ?? item.timestamp;
                const eventType = item.event_type ?? item.eventType ?? item.action ?? 'EVENT';
                const actor = item.actor_email ?? item.actorEmail ?? item.actor ?? 'system';
                const details = item.details ?? item.metadata ?? item.payload;
                const prevHash = item.prev_hash ?? item.prevHash;
                const eventHash = item.event_hash ?? item.eventHash ?? item.hash;

                return (
                  <tr
                    key={`${seq}-${eventHash || idx}`}
                    className="align-top hover:bg-white/[0.02] transition-colors duration-150"
                  >
                    <td className="py-4 pr-4 font-mono text-xs text-zinc-500 whitespace-nowrap">
                      #{String(seq).padStart(2, '0')}
                    </td>

                    <td className="py-4 pr-4 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                      {formatTime(createdAt)}
                    </td>

                    <td className="py-4 pr-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-full border font-mono text-[11px] ${getEventBadgeClass(
                          eventType
                        )}`}
                      >
                        {String(eventType).toUpperCase()}
                      </span>
                    </td>

                    <td className="py-4 pr-4 text-xs text-zinc-200 whitespace-nowrap">
                      {actor}
                    </td>

                    <td className="py-4 pr-4 font-mono text-[11px] text-zinc-400 max-w-xs break-all leading-relaxed">
                      {formatDetails(details)}
                    </td>

                    <td className="py-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                        <span
                          title={prevHash || 'GENESIS'}
                          className="text-zinc-500 bg-black/40 border border-white/[0.06] rounded-md px-2 py-1"
                        >
                          {shortHash(prevHash)}
                        </span>
                        <ArrowRightIcon className="w-3 h-3 text-zinc-600 shrink-0" />
                        <button
                          type="button"
                          title={eventHash || '-'}
                          onClick={() => copyHash(eventHash)}
                          className="inline-flex items-center gap-1.5 text-zinc-200 bg-white/[0.04] border border-white/[0.09] hover:border-emerald-300/35 rounded-md px-2 py-1 transition-colors cursor-pointer"
                        >
                          <span>{shortHash(eventHash)}</span>
                          {copiedHash === String(eventHash) ? (
                            <CheckIcon className="w-3 h-3 text-emerald-300" />
                          ) : (
                            <CopyIcon className="w-3 h-3 text-zinc-500" />
                          )}
                        </button>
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
  );
}