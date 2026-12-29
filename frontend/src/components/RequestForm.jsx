import { useState } from 'react';
import { api } from '../api/client';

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
      setNotice('Request submitted for approval.');
      if (onCreated) {
        onCreated(created);
      }
    } catch (err) {
      setError(err.message || 'Failed to submit request.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-6">
      <div className="mb-5">
        <h2 className="text-base font-semibold text-slate-900">Request database access</h2>
        <p className="text-sm text-slate-500 mt-1">
          Submit a ticket reference and duration. Credentials stay locked until approved.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="ticketId" className="block text-sm font-medium text-slate-700 mb-1">
            Ticket ID
          </label>
          <input
            id="ticketId"
            type="text"
            required
            value={ticketId}
            onChange={(e) => setTicketId(e.target.value)}
            placeholder="INC-1042"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="accessLevel" className="block text-sm font-medium text-slate-700 mb-1">
              Access level
            </label>
            <select
              id="accessLevel"
              value={accessLevel}
              onChange={(e) => setAccessLevel(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
            >
              <option value="READ_ONLY">READ_ONLY</option>
            </select>
          </div>

          <div>
            <label htmlFor="ttlMinutes" className="block text-sm font-medium text-slate-700 mb-1">
              Duration (minutes)
            </label>
            <input
              id="ttlMinutes"
              type="number"
              required
              min="1"
              max="60"
              value={ttlMinutes}
              onChange={(e) => setTtlMinutes(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="reason" className="block text-sm font-medium text-slate-700">
              Reason
            </label>
            <span className="text-xs text-slate-400">{reason.length}/300</span>
          </div>
          <textarea
            id="reason"
            required
            rows={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Brief explanation of the incident or check needed"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 resize-none"
          />
        </div>

        {error && (
          <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {error}
          </p>
        )}

        {notice && (
          <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">
            {notice}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
        >
          {submitting ? 'Submitting...' : 'Submit request'}
        </button>
      </form>
    </section>
  );
}