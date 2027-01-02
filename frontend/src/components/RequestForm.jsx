import { useState } from 'react';
import { api } from '../api/client';
import { AlertIcon, ArrowRightIcon, CheckIcon, ClockIcon, KeyIcon } from './Icons';

const TTL_PRESETS = [1, 5, 15, 30, 60];

export default function RequestForm({ onCreated }) {
  const [ticketId, setTicketId] = useState('');
  const [accessLevel, setAccessLevel] = useState('READ_ONLY');
  const [ttlMinutes, setTtlMinutes] = useState('15');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    const parsedTtl = Number(ttlMinutes);
    if (!Number.isInteger(parsedTtl) || parsedTtl < 1 || parsedTtl > 60) {
      setError('Duration must be a whole number between 1 and 60 minutes.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.createRequest({
        ticketId: ticketId.trim().toUpperCase(),
        accessLevel,
        ttlMinutes: parsedTtl,
        reason: reason.trim(),
      });
      setTicketId('');
      setTtlMinutes('15');
      setReason('');
      setNotice('Request queued for admin review.');
      if (onCreated) {
        onCreated(created);
      }
    } catch (err) {
      setError(err.message || 'Failed to submit request.');
    } finally {
      setSubmitting(false);
    }
  }

  const reasonPct = Math.min(100, Math.round((reason.length / 300) * 100));

  return (
    <section className="cinema-surface rounded-2xl p-6 sm:p-7 animate-cinema-in stagger-1">
      <div className="flex items-start gap-3.5 pb-5 mb-5 border-b border-white/[0.07]">
        <div className="w-9 h-9 rounded-xl bg-sky-300/[0.08] border border-sky-300/25 text-sky-200/90 flex items-center justify-center shrink-0">
          <KeyIcon className="w-4 h-4" />
        </div>
        <div>
          <div className="cinema-kicker text-[10px] text-sky-200/80">New Lease</div>
          <h2 className="cinema-title text-lg font-medium text-white mt-0.5">
            Request database access
          </h2>
          <p className="text-xs text-zinc-400 font-light mt-1 leading-relaxed">
            Bind a temporary read-only PostgreSQL role to an active ticket.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="ticketId" className="block text-xs font-medium text-zinc-300 mb-1.5">
            Ticket ID
          </label>
          <input
            id="ticketId"
            type="text"
            required
            value={ticketId}
            onChange={(e) => setTicketId(e.target.value)}
            placeholder="INC-1042"
            className="w-full rounded-xl bg-black/45 border border-white/[0.09] px-3.5 py-2.5 text-sm font-mono uppercase text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:border-sky-300/45 focus:ring-sky-300/15 transition-all"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="accessLevel" className="block text-xs font-medium text-zinc-300 mb-1.5">
              Access scope
            </label>
            <select
              id="accessLevel"
              value={accessLevel}
              onChange={(e) => setAccessLevel(e.target.value)}
              className="w-full rounded-xl bg-black/45 border border-white/[0.09] px-3.5 py-2.5 text-sm font-mono text-zinc-100 focus:outline-none focus:ring-2 focus:border-sky-300/45 focus:ring-sky-300/15 transition-all"
            >
              <option value="READ_ONLY" className="bg-[#0b0e15] text-zinc-100">
                READ_ONLY
              </option>
            </select>
          </div>

          <div>
            <label
              htmlFor="ttlMinutes"
              className="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-1.5"
            >
              <ClockIcon className="w-3.5 h-3.5 text-zinc-500" />
              Lease TTL (min)
            </label>
            <input
              id="ttlMinutes"
              type="number"
              required
              min="1"
              max="60"
              value={ttlMinutes}
              onChange={(e) => setTtlMinutes(e.target.value)}
              className="w-full rounded-xl bg-black/45 border border-white/[0.09] px-3.5 py-2.5 text-sm font-mono text-zinc-100 focus:outline-none focus:ring-2 focus:border-sky-300/45 focus:ring-sky-300/15 transition-all"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="cinema-kicker text-[10px] text-zinc-500 mr-1.5">Duration</span>
          {TTL_PRESETS.map((preset) => {
            const selected = Number(ttlMinutes) === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => setTtlMinutes(String(preset))}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono border transition-all duration-200 cursor-pointer ${
                  selected
                    ? 'bg-sky-300/[0.12] text-sky-200 border-sky-300/35'
                    : 'bg-white/[0.02] text-zinc-400 border-white/[0.07] hover:border-white/[0.15] hover:text-zinc-200'
                }`}
              >
                {preset}m
              </button>
            );
          })}
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="reason" className="text-xs font-medium text-zinc-300">
              Justification
            </label>
            <span className="font-mono text-[11px] text-zinc-500">{reason.length}/300</span>
          </div>
          <textarea
            id="reason"
            required
            rows={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Describe the incident or query scope requiring temporary access"
            className="w-full rounded-xl bg-black/45 border border-white/[0.09] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:border-sky-300/45 focus:ring-sky-300/15 resize-none transition-all"
          />
          <div className="h-[2px] w-full rounded-full bg-white/[0.06] overflow-hidden mt-2">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                reasonPct > 90 ? 'bg-amber-300/80' : 'bg-sky-300/70'
              }`}
              style={{ width: `${reasonPct}%` }}
            />
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 text-xs text-rose-200/95 bg-rose-500/[0.09] border border-rose-400/25 rounded-xl px-3.5 py-2.5">
            <AlertIcon className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{error}</span>
          </div>
        )}

        {notice && (
          <div className="flex items-start gap-2.5 text-xs text-emerald-200/95 bg-emerald-500/[0.09] border border-emerald-400/25 rounded-xl px-3.5 py-2.5">
            <CheckIcon className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{notice}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="cinema-btn-sheen w-full inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-100 hover:bg-white text-[#07090d] px-4 py-2.5 text-sm font-medium shadow-[0_12px_32px_-14px_rgba(255,255,255,0.45)] transition-all duration-200 disabled:opacity-50 cursor-pointer"
        >
          {submitting ? (
            <>
              <span className="w-4 h-4 rounded-full border-2 border-zinc-900/25 border-t-zinc-900 animate-spin" />
              Submitting request...
            </>
          ) : (
            <>
              Submit access request
              <ArrowRightIcon className="w-4 h-4" />
            </>
          )}
        </button>
      </form>
    </section>
  );
}