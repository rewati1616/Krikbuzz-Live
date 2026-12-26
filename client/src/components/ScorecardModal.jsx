import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

export function ScorecardModal({ match, onClose }) {
  const [inningsTab, setInningsTab] = useState(match?.currentInnings || 1);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!match) return null;

  const card = match.scorecards?.[inningsTab] || match.scorecards?.[1];

  const exportCsv = () => {
    const lines = [
      ['Type', 'Name', 'R', 'B/O', '4s/M', '6s/W', 'SR/Econ'],
      ...(card?.batters || []).map((b) => [
        'Bat',
        b.name,
        b.runs,
        b.balls,
        b.fours,
        b.sixes,
        b.strikeRate,
      ]),
      ...(card?.bowlers || []).map((b) => [
        'Bowl',
        b.name,
        b.runs,
        b.overs,
        b.maidens,
        b.wickets,
        b.economy,
      ]),
    ];
    const csv = lines.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${match.id}-innings-${inningsTab}-scorecard.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="scorecard-title" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="section-head">
          <div>
            <h2 id="scorecard-title" className="section-title">
              {match.title} · Full Scorecard
            </h2>
            <p style={{ margin: '0.15rem 0 0', fontSize: '0.78rem', color: 'var(--muted)' }}>
              {match.format} · {match.venue}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.4rem' }}>
            <button type="button" className="btn btn-sm" onClick={exportCsv}>
              <Download size={14} aria-hidden="true" />
              <span>Export CSV</span>
            </button>
            <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close scorecard">
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="filter-row">
          {[1, 2].map((inn) => {
            const c = match.scorecards?.[inn];
            const disabled = inn === 2 && (!c || (c.legalBalls === 0 && c.runs === 0));
            return (
              <button
                key={inn}
                type="button"
                className={`chip ${inningsTab === inn ? 'active' : ''}`}
                disabled={disabled}
                onClick={() => setInningsTab(inn)}
              >
                Innings {inn} {c ? `(${c.runs}/${c.wickets} · ${c.overs})` : ''}
              </button>
            );
          })}
        </div>

        {card && (
          <>
            <h3 style={{ fontSize: '0.86rem', margin: '0.6rem 0 0.35rem' }}>Batting</h3>
            <div className="table-wrap">
              <table className="score-table">
                <thead>
                  <tr>
                    <th>Batter</th>
                    <th>Status</th>
                    <th className="num">R</th>
                    <th className="num">B</th>
                    <th className="num">4s</th>
                    <th className="num">6s</th>
                    <th className="num">SR</th>
                  </tr>
                </thead>
                <tbody>
                  {card.batters.length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ color: 'var(--muted)' }}>
                        No balls faced yet.
                      </td>
                    </tr>
                  ) : (
                    card.batters.map((b) => (
                      <tr key={b.name}>
                        <td>
                          <strong>{b.name}</strong>
                        </td>
                        <td style={{ color: 'var(--muted)', fontSize: '0.76rem' }}>{b.dismissal}</td>
                        <td className="num">
                          <strong>{b.runs}</strong>
                        </td>
                        <td className="num">{b.balls}</td>
                        <td className="num">{b.fours}</td>
                        <td className="num">{b.sixes}</td>
                        <td className="num">{b.strikeRate}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ margin: '0.6rem 0', fontSize: '0.8rem', color: 'var(--text-soft)' }}>
              <strong>Extras:</strong> {card.extras.total} (wd {card.extras.wides}, nb {card.extras.noballs}, b{' '}
              {card.extras.byes}, lb {card.extras.legbyes}) · <strong>Total:</strong> {card.runs}/{card.wickets} (
              {card.overs} ov, RR {card.runRate})
            </div>

            <h3 style={{ fontSize: '0.86rem', margin: '0.85rem 0 0.35rem' }}>Bowling</h3>
            <div className="table-wrap">
              <table className="score-table">
                <thead>
                  <tr>
                    <th>Bowler</th>
                    <th className="num">O</th>
                    <th className="num">M</th>
                    <th className="num">R</th>
                    <th className="num">W</th>
                    <th className="num">Econ</th>
                  </tr>
                </thead>
                <tbody>
                  {card.bowlers.length === 0 ? (
                    <tr>
                      <td colSpan="6" style={{ color: 'var(--muted)' }}>
                        No overs bowled yet.
                      </td>
                    </tr>
                  ) : (
                    card.bowlers.map((b) => (
                      <tr key={b.name}>
                        <td>
                          <strong>{b.name}</strong>
                        </td>
                        <td className="num">{b.overs}</td>
                        <td className="num">{b.maidens}</td>
                        <td className="num">{b.runs}</td>
                        <td className="num">
                          <strong>{b.wickets}</strong>
                        </td>
                        <td className="num">{b.economy}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {card.fallOfWickets.length > 0 && (
              <div style={{ marginTop: '0.8rem', fontSize: '0.8rem', color: 'var(--text-soft)' }}>
                <strong>Fall of wickets:</strong>{' '}
                {card.fallOfWickets.map((w) => `${w.score} (${w.batter}, ${w.over} ov)`).join(' · ')}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
