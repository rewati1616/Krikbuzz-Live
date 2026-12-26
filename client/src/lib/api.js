const API_BASE = import.meta.env.VITE_API_URL || '';

export function getStoredAuth() {
  try {
    const raw = localStorage.getItem('krikbuzz_auth');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredAuth(auth) {
  if (!auth) {
    localStorage.removeItem('krikbuzz_auth');
  } else {
    localStorage.setItem('krikbuzz_auth', JSON.stringify(auth));
  }
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  signup: (payload) => request('/api/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
  me: (token) => request('/api/auth/me', { token }),
  getMatches: () => request('/api/matches'),
  getBalls: (matchId, since = 0) => request(`/api/matches/${matchId}/balls?since=${since}`),
  simulateBall: (matchId, token, override) =>
    request(`/api/matches/${matchId}/simulate`, { method: 'POST', token, body: override || {} }),
  getMyPredictions: (matchId, token) =>
    request(`/api/matches/${matchId}/predictions`, { token }),
  submitPrediction: (matchId, token, payload) =>
    request(`/api/matches/${matchId}/predictions`, { method: 'POST', token, body: payload }),
  getLeaderboard: (matchId) => request(`/api/matches/${matchId}/leaderboard`),
  getChat: (matchId) => request(`/api/matches/${matchId}/chat`),
  postChat: (matchId, token, text) =>
    request(`/api/matches/${matchId}/chat`, { method: 'POST', token, body: { text } }),
  askMatch: (matchId, question) =>
    request(`/api/matches/${matchId}/ask`, { method: 'POST', body: { question } }),
};
