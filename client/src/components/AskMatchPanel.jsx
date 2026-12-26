import React, { useRef, useState } from 'react';
import { Mic, MicOff, Send, Volume2 } from 'lucide-react';
import { api } from '../lib/api.js';

const PRESET_QUESTIONS = [
  'Who is the top scorer?',
  'Who took the most wickets?',
  'What is the run rate?',
  'How many extras?',
  'What happened in the last over?',
  'Who has the best economy?',
];

export function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);
  const [speakReply, setSpeakReply] = useState(false);
  const recognitionRef = useRef(null);

  const SpeechRecognition =
    typeof window !== 'undefined' &&
    (window.SpeechRecognition || window.webkitSpeechRecognition);

  const askQuestion = async (rawQ) => {
    const q = rawQ.trim();
    if (!q) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.askMatch(matchId, q);
      setQuestion('');
      setHistory((prev) => [{ id: Date.now(), question: q, ...res }, ...prev]);
      if (speakReply && 'speechSynthesis' in window && res.answer) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(res.answer);
        window.speechSynthesis.speak(utter);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    if (!SpeechRecognition) {
      setError('Voice input is not supported in this browser.');
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRecognition();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      setListening(false);
      if (transcript) {
        setQuestion(transcript);
        askQuestion(transcript);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setError('Could not capture voice. Check microphone permission.');
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <section className="card" aria-label="Ask the match">
      <div className="section-head">
        <div>
          <h2 className="section-title">Ask the Match</h2>
          <p style={{ margin: '0.15rem 0 0', fontSize: '0.76rem', color: 'var(--muted)' }}>
            Answers strictly from live match records
          </p>
        </div>
        {'speechSynthesis' in (typeof window !== 'undefined' ? window : {}) && (
          <button
            type="button"
            className={`chip ${speakReply ? 'active' : ''}`}
            onClick={() => setSpeakReply((v) => !v)}
            aria-pressed={speakReply}
            title="Read answers aloud"
          >
            <Volume2 size={13} aria-hidden="true" style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
            Read aloud
          </button>
        )}
      </div>

      <div className="filter-row">
        {PRESET_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            className="chip"
            disabled={loading}
            onClick={() => askQuestion(q)}
          >
            {q}
          </button>
        ))}
      </div>

      {error && <div className="alert-inline alert-error">{error}</div>}

      <div className="qa-list">
        {history.length === 0 ? (
          <div className="empty-state">
            Ask anything verifiable from the match — e.g. top scorer, extras, or a specific over.
          </div>
        ) : (
          history.map((item) => (
            <div key={item.id} className="qa-item">
              <div className="qa-q">{item.question}</div>
              <div className="qa-a">{item.answer}</div>
              <div style={{ marginTop: '0.35rem' }}>
                <span className={`tag ${item.refused ? '' : 'tag-accent'}`}>
                  {item.refused ? 'Not in match data' : 'From this match'}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          askQuestion(question);
        }}
        className="form-row"
      >
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-input"
          type="text"
          className="input"
          placeholder={listening ? 'Listening… speak your question' : 'Ask about runs, batters, bowlers…'}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={loading}
        />
        {SpeechRecognition && (
          <button
            type="button"
            className={`btn ${listening ? 'btn-primary' : ''}`}
            onClick={toggleVoice}
            aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
            title="Voice Ask the Match"
          >
            {listening ? <MicOff size={15} aria-hidden="true" /> : <Mic size={15} aria-hidden="true" />}
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={loading || !question.trim()}>
          <Send size={15} aria-hidden="true" />
          <span>{loading ? '…' : 'Ask'}</span>
        </button>
      </form>
    </section>
  );
}
