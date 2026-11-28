import { openDb, resolveDbPath } from '../db.js';
import { resetDatabase } from '../maintenance.js';

const path = resolveDbPath();
const db = openDb(path);
try {
  const { inserted } = resetDatabase(db);
  console.log(`[reset] ${path}: all orders removed, catalogue restored to ${inserted} seeded products.`);
} finally {
  db.close();
}
