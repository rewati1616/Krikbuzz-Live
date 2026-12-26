import http from 'node:http';
import { config } from './config.js';
import { connectDB, disconnectDB } from './db/connect.js';
import { createApp } from './app.js';
import { pubsub } from './services/pubsub.js';
import { wsHub } from './services/wsHub.js';
import { seedDatabase } from './services/seed.js';
import { ensureInitialBalls, startSimulator, stopSimulator } from './services/simulator.js';

async function main() {
  await connectDB();
  await pubsub.init();
  await seedDatabase();
  await ensureInitialBalls('demo');

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server);

  server.listen(config.port, () => {
    console.log(`[server] Krikbuzz Live listening on http://localhost:${config.port}`);
    startSimulator('demo');
  });

  const shutdown = async () => {
    console.log('[server] Shutting down gracefully...');
    stopSimulator();
    wsHub.close();
    await pubsub.close();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
