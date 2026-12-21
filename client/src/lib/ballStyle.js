export function getBallBadgeClasses(eventLabel, isWicket, runsOffBat) {
  if (isWicket || eventLabel === 'W') {
    return 'bg-red-500/20 text-red-300 border border-red-500/50 shadow-[0_0_12px_rgba(239,68,68,0.22)]';
  }
  if (runsOffBat === 6 || eventLabel === '6') {
    return 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50 shadow-[0_0_12px_rgba(16,185,129,0.22)]';
  }
  if (runsOffBat === 4 || eventLabel === '4') {
    return 'bg-amber-500/20 text-amber-300 border border-amber-400/50';
  }
  if (String(eventLabel).startsWith('WD') || String(eventLabel).startsWith('NB')) {
    return 'bg-violet-500/20 text-violet-300 border border-violet-400/40';
  }
  if (String(eventLabel).startsWith('LB') || String(eventLabel).startsWith('B')) {
    return 'bg-sky-500/20 text-sky-300 border border-sky-400/40';
  }
  if (eventLabel === '0') {
    return 'bg-slate-800/80 text-slate-400 border border-slate-700/70';
  }
  return 'bg-slate-700/50 text-slate-200 border border-slate-600/60';
}

export function formatTimeAgo(dateStr) {
  if (!dateStr) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

export function formatClock(dateStr) {
  if (!dateStr) return '';
  try {
    return new Date(dateStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}
