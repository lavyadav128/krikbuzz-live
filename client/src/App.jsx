import React, { useEffect, useRef, useState } from 'react';
import { BarChart3, ClipboardList, MessageSquare, Radio, Sparkles, Target, Trophy, AlertTriangle, RefreshCw } from 'lucide-react';
import { useMatchStream } from './hooks/useMatchStream.js';
import { clearAuth, getStoredUser } from './lib/api.js';
import { disableWicketPush, enableWicketPush, getExistingPushSubscription, isPushSupported } from './lib/push.js';
import { Header } from './components/Header.jsx';
import { ScoreboardHero } from './components/ScoreboardHero.jsx';
import { BallFeed } from './components/BallFeed.jsx';
import { ScorecardPanel } from './components/ScorecardPanel.jsx';
import { ManhattanChart } from './components/ManhattanChart.jsx';
import { PredictionsPanel } from './components/PredictionsPanel.jsx';
import { LeaderboardPanel } from './components/LeaderboardPanel.jsx';
import { ChatPanel } from './components/ChatPanel.jsx';
import { AskMatchPanel } from './components/AskMatchPanel.jsx';
import { AdminPanel } from './components/AdminPanel.jsx';
import { AuthModal } from './components/AuthModal.jsx';

const MATCH_ID = 'demo';

