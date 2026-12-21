import React from 'react';
import { Bell, BellOff, Download, LogOut, Radio, ShieldCheck, User, Wifi, WifiOff, RefreshCw } from 'lucide-react';

export function Header({
  user,
  wsStatus,
  lastSeq,
  latencyMs,
  replayedCount,
  isOffline,
  pushEnabled,
  pushSupported,
  pushBusy,
  onTogglePush,
  canInstall,
  onInstall,
  onOpenAuth,
  onLogout,
}) {
  const statusChip = () => {
    if (isOffline || wsStatus === 'offline') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300">
          <WifiOff className="h-3 w-3" />
          <span className="hidden sm:inline">Offline · Cached</span>
          <span className="sm:hidden">Offline</span>
        </span>
      );
    }
    if (wsStatus === 'replaying') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300">
          <RefreshCw className="h-3 w-3 animate-spin" />
          <span>Replaying…</span>
        </span>
      );
    }
    if (wsStatus === 'live') {
      return (
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] font-medium text-emerald-300 tabular-nums"
          title="Live WebSocket stream connected"
        >
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse-live" />
          <span>LIVE</span>
          <span className="hidden sm:inline text-emerald-400/80">#{lastSeq}</span>
          {latencyMs !== null && (
            <span className="hidden md:inline text-emerald-400/70">· {latencyMs}ms</span>
          )}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/60 px-2.5 py-1 text-[11px] font-medium text-slate-300">
        <Wifi className="h-3 w-3 animate-pulse" />
        <span>Connecting…</span>
      </span>
    );
  };

  return (
    <header className="sticky top-0 z-40 border-b border-borderSubtle/80 bg-obsidian/85 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:px-5">
        {/* Brand */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500/25 to-sky-500/15 border border-emerald-500/40">
            <Radio className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-extrabold tracking-tight text-white sm:text-base">
                Krikbuzz<span className="text-emerald-400"> Live</span>
              </span>
            </div>
            <p className="hidden text-[10px] font-medium uppercase tracking-widest text-slate-400 sm:block">
              Real-Time AI Match Centre
            </p>
          </div>
        </div>

        {/* Center telemetry */}
        <div className="flex items-center gap-2">
          {statusChip()}
          {replayedCount > 0 && (
            <span className="hidden lg:inline-flex items-center rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300 animate-slide-in">
              Synced {replayedCount} missed ball{replayedCount > 1 ? 's' : ''}
            </span>
          )}
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {canInstall && (
            <button
              type="button"
              onClick={onInstall}
              className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20 focus:outline-none focus:ring-2 focus:ring-sky-400"
              aria-label="Install Krikbuzz Live app"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install</span>
            </button>
          )}

          {pushSupported && (
            <button
              type="button"
              onClick={onTogglePush}
              disabled={pushBusy}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
                pushEnabled
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-borderSubtle bg-surface text-slate-400 hover:text-slate-200 hover:border-slate-600'
              }`}
              title={pushEnabled ? 'Wicket push alerts enabled (click to disable)' : 'Enable wicket push notifications'}
              aria-label={pushEnabled ? 'Disable wicket push notifications' : 'Enable wicket push notifications'}
              aria-pressed={pushEnabled}
            >
              {pushEnabled ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </button>
          )}

          {user ? (
            <div className="flex items-center gap-1.5">
              <div className="hidden sm:flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface px-2.5 py-1 text-xs">
                {user.role === 'admin' ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                ) : (
                  <User className="h-3.5 w-3.5 text-emerald-400" />
                )}
                <span className="max-w-[96px] truncate font-medium text-slate-200">{user.name}</span>
                {user.role === 'admin' && (
                  <span className="rounded bg-amber-500/20 px-1 text-[9px] font-bold uppercase text-amber-300">
                    Admin
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-borderSubtle bg-surface text-slate-400 hover:text-rose-300 hover:border-rose-500/40 focus:outline-none focus:ring-2 focus:ring-rose-400"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-300"
            >
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
