import type { DB } from './db.js';
import { upsertProducts } from './products/service.js';
import { SEED_PRODUCTS } from './seedData.js';

/** Idempotent seed: inserts missing catalogue SKUs, never touches existing rows. */
export function seedDatabase(db: DB): { inserted: number; total: number } {
  const inserted = upsertProducts(db, SEED_PRODUCTS);
  const { total } = db.prepare('SELECT COUNT(*) AS total FROM products').get() as { total: number };
  return { inserted, total };
}

/**
 * Wipe all orders and products and re-seed, in ONE immediate transaction.
 *
 * Rows are deleted instead of deleting the database file, so this is safe even
 * while the server holds the file open (WAL readers just see the new state),
 * and AUTOINCREMENT counters are reset so seeded product ids are always 1..N
 * and the next order is ORD-0001.
 */
export function resetDatabase(db: DB): { inserted: number } {
  const run = db.transaction(() => {
    db.exec(`
      DELETE FROM order_events;
      DELETE FROM order_items;
      DELETE FROM orders;
      DELETE FROM products;
      DELETE FROM sqlite_sequence WHERE name IN ('order_events', 'orders', 'products');
    `);
    return { inserted: upsertProducts(db, SEED_PRODUCTS) };
  });
  return run.immediate();
}
