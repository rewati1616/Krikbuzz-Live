export function createMatchSocket({ matchId, getLastSeq, onMessage, onStatus }) {
  let ws = null;
  let closedByUser = false;
  let reconnectTimer = null;
  let attempt = 0;

  function buildUrl() {
    const base = import.meta.env.VITE_WS_URL;
    const since = Math.max(0, Number(getLastSeq?.() || 0));
    if (base) {
      return `${base.replace(/\/$/, '')}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  }

  function connect() {
    if (closedByUser) return;
    onStatus?.(attempt === 0 ? 'connecting' : 'reconnecting');

    try {
      ws = new WebSocket(buildUrl());
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      attempt = 0;
      onStatus?.('live');
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        onMessage?.(msg);
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      if (closedByUser) return;
      onStatus?.('offline');
      scheduleReconnect();
    };

    ws.onerror = () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    };
  }

  function scheduleReconnect() {
    if (closedByUser) return;
    clearTimeout(reconnectTimer);
    const delay = Math.min(5000, 600 * Math.pow(1.6, attempt));
    attempt += 1;
    reconnectTimer = setTimeout(connect, delay);
  }

  connect();

  return {
    close() {
      closedByUser = true;
      clearTimeout(reconnectTimer);
      if (ws) {
        ws.close();
        ws = null;
      }
    },
    reconnectNow() {
      clearTimeout(reconnectTimer);
      if (ws) ws.close();
      attempt = 0;
      connect();
    },
  };
}
