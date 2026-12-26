import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { api } from '../lib/api.js';

const QUICK_CHEERS = ['Shot!', 'Breakthrough coming', 'What a spell', 'Clean hit!'];

export function FanChatPanel({ matchId, user, token, messages, onMessagePosted, onOpenAuth }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [remaining, setRemaining] = useState(5);

  const sendText = async (msgText) => {
    const trimmed = msgText.trim();
    if (!trimmed) return;
    if (!user || !token) {
      onOpenAuth();
      return;
    }

    setSending(true);
    setError('');
    try {
      const res = await api.postChat(matchId, token, trimmed);
      setText('');
      if (typeof res.remaining === 'number') {
        setRemaining(res.remaining);
      }
      onMessagePosted?.(res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendText(text);
  };

  return (
    <section className="card" aria-label="Fan chat">
      <div className="section-head">
        <div>
          <h2 className="section-title">Fan Chat</h2>
          <p style={{ margin: '0.15rem 0 0', fontSize: '0.76rem', color: 'var(--muted)' }}>
            Friendly chat · up to 5 msgs / 10s
          </p>
        </div>
        <span className="tag tabular">{remaining}/5 left</span>
      </div>

      <div className="chat-stream" aria-live="polite">
        {messages.length === 0 ? (
          <div className="empty-state">No chat yet — drop a cheer when the next ball lands.</div>
        ) : (
          messages.map((m) => (
            <div key={m._id || `${m.userId}-${m.createdAt}`} className="chat-msg">
              <div className="chat-msg-head">
                <span className="chat-author">
                  {m.userName}
                  {m.userRole === 'admin' ? ' · Admin' : ''}
                </span>
                <span>
                  {m.createdAt
                    ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : ''}
                </span>
              </div>
              <div>{m.text}</div>
            </div>
          ))
        )}
      </div>

      <div className="filter-row" style={{ marginBottom: '0.55rem' }}>
        {QUICK_CHEERS.map((cheer) => (
          <button
            key={cheer}
            type="button"
            className="chip"
            disabled={sending}
            onClick={() => sendText(cheer)}
          >
            {cheer}
          </button>
        ))}
      </div>

      {error && <div className="alert-inline alert-error">{error}</div>}

      {!user ? (
        <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={onOpenAuth}>
          Sign in to join fan chat
        </button>
      ) : (
        <form onSubmit={handleSubmit} className="form-row">
          <label htmlFor="chat-input" className="sr-only">
            Chat message
          </label>
          <input
            id="chat-input"
            type="text"
            className="input"
            maxLength={280}
            placeholder="Say something to the stand…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={sending}
          />
          <button type="submit" className="btn btn-primary" disabled={sending || !text.trim()}>
            <Send size={15} aria-hidden="true" />
            <span>Send</span>
          </button>
        </form>
      )}
    </section>
  );
}
