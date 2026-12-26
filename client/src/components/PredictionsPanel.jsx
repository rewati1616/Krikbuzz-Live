import React, { useState } from 'react';
import { Lock, RefreshCw, Trophy } from 'lucide-react';
import { api } from '../lib/api.js';

const BUCKETS = [
  { id: '0-5', label: '0–5 runs', hint: 'Quiet over' },
  { id: '6-10', label: '6–10 runs', hint: 'Steady over' },
  { id: '11+', label: '11+ runs', hint: 'Big over' },
];

export function PredictionsPanel({
  matchId,
  match,
  user,
  token,
  myPredictions,
  leaderboard,
  onPredictionSaved,
  onRefreshLeaderboard,
  onOpenAuth,
}) {
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  if (!match) {
    return (
      <section className="card">
        <div className="skeleton" style={{ height: 180 }} />
      </section>
    );
  }

  const targetInnings = match.currentInnings;
  const openOver = match.nextOver;
  const canPredictThisInnings = match.hasOpenOver && match.status !== 'completed';
  const existingPick = myPredictions.find(
    (p) => p.innings === targetInnings && p.over === openOver
  );

  const handlePick = async (bucket) => {
    if (!user || !token) {
      onOpenAuth();
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await api.submitPrediction(matchId, token, {
        innings: targetInnings,
        over: openOver,
        bucket,
      });
      setFeedback({ type: 'success', text: `Locked "${bucket}" for Over ${openOver}.` });
      onPredictionSaved(res.prediction);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="card" aria-label="Over predictions and leaderboard">
      <div className="section-head">
        <div>
          <h2 className="section-title">Over Predictor</h2>
          <p style={{ margin: '0.15rem 0 0', fontSize: '0.78rem', color: 'var(--muted)' }}>
            Exact guess: 10 pts · Close guess: 3 pts
          </p>
        </div>
        {canPredictThisInnings ? (
          <span className="tag tag-accent tabular">
            Over {openOver} open
          </span>
        ) : (
          <span className="tag">
            <Lock size={12} aria-hidden="true" />
            Locked
          </span>
        )}
      </div>

      {canPredictThisInnings ? (
        <>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-soft)' }}>
            Predict runs for <strong>Innings {targetInnings}, Over {openOver}</strong>
            {match.startedOver > 0 && (
              <span style={{ color: 'var(--muted)' }}>
                {' '}
                ({match.ballsLeftInActiveOver} legal ball{match.ballsLeftInActiveOver === 1 ? '' : 's'} left before lock)
              </span>
            )}
          </div>

          <div className="bucket-grid">
            {BUCKETS.map((b) => {
              const isSelected = existingPick?.bucket === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  className={`bucket-btn ${isSelected ? 'selected' : ''}`}
                  disabled={submitting || Boolean(existingPick)}
                  onClick={() => handlePick(b.id)}
                >
                  <span className="bucket-range">{b.label}</span>
                  <span className="bucket-hint">{isSelected ? 'Locked in' : b.hint}</span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <div className="alert-inline" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
          All overs in Innings {targetInnings} have started. Next over opens when the new innings begins.
        </div>
      )}

      {!user && (
        <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginBottom: '0.6rem' }}>
          <button type="button" className="btn btn-sm btn-primary" onClick={onOpenAuth}>
            Sign in to lock a pick
          </button>
        </div>
      )}

      {feedback && (
        <div className={`alert-inline ${feedback.type === 'error' ? 'alert-error' : 'alert-success'}`}>
          {feedback.text}
        </div>
      )}

      {myPredictions.length > 0 && (
        <div style={{ marginTop: '0.75rem' }}>
          <div className="stat-label" style={{ marginBottom: '0.35rem' }}>
            My Picks (This Match)
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {myPredictions.map((p) => (
              <span
                key={`${p.innings}-${p.over}`}
                className={`tag ${p.pointsAwarded === 10 ? 'tag-accent' : ''}`}
              >
                Inn {p.innings}·O{p.over}: {p.bucket}{' '}
                {p.status === 'settled' ? `(${p.actualRuns}r → +${p.pointsAwarded})` : '· Locked'}
              </span>
            ))}
          </div>
        </div>
      )}

      <div style={{ marginTop: '1rem', paddingTop: '0.8rem', borderTop: '1px solid var(--border)' }}>
        <div className="section-head" style={{ marginBottom: '0.5rem' }}>
          <h3 style={{ margin: 0, fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Trophy size={15} aria-hidden="true" />
            Live Leaderboard
          </h3>
          <button type="button" className="btn btn-sm" onClick={onRefreshLeaderboard}>
            <RefreshCw size={13} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        {leaderboard.length === 0 ? (
          <div className="empty-state" style={{ padding: '1rem 0.5rem' }}>
            No scored predictions yet — lock a pick for the next over.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="score-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Fan</th>
                  <th className="num">Exact</th>
                  <th className="num">Close</th>
                  <th className="num">Pts</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row) => (
                  <tr key={row.userId}>
                    <td className="tabular">{row.rank}</td>
                    <td>{row.name}</td>
                    <td className="num">{row.exactHits}</td>
                    <td className="num">{row.adjacentHits}</td>
                    <td className="num" style={{ fontWeight: 800 }}>
                      {row.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
