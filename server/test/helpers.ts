import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { openDb, type DB } from '../src/db.js';
import { upsertProducts, type NewProduct } from '../src/products/service.js';

/** Small deterministic catalogue used by most tests. A=5, B=0 matches the acceptance examples. */
export const TEST_PRODUCTS: NewProduct[] = [
  { sku: 'A', name: 'Product A', pricePaise: 10000, stock: 5 }, // ₹100.00
  { sku: 'B', name: 'Product B', pricePaise: 25050, stock: 0 }, // ₹250.50, out of stock
  { sku: 'C', name: 'Product C', pricePaise: 999, stock: 2 }, //   ₹9.99, low stock
];

export interface TestContext {
  db: DB;
  app: Express;
  file: string;
  dir: string;
  /** product id by SKU */
  id: (sku: string) => number;
  /** current stock by SKU, read straight from the DB */
  stock: (sku: string) => number;
  orderCount: () => number;
  /** close the current connection and open the same file again (simulates a restart) */
  reopen: () => void;
  cleanup: () => void;
}

/** A fresh, file-backed SQLite database in its own temp directory for every test. */
export function setupTestDb(products: NewProduct[] = TEST_PRODUCTS): TestContext {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-console-test-'));
  const file = path.join(dir, 'test.db');

  const ctx = {
    dir,
    file,
    db: openDb(file),
  } as TestContext;
  upsertProducts(ctx.db, products);
  ctx.app = createApp(ctx.db);

  ctx.id = (sku) => {
    const row = ctx.db.prepare('SELECT id FROM products WHERE sku = ?').get(sku) as { id: number } | undefined;
    if (!row) throw new Error(`no product with sku ${sku}`);
    return row.id;
  };
  ctx.stock = (sku) => (ctx.db.prepare('SELECT stock FROM products WHERE sku = ?').get(sku) as { stock: number }).stock;
  ctx.orderCount = () => (ctx.db.prepare('SELECT COUNT(*) AS n FROM orders').get() as { n: number }).n;
  ctx.reopen = () => {
    ctx.db.close();
    ctx.db = openDb(file);
    ctx.app = createApp(ctx.db);
  };
  ctx.cleanup = () => {
    if (ctx.db.open) ctx.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return ctx;
}
