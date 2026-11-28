import { createApp } from './app.js';
import { openDb, resolveDbPath } from './db.js';

const port = Number(process.env.PORT ?? 4000);
const dbPath = resolveDbPath();
const db = openDb(dbPath);
const app = createApp(db, { log: process.env.LOG_REQUESTS !== '0' });

const server = app.listen(port, () => {
  console.log(`[server] listening on http://localhost:${port} (db: ${dbPath})`);
});

function shutdown(signal: string) {
  console.log(`[server] ${signal} received, shutting down`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
