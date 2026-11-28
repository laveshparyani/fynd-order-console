import { openDb, resolveDbPath } from '../db.js';
import { upsertProducts } from '../products/service.js';
import { SEED_PRODUCTS } from '../seedData.js';

const path = resolveDbPath();
const db = openDb(path);
try {
  const inserted = upsertProducts(db, SEED_PRODUCTS);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number };
  console.log(
    `[seed] ${path}: inserted ${inserted} new product(s), ${SEED_PRODUCTS.length - inserted} already present; ${n} total.`,
  );
} finally {
  db.close();
}
