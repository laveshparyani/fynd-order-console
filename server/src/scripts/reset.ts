import fs from 'node:fs';
import { openDb, resolveDbPath } from '../db.js';
import { upsertProducts } from '../products/service.js';
import { SEED_PRODUCTS } from '../seedData.js';

// Deletes the database (and its WAL/SHM side files) and re-seeds it from scratch.
const path = resolveDbPath();
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(path + suffix, { force: true });
}
const db = openDb(path);
try {
  const inserted = upsertProducts(db, SEED_PRODUCTS);
  console.log(`[reset] ${path}: database recreated with ${inserted} products and no orders.`);
} finally {
  db.close();
}
