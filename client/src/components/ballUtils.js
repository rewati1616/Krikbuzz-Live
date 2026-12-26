export function formatBallChip(ball) {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return ball.runsTotal > 1 ? `${ball.runsTotal}Wd` : 'Wd';
  if (ball.extraType === 'noball') return ball.runsTotal > 1 ? `${ball.runsTotal}Nb` : 'Nb';
  if (ball.extraType === 'bye') return `${ball.runsExtras}B`;
  if (ball.extraType === 'legbye') return `${ball.runsExtras}Lb`;
  return String(ball.runsTotal ?? 0);
}
