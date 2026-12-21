import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Lock, Target, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api.js';

const BUCKET_OPTIONS = [
  { value: '0-5', label: '0–5', desc: 'Quiet over' },
  { value: '6-10', label: '6–10', desc: 'Steady over' },
  { value: '11+', label: '11+', desc: 'Big over!' },
];

export function PredictionsPanel({ matchId, snapshot, user, onOpenAuth }) {
  const [selectedInnings, setSelectedInnings] = useState(1);
  const [selectedOver, setSelectedOver] = useState(2);
  const [bucket, setBucket] = useState('6-10');
  const [myPreds, setMyPreds] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const loadMine = async () => {
    if (!user) {
      setMyPreds([]);
      return;
    }
    try {
      const res = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions/me`);
      setMyPreds(res.predictions || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadMine();
  }, [matchId, user, snapshot?.cycle, snapshot?.lastBall?.over, snapshot?.lastBall?.isOverEnd]);

  // Auto-select the next unlocked over whenever match advances
  useEffect(() => {
    if (!snapshot) return;
    const { currentInnings, totalOvers, predictable } = snapshot;
    if (predictable?.nextOver) {
      setSelectedInnings(currentInnings);
      setSelectedOver(predictable.nextOver);
    } else if (currentInnings === 1) {
      setSelectedInnings(2);
      setSelectedOver(1);
    } else {
      setSelectedInnings(currentInnings);
      setSelectedOver(Math.min(totalOvers, 1));
    }
  }, [snapshot?.cycle, snapshot?.currentInnings, snapshot?.predictable?.nextOver]);

  if (!snapshot) return null;

  const { totalOvers, currentInnings, status, scorecard } = snapshot;
  const activeInnOvers = (selectedInnings === 2 ? scorecard.innings2 : scorecard.innings1).oversBreakdown || [];

  const isOverLocked = (inn, ov) => {
    if (status === 'completed') return true;
    if (inn < currentInnings) return true;
    const breakdown = (inn === 2 ? scorecard.innings2 : scorecard.innings1).oversBreakdown || [];
    return breakdown.some((o) => o.over === ov);
  };

  const existingForSelected = myPreds.find(
    (p) => p.cycle === snapshot.cycle && p.innings === selectedInnings && p.over === selectedOver
  );

  const locked = isOverLocked(selectedInnings, selectedOver);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
        method: 'POST',
        body: { innings: selectedInnings, over: selectedOver, bucket },
      });
      setFeedback({ type: 'success', text: `Locked in "${bucket}" for Inn ${selectedInnings}, Over ${selectedOver}!` });
      await loadMine();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2 text-[11px] text-amber-200/90">
        <strong className="font-semibold">Scoring:</strong> Exact bucket = <span className="font-mono font-bold">10 pts</span> · Adjacent bucket = <span className="font-mono font-bold">3 pts</span> · Locked the instant an over begins.
      </div>

      <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-borderSubtle bg-elevated/50 p-3.5">
        {/* Innings + Over selectors */}
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <label htmlFor="pred-innings" className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Innings
            </label>
            <select
              id="pred-innings"
              value={selectedInnings}
              onChange={(e) => setSelectedInnings(Number(e.target.value))}
              className="w-full rounded-lg border border-borderSubtle bg-surface px-2.5 py-1.5 text-xs font-medium text-white focus:border-amber-400 focus:outline-none"
            >
              <option value={1}>Innings 1 ({snapshot.teams.teamA.shortName})</option>
              <option value={2}>Innings 2 ({snapshot.teams.teamB.shortName})</option>
            </select>
          </div>
          <div className="flex-1">
            <label htmlFor="pred-over" className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Over
            </label>
            <select
              id="pred-over"
              value={selectedOver}
              onChange={(e) => setSelectedOver(Number(e.target.value))}
              className="w-full rounded-lg border border-borderSubtle bg-surface px-2.5 py-1.5 text-xs font-medium text-white focus:border-amber-400 focus:outline-none"
            >
              {Array.from({ length: totalOvers }).map((_, i) => {
                const ov = i + 1;
                const ovLocked = isOverLocked(selectedInnings, ov);
                return (
                  <option key={ov} value={ov}>
                    Over {ov} {ovLocked ? '(Locked)' : '(Open)'}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {/* Buckets */}
        <div>
          <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Predicted runs in Over {selectedOver}
          </span>
          <div className="grid grid-cols-3 gap-2">
            {BUCKET_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setBucket(opt.value)}
                aria-pressed={bucket === opt.value}
                className={`rounded-xl border px-2 py-2.5 text-center transition focus:outline-none focus:ring-2 focus:ring-amber-400 ${
                  bucket === opt.value
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-borderSubtle bg-surface text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="font-mono text-sm font-bold">{opt.label}</div>
                <div className="text-[10px] text-slate-400">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {feedback && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${
              feedback.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
            }`}
            role="status"
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {!user ? (
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-300"
          >
            Sign in to lock prediction
          </button>
        ) : existingForSelected ? (
          <div className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>You predicted &ldquo;{existingForSelected.bucket}&rdquo; for this over</span>
          </div>
        ) : locked ? (
          <div className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-400">
            <Lock className="h-3.5 w-3.5" />
            <span>Over {selectedOver} is locked</span>
          </div>
        ) : (
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-amber-300"
          >
            <Target className="h-3.5 w-3.5" />
            {submitting ? 'Locking in…' : `Predict ${bucket} runs`}
          </button>
        )}
      </form>

      {/* Over status hint */}
      {activeInnOvers.length > 0 && (
        <div className="text-[11px] text-slate-400">
          Started overs in Inn {selectedInnings}:{' '}
          <span className="font-mono text-slate-300">{activeInnOvers.map((o) => `Ov ${o.over}`).join(', ')}</span>
        </div>
      )}

      {/* User's recent predictions */}
      <div>
        <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Your Predictions</h4>
        {!user ? (
          <p className="rounded-xl border border-dashed border-borderSubtle p-4 text-center text-xs text-slate-500">
            Sign in to track your predictions and climb the live leaderboard.
          </p>
        ) : myPreds.length === 0 ? (
          <p className="rounded-xl border border-dashed border-borderSubtle p-4 text-center text-xs text-slate-500">
            No predictions yet. Pick the next over above!
          </p>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {myPreds.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-lg border border-borderSubtle bg-surface px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-mono text-[10px] text-slate-500">C{p.cycle} · </span>
                  <span className="font-semibold text-slate-200">
                    Inn {p.innings}, Ov {p.over}
                  </span>
                  <span className="ml-2 rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                    {p.bucket}
                  </span>
                </div>
                {p.status === 'scored' ? (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                      p.pointsAwarded === 10
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : p.pointsAwarded === 3
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    +{p.pointsAwarded} pts ({p.actualRuns}r)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                    <Clock className="h-3 w-3" /> Pending
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
