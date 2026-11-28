import { openDb, resolveDbPath } from '../db.js';
import { seedDatabase } from '../maintenance.js';

const path = resolveDbPath();
const db = openDb(path);
try {
  const { inserted, total } = seedDatabase(db);
  console.log(`[seed] ${path}: inserted ${inserted} new product(s), ${total} total.`);
} finally {
  db.close();
}
