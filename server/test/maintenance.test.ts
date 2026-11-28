import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db.js';
import { resetDatabase, seedDatabase } from '../src/maintenance.js';
import { listProducts } from '../src/products/service.js';
import { SEED_PRODUCTS } from '../src/seedData.js';
import { setupTestDb, type TestContext } from './helpers.js';

let t: TestContext;
beforeEach(() => {
  t = setupTestDb([]);
  seedDatabase(t.db);
});
afterEach(() => t.cleanup());

describe('reset', () => {
  it('removes every order and restores seeded stock, with ids starting again at 1', async () => {
    await request(t.app).post('/api/orders').send({ items: [{ productId: 1, quantity: 2 }] });
    t.db.prepare("INSERT INTO products (sku, name, price_paise, stock) VALUES ('EXTRA', 'Extra', 1, 1)").run();

    resetDatabase(t.db);

    expect(t.orderCount()).toBe(0);
    const products = listProducts(t.db);
    expect(products).toHaveLength(SEED_PRODUCTS.length);
    const byId = [...products].sort((a, b) => a.id - b.id);
    expect(byId.map((p) => p.sku)).toEqual(SEED_PRODUCTS.map((p) => p.sku));
    expect(byId.map((p) => p.stock)).toEqual(SEED_PRODUCTS.map((p) => p.stock));

    const next = await request(t.app).post('/api/orders').send({ items: [{ productId: 1, quantity: 1 }] });
    expect(next.body.order.reference).toBe('ORD-0001');
  });

  it('is safe while another connection (the running server) has the file open', async () => {
    const server = openDb(t.file);
    try {
      resetDatabase(server); // e.g. `npm run reset` from a second terminal
      const res = await request(t.app).get('/api/products');
      expect(res.body.products).toHaveLength(SEED_PRODUCTS.length);
    } finally {
      server.close();
    }
  });

  it('seeded ids are stable: the documented demo products are where the README says', () => {
    resetDatabase(t.db);
    const byId = new Map(listProducts(t.db).map((p) => [p.id, p]));
    expect(byId.get(4)).toMatchObject({ name: 'Navy Baseball Cap', stock: 0 });
    expect(byId.get(7)).toMatchObject({ name: 'Everyday Daypack', stock: 5 });
    expect(byId.get(3)).toMatchObject({ name: 'White Canvas Sneakers', stock: 2 });
  });
});
