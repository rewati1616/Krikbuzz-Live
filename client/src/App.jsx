import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HelpCircle, MessageSquare, Radio, Target } from 'lucide-react';
import { api, getStoredAuth, setStoredAuth } from './lib/api.js';
import { createMatchSocket } from './lib/ws.js';
import { loadOfflineSnapshot, saveOfflineSnapshot } from './lib/offlineCache.js';
import { notifyWicket, requestWicketAlerts } from './lib/notifications.js';
import { Header } from './components/Header.jsx';
import { Scoreboard } from './components/Scoreboard.jsx';
import { BallFeed } from './components/BallFeed.jsx';
import { PredictionsPanel } from './components/PredictionsPanel.jsx';
import { FanChatPanel } from './components/FanChatPanel.jsx';
import { AskMatchPanel } from './components/AskMatchPanel.jsx';
import { ScorecardModal } from './components/ScorecardModal.jsx';
import { AuthModal } from './components/AuthModal.jsx';

const MATCH_ID = 'demo';

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('krikbuzz_theme_v2') || 'light');
  const [auth, setAuth] = useState(() => getStoredAuth());
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);

  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState('');
  const [offlineNote, setOfflineNote] = useState('');
  const [connectionStatus, setConnectionStatus] = useState('connecting');

  const [mobileTab, setMobileTab] = useState('feed');
  const [desktopTab, setDesktopTab] = useState('predict');
  const [showScorecard, setShowScorecard] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [simulating, setSimulating] = useState(false);

  const lastSeqRef = useRef(0);
  const alertsRef = useRef(alertsEnabled);
  alertsRef.current = alertsEnabled;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('krikbuzz_theme_v2', theme);
  }, [theme]);

  useEffect(() => {
    if (match) {
      document.title = `${match.battingTeamCode} ${match.runs}/${match.wickets} (${match.overs}) · Krikbuzz Live`;
    }
  }, [match]);

  const loadMyPredictions = useCallback(async (token) => {
    if (!token) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await api.getMyPredictions(MATCH_ID, token);
      setMyPredictions(res.predictions || []);
    } catch {
      // Ignore if token expired
    }
  }, []);

  const refreshLeaderboard = useCallback(async () => {
    try {
      const res = await api.getLeaderboard(MATCH_ID);
      setLeaderboard(res.leaderboard || []);
    } catch {
      // Ignore transient error
    }
  }, []);

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setFeedError('');
    try {
      const [matchesRes, ballsRes, chatRes, lbRes] = await Promise.all([
        api.getMatches(),
        api.getBalls(MATCH_ID, 0),
        api.getChat(MATCH_ID),
        api.getLeaderboard(MATCH_ID),
      ]);

      const demoMatch = (matchesRes.matches || []).find((m) => m.id === MATCH_ID) || matchesRes.matches?.[0];
      const loadedBalls = ballsRes.balls || [];
      setMatch(demoMatch || null);
      setBalls(loadedBalls);
      setChatMessages(chatRes.messages || []);
      setLeaderboard(lbRes.leaderboard || []);
      setOfflineNote('');

      const maxBallSeq = loadedBalls.reduce((max, b) => Math.max(max, b.seq || 0), 0);
      lastSeqRef.current = Math.max(lastSeqRef.current, demoMatch?.lastSeq || 0, maxBallSeq);
      if (demoMatch) {
        saveOfflineSnapshot(demoMatch, loadedBalls);
      }
    } catch (err) {
      const cached = loadOfflineSnapshot();
      if (cached?.match) {
        setMatch(cached.match);
        setBalls(cached.balls || []);
        const savedTime = cached.savedAt
          ? new Date(cached.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : 'earlier';
        setOfflineNote(`Offline mode · showing last saved scorecard from ${savedTime}`);
      } else {
        setFeedError(err.message || 'Could not reach the match server.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  useEffect(() => {
    if (auth?.token) {
      loadMyPredictions(auth.token);
    } else {
      setMyPredictions([]);
    }
  }, [auth?.token, loadMyPredictions]);

  useEffect(() => {
    const socket = createMatchSocket({
      matchId: MATCH_ID,
      getLastSeq: () => lastSeqRef.current,
      onStatus: (status) => {
        setConnectionStatus(status);
        if (status === 'live') {
          setOfflineNote('');
        }
      },
      onMessage: (msg) => {
        if (msg.type === 'ball') {
          if (msg.seq) {
            lastSeqRef.current = Math.max(lastSeqRef.current, msg.seq);
          }

          setBalls((prev) => {
            // Reset feed cleanly when a fresh match cycle begins
            const prevCycle = prev[0]?.cycle;
            const base = prevCycle && msg.cycle && msg.cycle !== prevCycle ? [] : prev;
            if (base.some((b) => b.seq === msg.seq)) return base;
            const next = [...base, msg].sort((a, b) => a.seq - b.seq);
            if (msg.match) {
              saveOfflineSnapshot(msg.match, next);
            }
            return next;
          });

          if (msg.match) {
            setMatch(msg.match);
          }

          if (msg.isWicket && alertsRef.current) {
            notifyWicket(msg, msg.match?.title);
          }
        } else if (msg.type === 'commentary') {
          setBalls((prev) =>
            prev.map((b) =>
              b.seq === msg.seq
                ? { ...b, commentary: msg.commentary, commentarySource: msg.commentarySource || 'ai' }
                : b
            )
          );
        } else if (msg.type === 'chat' && msg.message) {
          setChatMessages((prev) => {
            if (prev.some((m) => String(m._id) === String(msg.message._id))) return prev;
            return [...prev, msg.message].slice(-60);
          });
        } else if (msg.type === 'predictions_settled') {
          refreshLeaderboard();
          if (auth?.token) {
            loadMyPredictions(auth.token);
          }
        } else if (msg.type === 'innings_summary' && msg.match) {
          setMatch(msg.match);
        }
      },
    });

    return () => socket.close();
  }, [auth?.token, loadMyPredictions, refreshLeaderboard]);

  const handleToggleAlerts = async () => {
    if (alertsEnabled) {
      setAlertsEnabled(false);
      return;
    }
    const perm = await requestWicketAlerts();
    if (perm === 'granted') {
      setAlertsEnabled(true);
    } else {
      setAlertsEnabled(false);
    }
  };

  const handleSimulateBall = async () => {
    if (!auth?.token) return;
    setSimulating(true);
    try {
      await api.simulateBall(MATCH_ID, auth.token);
    } catch {
      // Handled silently or via feed error
    } finally {
      setSimulating(false);
    }
  };

  return (
    <div className="app-shell">
      <Header
        connectionStatus={connectionStatus}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        alertsEnabled={alertsEnabled}
        onToggleAlerts={handleToggleAlerts}
        onOpenScorecard={() => setShowScorecard(true)}
        user={auth?.user || null}
        onOpenAuth={() => setShowAuth(true)}
        onLogout={() => {
          setStoredAuth(null);
          setAuth(null);
        }}
      />

      <main className="main-container">
        <div className="left-column">
          {offlineNote && (
            <div className="offline-banner" role="status">
              <span>{offlineNote}</span>
              <button type="button" className="btn btn-sm" onClick={loadInitialData}>
                Reconnect
              </button>
            </div>
          )}

          <Scoreboard
            match={match}
            user={auth?.user || null}
            onSimulateBall={handleSimulateBall}
            simulating={simulating}
          />

          <div className={`feed-slot ${mobileTab === 'feed' ? 'mobile-active' : ''}`}>
            <BallFeed
              balls={balls}
              loading={loading}
              error={feedError}
              onRetry={loadInitialData}
            />
          </div>
        </div>

        <div className="right-column">
          <div className="desktop-tabs" role="tablist" aria-label="Match interactive panels">
            <button
              type="button"
              role="tab"
              aria-selected={desktopTab === 'predict'}
              className={`desktop-tab-btn ${desktopTab === 'predict' ? 'active' : ''}`}
              onClick={() => setDesktopTab('predict')}
            >
              <Target size={15} aria-hidden="true" />
              <span>Predict</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={desktopTab === 'chat'}
              className={`desktop-tab-btn ${desktopTab === 'chat' ? 'active' : ''}`}
              onClick={() => setDesktopTab('chat')}
            >
              <MessageSquare size={15} aria-hidden="true" />
              <span>Fan Chat</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={desktopTab === 'ask'}
              className={`desktop-tab-btn ${desktopTab === 'ask' ? 'active' : ''}`}
              onClick={() => setDesktopTab('ask')}
            >
              <HelpCircle size={15} aria-hidden="true" />
              <span>Ask Match</span>
            </button>
          </div>

          <div
            className={`panel-slot ${mobileTab === 'predict' ? 'mobile-active' : ''} ${desktopTab === 'predict' ? 'desktop-active' : ''}`}
          >
            <PredictionsPanel
              matchId={MATCH_ID}
              match={match}
              user={auth?.user || null}
              token={auth?.token || null}
              myPredictions={myPredictions}
              leaderboard={leaderboard}
              onPredictionSaved={(pred) =>
                setMyPredictions((prev) => [...prev, pred])
              }
              onRefreshLeaderboard={refreshLeaderboard}
              onOpenAuth={() => setShowAuth(true)}
            />
          </div>

          <div
            className={`panel-slot ${mobileTab === 'chat' ? 'mobile-active' : ''} ${desktopTab === 'chat' ? 'desktop-active' : ''}`}
          >
            <FanChatPanel
              matchId={MATCH_ID}
              user={auth?.user || null}
              token={auth?.token || null}
              messages={chatMessages}
              onMessagePosted={(newMsg) =>
                setChatMessages((prev) =>
                  prev.some((m) => String(m._id) === String(newMsg._id))
                    ? prev
                    : [...prev, newMsg].slice(-60)
                )
              }
              onOpenAuth={() => setShowAuth(true)}
            />
          </div>

          <div
            className={`panel-slot ${mobileTab === 'ask' ? 'mobile-active' : ''} ${desktopTab === 'ask' ? 'desktop-active' : ''}`}
          >
            <AskMatchPanel matchId={MATCH_ID} />
          </div>
        </div>
      </main>

      <nav className="mobile-tabs" aria-label="Primary sections">
        <button
          type="button"
          className={`mobile-tab-btn ${mobileTab === 'feed' ? 'active' : ''}`}
          onClick={() => setMobileTab('feed')}
        >
          <Radio size={18} aria-hidden="true" />
          <span>Feed</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${mobileTab === 'predict' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('predict');
            setDesktopTab('predict');
          }}
        >
          <Target size={18} aria-hidden="true" />
          <span>Predict</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${mobileTab === 'chat' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('chat');
            setDesktopTab('chat');
          }}
        >
          <MessageSquare size={18} aria-hidden="true" />
          <span>Chat</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${mobileTab === 'ask' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('ask');
            setDesktopTab('ask');
          }}
        >
          <HelpCircle size={18} aria-hidden="true" />
          <span>Ask</span>
        </button>
      </nav>

      {showScorecard && (
        <ScorecardModal match={match} onClose={() => setShowScorecard(false)} />
      )}

      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={(authData) => {
            setStoredAuth(authData);
            setAuth(authData);
            setShowAuth(false);
          }}
        />
      )}
    </div>
  );
}
