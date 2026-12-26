import React, { useState } from 'react';
import { Check, Copy, Play, Radio } from 'lucide-react';

export function getChipClass(ball) {
  if (ball.isWicket) return 'ball-chip wicket';
  if (ball.extraType && ball.extraType !== 'none') return 'ball-chip extra';
  if (ball.runsBatter === 6 || ball.runsTotal === 6) return 'ball-chip six';
  if (ball.runsBatter === 4 || ball.runsTotal === 4) return 'ball-chip four';
  return 'ball-chip';
}

export function Scoreboard({ match, user, onSimulateBall, simulating }) {
  const [copied, setCopied] = useState(false);

  if (!match) {
    return (
      <section className="card" aria-label="Live scoreboard loading">
        <div className="skeleton" style={{ height: 140 }} />
      </section>
    );
  }

  const activeCard = match.scorecards?.[match.currentInnings] || match.scorecards?.[1];
  const overBars = activeCard?.overSummaries || [];

  const copyScore = async () => {
    const line = `${match.title}: ${match.battingTeamCode} ${match.runs}/${match.wickets} (${match.overs} ov, RR ${match.runRate})`;
    try {
      await navigator.clipboard.writeText(line);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <section className="card" aria-label="Live scoreboard">
      <div className="score-top">
        <div className="match-meta">
          <strong>{match.title}</strong>
          <span className="tag tag-accent">Innings {match.currentInnings}</span>
          <span className="tag">{match.format}</span>
          <span className="tag">
            Toss: {match.tossWinner} ({match.tossDecision})
          </span>
        </div>

        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
          {user?.role === 'admin' && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={onSimulateBall}
              disabled={simulating}
              title="Admin: bowl the next ball immediately"
            >
              <Play size={13} aria-hidden="true" />
              <span>{simulating ? 'Bowling…' : 'Next Ball'}</span>
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={copyScore}>
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      <div className="score-hero">
        <div>
          <div className="score-big tabular" aria-live="polite">
            {match.battingTeamCode} {match.runs}/{match.wickets}
            <span className="score-overs">({match.overs} ov)</span>
          </div>
          <div className="score-subline">
            {match.resultText ? (
              <strong>{match.resultText}</strong>
            ) : match.target ? (
              <span>
                Target <strong>{match.target}</strong> · Need{' '}
                <strong className="tabular">{match.runsNeeded}</strong> off{' '}
                <strong className="tabular">{match.ballsRemaining}</strong> balls
              </span>
            ) : (
              <span>{match.venue}</span>
            )}
          </div>
        </div>

        <div className="rates-row">
          <div className="stat-tile">
            <div className="stat-label">Run Rate</div>
            <div className="stat-value tabular">{match.runRate.toFixed(2)}</div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">{match.target ? 'Req. Rate' : 'Projected'}</div>
            <div className="stat-value tabular">
              {match.target ? (match.requiredRate ?? 0).toFixed(2) : match.projectedScore}
            </div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">4s / 6s</div>
            <div className="stat-value tabular">
              {match.fours} / {match.sixes}
            </div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Extras</div>
            <div className="stat-value tabular">{match.extras?.total ?? 0}</div>
          </div>
        </div>
      </div>

      <div className="this-over-row">
        <span className="stat-label" style={{ marginRight: '0.2rem' }}>
          This over
        </span>
        {match.thisOver && match.thisOver.length > 0 ? (
          match.thisOver.map((d) => (
            <span key={d.seq} className={`${getChipClass(d)} tabular`}>
              {d.label}
            </span>
          ))
        ) : (
          <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>Fresh over starting</span>
        )}
        <span style={{ marginLeft: 'auto', fontSize: '0.74rem', color: 'var(--muted)' }} className="tabular">
          Ball {match.lastSeq}
        </span>
      </div>

      {(match.activeBatter || match.activeBowler) && (
        <div className="players-grid">
          <div className="player-box">
            <div>
              <div className="stat-label">Batting</div>
              <div className="player-name">{match.activeBatter?.name || '—'}</div>
              <div className="player-detail tabular">
                {match.activeBatter
                  ? `4s: ${match.activeBatter.fours} · 6s: ${match.activeBatter.sixes} · SR ${match.activeBatter.strikeRate}`
                  : 'Waiting for delivery'}
              </div>
            </div>
            <div className="tabular" style={{ fontWeight: 800, fontSize: '1.05rem' }}>
              {match.activeBatter ? `${match.activeBatter.runs} (${match.activeBatter.balls})` : ''}
            </div>
          </div>

          <div className="player-box">
            <div>
              <div className="stat-label">Bowler</div>
              <div className="player-name">{match.activeBowler?.name || '—'}</div>
              <div className="player-detail tabular">
                {match.activeBowler
                  ? `${match.activeBowler.overs} ov · Econ ${match.activeBowler.economy}`
                  : 'Waiting for delivery'}
              </div>
            </div>
            <div className="tabular" style={{ fontWeight: 800, fontSize: '1.05rem' }}>
              {match.activeBowler ? `${match.activeBowler.wickets}/${match.activeBowler.runs}` : ''}
            </div>
          </div>
        </div>
      )}

      {overBars.length > 0 && (
        <div style={{ marginTop: '0.8rem' }}>
          <div className="stat-label" style={{ marginBottom: '0.35rem' }}>
            Runs per over
          </div>
          <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'flex-end', height: 42 }}>
            {overBars.map((o) => {
              const height = Math.max(8, Math.min(36, o.runs * 2.2));
              return (
                <div
                  key={o.over}
                  title={`Over ${o.over}: ${o.runs} runs, ${o.wickets} wkt`}
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 2,
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      maxWidth: 38,
                      height,
                      borderRadius: 5,
                      background: o.wickets > 0 ? 'var(--red)' : 'var(--accent)',
                      opacity: 0.85,
                    }}
                  />
                  <span style={{ fontSize: '0.68rem', color: 'var(--muted)' }} className="tabular">
                    O{o.over} ({o.runs})
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {match.lastBall && (
        <div className="on-air-bar" aria-live="polite">
          <span className="tag tag-accent" style={{ flexShrink: 0 }}>
            <Radio size={12} aria-hidden="true" />
            {match.lastBall.overBall}
          </span>
          <span>{match.lastBall.commentary}</span>
        </div>
      )}

      {match.inningsSummaries && match.inningsSummaries.length > 0 && (
        <div className="innings-summary-box">
          <h3>
            Innings {match.inningsSummaries[match.inningsSummaries.length - 1].innings} Summary ·{' '}
            {match.inningsSummaries[match.inningsSummaries.length - 1].battingTeam}{' '}
            {match.inningsSummaries[match.inningsSummaries.length - 1].score} (
            {match.inningsSummaries[match.inningsSummaries.length - 1].overs} ov)
          </h3>
          <ul>
            {match.inningsSummaries[match.inningsSummaries.length - 1].highlights.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
