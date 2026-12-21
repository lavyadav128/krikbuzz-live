import React, { useState } from 'react';
import { ShieldCheck, Zap } from 'lucide-react';
import { apiRequest } from '../lib/api.js';

const OUTCOMES = [
  { key: '0', label: 'Dot', style: 'bg-slate-800 border-slate-600 text-slate-200' },
  { key: '1', label: '1', style: 'bg-slate-700/70 border-slate-500 text-white' },
  { key: '2', label: '2', style: 'bg-slate-700/70 border-slate-500 text-white' },
  { key: '4', label: 'FOUR', style: 'bg-amber-500/20 border-amber-400/50 text-amber-200' },
  { key: '6', label: 'SIX', style: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200' },
  { key: 'wicket', label: 'WICKET', style: 'bg-red-500/20 border-red-400/50 text-red-200' },
  { key: 'wide', label: 'WIDE', style: 'bg-violet-500/20 border-violet-400/50 text-violet-200' },
  { key: 'noball', label: 'NO BALL', style: 'bg-violet-500/20 border-violet-400/50 text-violet-200' },
];

export function AdminPanel({ matchId, user }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  if (!user || user.role !== 'admin') return null;

  const trigger = async (outcome) => {
    setBusy(true);
    setStatus('');
    try {
      const res = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
        method: 'POST',
        body: outcome ? { outcome } : {},
      });
      setStatus(`Bowled seq #${res.ball.seq}: ${res.ball.eventLabel} (${res.ball.overLabel})`);
    } catch (err) {
      setStatus(`Error: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.06] p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
          <ShieldCheck className="h-4 w-4" />
          <span>Admin Umpire Console</span>
        </div>
        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-200">
          Admin Only
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {OUTCOMES.map((o) => (
          <button
            key={o.key}
            type="button"
            disabled={busy}
            onClick={() => trigger(o.key)}
            className={`rounded-lg border px-2 py-1.5 font-mono text-[11px] font-bold transition hover:brightness-125 disabled:opacity-50 ${o.style}`}
          >
            {o.label}
          </button>
        ))}
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => trigger(null)}
        className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
      >
        <Zap className="h-3.5 w-3.5" /> Simulate Random Ball
      </button>

      {status && <p className="mt-2 font-mono text-[10px] text-amber-200/90">{status}</p>}
    </div>
  );
}
