import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setupTestDb, type TestContext } from './helpers.js';

let t: TestContext;
beforeEach(() => {
  t = setupTestDb();
});
afterEach(() => t.cleanup());

describe('persistence across restarts', () => {
  it('place order, close DB, reopen the file: order, items, history and stock are intact', async () => {
    const placed = await request(t.app)
      .post('/api/orders')
      .send({ items: [{ productId: t.id('A'), quantity: 2 }, { productId: t.id('C'), quantity: 1 }] });
    const ref = placed.body.order.reference;
    await request(t.app).post(`/api/orders/${ref}/transitions`).send({ to: 'PACKED' });
    const before = (await request(t.app).get(`/api/orders/${ref}`)).body.order;

    t.reopen(); // closes the connection and opens a brand-new one on the same file + a new app

    const after = await request(t.app).get(`/api/orders/${ref}`);
    expect(after.status).toBe(200);
    expect(after.body.order).toEqual(before);
    expect(after.body.order.status).toBe('PACKED');
    expect(t.stock('A')).toBe(3);
    expect(t.stock('C')).toBe(1);

    // The reopened database keeps enforcing the rules and continues the reference sequence.
    const next = await request(t.app).post('/api/orders').send({ items: [{ productId: t.id('A'), quantity: 1 }] });
    expect(next.body.order.reference).toBe('ORD-0002');
    const cancel = await request(t.app).post(`/api/orders/${ref}/transitions`).send({ to: 'CANCELLED' });
    expect(cancel.status).toBe(200);
    expect(t.stock('A')).toBe(4);
  });

  it('a rolled-back (409) order leaves nothing behind after a restart', async () => {
    await request(t.app)
      .post('/api/orders')
      .send({ items: [{ productId: t.id('A'), quantity: 2 }, { productId: t.id('B'), quantity: 1 }] });
    t.reopen();
    expect(t.orderCount()).toBe(0);
    expect(t.stock('A')).toBe(5);
  });

  it('uses WAL journal mode and enforces foreign keys', () => {
    expect(t.db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(t.db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('opening an existing database does not wipe or duplicate data (schema is idempotent)', () => {
    t.reopen();
    t.reopen();
    const { n } = t.db.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number };
    expect(n).toBe(3);
  });
});