export default function App() {
  const stream = useMatchStream(MATCH_ID);
  const [user, setUser] = useState(() => getStoredUser());
  const [authOpen, setAuthOpen] = useState(false);

  // Desktop tabs
  const [mainTab, setMainTab] = useState('feed'); // 'feed' | 'scorecard' | 'charts'
  const [sideTab, setSideTab] = useState('predict'); // 'predict' | 'chat' | 'ask' | 'leaderboard'

  // Mobile bottom nav
  const [mobileTab, setMobileTab] = useState('live'); // 'live' | 'scorecard' | 'predict' | 'chat' | 'ask'

  // Bonus: PWA Install prompt
  const [installPrompt, setInstallPrompt] = useState(null);

  // Bonus: Web Push wicket alerts
  const [pushSupported] = useState(() => isPushSupported());
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [toast, setToast] = useState(null);

  const askInputRef = useRef(null);

  const showToast = (msg, tone = 'info') => {
    setToast({ msg, tone });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    if (pushSupported) {
      getExistingPushSubscription()
        .then((sub) => setPushEnabled(Boolean(sub)))
        .catch(() => {});
    }

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    const onKeyDown = (e) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        setSideTab('ask');
        setMobileTab('ask');
        setTimeout(() => askInputRef.current?.focus(), 60);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pushSupported]);

  const handleInstall = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === 'accepted') setInstallPrompt(null);
  };

  const handleTogglePush = async () => {
    setPushBusy(true);
    try {
      if (pushEnabled) {
        await disableWicketPush();
        setPushEnabled(false);
        showToast('Wicket push notifications disabled.');
      } else {
        await enableWicketPush(MATCH_ID);
        setPushEnabled(true);
        showToast('Wicket push alerts enabled! You will be alerted on every wicket.', 'success');
      }
    } catch (err) {
      showToast(err.message || 'Could not update push notifications.', 'error');
    } finally {
      setPushBusy(false);
    }
  };

  const handleLogout = () => {
    clearAuth();
    setUser(null);
    showToast('Signed out.');
  };

  return (
    <div className="min-h-screen bg-obsidian text-slate-100 pb-20 lg:pb-8">
      {/* Screen-reader live region for ball updates */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {stream.ariaAnnouncement}
      </div>

      <Header
        user={user}
        wsStatus={stream.wsStatus}
        lastSeq={stream.lastSeq}
        latencyMs={stream.latencyMs}
        replayedCount={stream.replayedCount}
        isOffline={stream.isOffline}
        pushEnabled={pushEnabled}
        pushSupported={pushSupported}
        pushBusy={pushBusy}
        onTogglePush={handleTogglePush}
        canInstall={Boolean(installPrompt)}
        onInstall={handleInstall}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={handleLogout}
      />

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl border px-4 py-2 text-xs font-medium shadow-xl lg:bottom-6 animate-slide-in ${
            toast.tone === 'error'
              ? 'border-rose-500/50 bg-rose-950/95 text-rose-200'
              : toast.tone === 'success'
              ? 'border-emerald-500/50 bg-emerald-950/95 text-emerald-200'
              : 'border-borderSubtle bg-elevated/95 text-slate-100'
          }`}
        >
          {toast.msg}
        </div>
      )}

      <main className="mx-auto max-w-7xl px-3 pt-4 sm:px-5 sm:pt-5">
        {/* Loading state */}
        {stream.loading && !stream.snapshot && (
          <div className="space-y-4">
            <div className="h-56 animate-pulse rounded-2xl border border-borderSubtle bg-surface" />
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="h-96 animate-pulse rounded-2xl border border-borderSubtle bg-surface lg:col-span-7" />
              <div className="h-96 animate-pulse rounded-2xl border border-borderSubtle bg-surface lg:col-span-5" />
            </div>
          </div>
        )}

        {/* Error state */}
        {!stream.loading && stream.error && !stream.snapshot && (
          <div className="mx-auto max-w-md rounded-2xl border border-rose-500/40 bg-surface p-8 text-center">
            <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-rose-400" />
            <h1 className="text-lg font-bold text-white">Couldn&apos;t load live match</h1>
            <p className="mt-1 text-xs text-slate-400">{stream.error}</p>
            <button
              type="button"
              onClick={() => {
                stream.refreshSnapshot();
                stream.refreshAuxiliary();
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </button>
          </div>
        )}

        {/* Loaded Match Centre */}
        {stream.snapshot && (
          <div className="space-y-4 sm:space-y-5">
            <ScoreboardHero
              snapshot={stream.snapshot}
              inningsSummaries={stream.inningsSummaries}
              flashEvent={stream.flashEvent}
              cachedAt={stream.cachedAt}
            />

            {/* DESKTOP 2-Column Layout */}
            <div className="hidden lg:grid lg:grid-cols-12 lg:gap-5">
              {/* Left primary column */}
              <div className="space-y-4 lg:col-span-7">
                <div className="flex items-center gap-1.5 rounded-xl border border-borderSubtle bg-surface p-1">
                  {[
                    { id: 'feed', label: 'Ball-by-Ball', icon: Radio },
                    { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
                    { id: 'charts', label: 'Manhattan', icon: BarChart3 },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setMainTab(tab.id)}
                        className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                          mainTab === tab.id
                            ? 'bg-elevated text-emerald-300 shadow'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {mainTab === 'feed' && <BallFeed balls={stream.balls} />}
                {mainTab === 'scorecard' && <ScorecardPanel snapshot={stream.snapshot} />}
                {mainTab === 'charts' && <ManhattanChart snapshot={stream.snapshot} />}
              </div>

              {/* Right sticky engagement column */}
              <aside className="space-y-4 lg:col-span-5">
                <div className="sticky top-[72px] space-y-4">
                  <div className="rounded-2xl border border-borderSubtle bg-surface p-4 shadow-lg shadow-black/30">
                    <div className="mb-3 grid grid-cols-4 gap-1 rounded-xl bg-obsidian p-1">
                      {[
                        { id: 'predict', label: 'Predict', icon: Target },
                        { id: 'chat', label: 'Chat', icon: MessageSquare },
                        { id: 'ask', label: 'Ask AI', icon: Sparkles },
                        { id: 'leaderboard', label: 'Board', icon: Trophy },
                      ].map((tab) => {
                        const Icon = tab.icon;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setSideTab(tab.id)}
                            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
                              sideTab === tab.id
                                ? 'bg-elevated text-white shadow'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            <span>{tab.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {sideTab === 'predict' && (
                      <PredictionsPanel
                        matchId={MATCH_ID}
                        snapshot={stream.snapshot}
                        user={user}
                        onOpenAuth={() => setAuthOpen(true)}
                      />
                    )}
                    {sideTab === 'chat' && (
                      <ChatPanel
                        matchId={MATCH_ID}
                        messages={stream.chatMessages}
                        setMessages={stream.setChatMessages}
                        user={user}
                        onOpenAuth={() => setAuthOpen(true)}
                      />
                    )}
                    {sideTab === 'ask' && <AskMatchPanel matchId={MATCH_ID} inputRef={askInputRef} />}
                    {sideTab === 'leaderboard' && (
                      <LeaderboardPanel leaderboard={stream.leaderboard} currentUserId={user?.id} />
                    )}
                  </div>

                  <AdminPanel matchId={MATCH_ID} user={user} />

                  {/* Footer meta */}
                  <div className="flex items-center justify-between px-1 text-[10px] text-slate-500 font-mono">
                    <span>ws: {stream.wsStatus}{stream.instanceId ? ` · ${stream.instanceId}` : ''}</span>
                    <span>Press / for Voice AI</span>
                  </div>
                </div>
              </aside>
            </div>

            {/* MOBILE Single-Column View */}
            <div className="space-y-4 lg:hidden">
              <AdminPanel matchId={MATCH_ID} user={user} />

              {mobileTab === 'live' && <BallFeed balls={stream.balls} />}
              {mobileTab === 'scorecard' && (
                <div className="space-y-4">
                  <ScorecardPanel snapshot={stream.snapshot} />
                  <ManhattanChart snapshot={stream.snapshot} />
                </div>
              )}
              {mobileTab === 'predict' && (
                <div className="space-y-4 rounded-2xl border border-borderSubtle bg-surface p-4">
                  <PredictionsPanel
                    matchId={MATCH_ID}
                    snapshot={stream.snapshot}
                    user={user}
                    onOpenAuth={() => setAuthOpen(true)}
                  />
                  <div className="border-t border-borderSubtle pt-4">
                    <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
                      <Trophy className="h-3.5 w-3.5" /> Live Leaderboard
                    </h3>
                    <LeaderboardPanel leaderboard={stream.leaderboard} currentUserId={user?.id} />
                  </div>
                </div>
              )}
              {mobileTab === 'chat' && (
                <div className="rounded-2xl border border-borderSubtle bg-surface p-4">
                  <ChatPanel
                    matchId={MATCH_ID}
                    messages={stream.chatMessages}
                    setMessages={stream.setChatMessages}
                    user={user}
                    onOpenAuth={() => setAuthOpen(true)}
                  />
                </div>
              )}
              {mobileTab === 'ask' && (
                <div className="rounded-2xl border border-borderSubtle bg-surface p-4">
                  <AskMatchPanel matchId={MATCH_ID} inputRef={askInputRef} />
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Primary mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-borderSubtle bg-obsidian/95 backdrop-blur-xl safe-pb lg:hidden"
      >
        <div className="grid grid-cols-5 px-1 pt-1.5">
          {[
            { id: 'live', label: 'Live', icon: Radio },
            { id: 'scorecard', label: 'Card', icon: ClipboardList },
            { id: 'predict', label: 'Predict', icon: Target },
            { id: 'chat', label: 'Chat', icon: MessageSquare },
            { id: 'ask', label: 'Ask AI', icon: Sparkles },
          ].map((item) => {
            const Icon = item.icon;
            const active = mobileTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMobileTab(item.id)}
                className={`flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
                  active ? 'text-emerald-400' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(u) => {
          setUser(u);
          showToast(`Welcome, ${u.name}!`, 'success');
        }}
      />
    </div>
  );
}
