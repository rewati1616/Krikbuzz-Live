import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { formatBallChip } from './ballUtils.js';
import { getChipClass } from './Scoreboard.jsx';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'boundaries', label: '4s & 6s' },
  { id: 'wickets', label: 'Wickets' },
  { id: 'extras', label: 'Extras' },
];

export function BallFeed({ balls, loading, error, onRetry }) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  const visibleBalls = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...balls]
      .reverse()
      .filter((b) => {
        if (filter === 'boundaries' && b.runsBatter !== 4 && b.runsBatter !== 6) return false;
        if (filter === 'wickets' && !b.isWicket) return false;
        if (filter === 'extras' && (!b.extraType || b.extraType === 'none')) return false;
        if (q) {
          const hay = `${b.batter} ${b.bowler} ${b.commentary} ${b.overBall}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [balls, filter, query]);

  return (
    <section className="card" aria-label="Ball-by-ball commentary feed">
      <div className="section-head">
        <h2 className="section-title">Ball-by-Ball Feed</h2>
        <span className="tag tabular">{balls.length} balls</span>
      </div>

      <div className="filter-row">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`chip ${filter === f.id ? 'active' : ''}`}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div style={{ position: 'relative', marginBottom: '0.75rem' }}>
        <Search
          size={15}
          aria-hidden="true"
          style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }}
        />
        <label htmlFor="feed-search" className="sr-only">
          Filter balls by player or commentary
        </label>
        <input
          id="feed-search"
          type="search"
          className="input"
          style={{ paddingLeft: '2rem' }}
          placeholder="Search batter, bowler, or over…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {error && (
        <div className="alert-inline alert-error" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div className="skeleton" />
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      ) : visibleBalls.length === 0 ? (
        <div className="empty-state">
          {balls.length === 0
            ? 'Waiting for the opening delivery…'
            : 'No balls match your current filter.'}
        </div>
      ) : (
        <div className="ball-list">
          {visibleBalls.map((ball, idx) => (
            <article key={ball.seq} className={`ball-row ${idx === 0 ? 'is-new' : ''}`}>
              <div className="ball-over-col">
                <span className="ball-over-label tabular">{ball.overBall}</span>
                <span className={`${getChipClass(ball)} tabular`}>{formatBallChip(ball)}</span>
              </div>
              <div>
                <div className="ball-commentary">{ball.commentary}</div>
                <div className="ball-submeta">
                  Inn {ball.innings} · {ball.bowler} to {ball.batter}
                  {ball.commentarySource === 'ai' ? ' · Live note' : ''}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
