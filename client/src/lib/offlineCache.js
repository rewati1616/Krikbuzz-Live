const CACHE_KEY = 'krikbuzz_offline_snapshot_v1';

export function saveOfflineSnapshot(match, balls) {
  if (!match) return;
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        savedAt: new Date().toISOString(),
        match,
        balls: (balls || []).slice(-60),
      })
    );
  } catch {
    // Ignore quota exceeded
  }
}

export function loadOfflineSnapshot() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
