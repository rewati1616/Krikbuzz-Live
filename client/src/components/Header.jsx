import React from 'react';
import { Bell, BellOff, ClipboardList, LogIn, LogOut, Moon, Sun } from 'lucide-react';

export function Header({
  connectionStatus,
  theme,
  onToggleTheme,
  alertsEnabled,
  onToggleAlerts,
  onOpenScorecard,
  user,
  onOpenAuth,
  onLogout,
}) {
  const statusLabel =
    connectionStatus === 'live'
      ? 'Live'
      : connectionStatus === 'reconnecting'
        ? 'Catching up…'
        : connectionStatus === 'connecting'
          ? 'Connecting…'
          : 'Offline';

  return (
    <header className="top-header">
      <div className="header-inner">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <img src="/icon.svg" alt="" width="22" height="22" />
          </div>
          <div>
            <h1 className="brand-title">Krikbuzz Live</h1>
            <p className="brand-sub">Live cricket, ball by ball</p>
          </div>
        </div>

        <div className="header-actions">
          <span
            className={`status-pill ${connectionStatus}`}
            role="status"
            aria-live="polite"
            title="Real-time feed status"
          >
            <span className="status-dot" aria-hidden="true" />
            {statusLabel}
          </span>

          <button type="button" className="btn btn-sm" onClick={onOpenScorecard}>
            <ClipboardList size={15} aria-hidden="true" />
            <span>Scorecard</span>
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={onToggleAlerts}
            aria-pressed={alertsEnabled}
            title={alertsEnabled ? 'Wicket alerts on' : 'Turn on wicket alerts'}
          >
            {alertsEnabled ? <Bell size={15} aria-hidden="true" /> : <BellOff size={15} aria-hidden="true" />}
            <span className="sr-only">Wicket alerts</span>
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
          </button>

          {user ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span className="tag">
                {user.name}
                {user.role === 'admin' ? ' · Admin' : ''}
              </span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={onLogout} aria-label="Sign out">
                <LogOut size={15} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-sm btn-primary" onClick={onOpenAuth}>
              <LogIn size={15} aria-hidden="true" />
              <span>Sign In</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
