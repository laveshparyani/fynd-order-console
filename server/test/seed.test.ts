import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listProducts, upsertProducts } from '../src/products/service.js';
import { SEED_PRODUCTS } from '../src/seedData.js';
import { setupTestDb, type TestContext } from './helpers.js';

let t: TestContext;
beforeEach(() => {
  t = setupTestDb([]);
});
afterEach(() => t.cleanup());

describe('seed data', () => {
  it('has at least 6 synthetic products incl. one out of stock and one with stock 2', () => {
    expect(SEED_PRODUCTS.length).toBeGreaterThanOrEqual(6);
    expect(SEED_PRODUCTS.some((p) => p.stock === 0)).toBe(true);
    expect(SEED_PRODUCTS.some((p) => p.stock === 2)).toBe(true);
    for (const p of SEED_PRODUCTS) {
      expect(Number.isInteger(p.pricePaise)).toBe(true);
      expect(Number.isInteger(p.stock)).toBe(true);
    }
    expect(new Set(SEED_PRODUCTS.map((p) => p.sku)).size).toBe(SEED_PRODUCTS.length);
  });

  it('is idempotent: seeding twice creates no duplicates', () => {
    expect(upsertProducts(t.db, SEED_PRODUCTS)).toBe(SEED_PRODUCTS.length);
    expect(upsertProducts(t.db, SEED_PRODUCTS)).toBe(0);
    expect(listProducts(t.db)).toHaveLength(SEED_PRODUCTS.length);
  });

  it('re-seeding does not overwrite live stock levels', () => {
    upsertProducts(t.db, SEED_PRODUCTS);
    const first = SEED_PRODUCTS[0]!;
    t.db.prepare('UPDATE products SET stock = 1 WHERE sku = ?').run(first.sku);
    upsertProducts(t.db, SEED_PRODUCTS);
    expect(t.stock(first.sku)).toBe(1);
  });
});
