export function notificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestWicketAlerts() {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

export async function notifyWicket(ball, matchTitle) {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;

  const title = `WICKET! ${matchTitle || 'Krikbuzz Live'}`;
  const body = `${ball.batter} is out (${ball.wicketType || 'wicket'}) off ${ball.bowler} at ${ball.overBall} ov.`;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && reg.showNotification) {
        await reg.showNotification(title, {
          body,
          icon: '/icon.svg',
          tag: `wicket-${ball.seq}`,
        });
        return;
      }
    }
    new Notification(title, { body, icon: '/icon.svg' });
  } catch {
    // Ignore browser notification restrictions
  }
}
