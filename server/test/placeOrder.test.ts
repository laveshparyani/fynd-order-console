import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setupTestDb, type TestContext } from './helpers.js';

let t: TestContext;
beforeEach(() => {
  t = setupTestDb();
});
afterEach(() => t.cleanup());

describe('POST /api/orders - successful placement', () => {
  it('deducts stock, computes the total from DB prices and returns the order', async () => {
    const res = await request(t.app)
      .post('/api/orders')
      .send({ items: [{ productId: t.id('A'), quantity: 2 }, { productId: t.id('C'), quantity: 1 }] });

    expect(res.status).toBe(201);
    const order = res.body.order;
    expect(order.reference).toBe('ORD-0001');
    expect(order.status).toBe('PLACED');
    expect(order.totalPaise).toBe(2 * 10000 + 999);
    expect(order.allowedNextStatuses).toEqual(['PACKED', 'CANCELLED']);
    expect(order.items).toEqual([
      { productId: t.id('A'), sku: 'A', name: 'Product A', quantity: 2, unitPricePaise: 10000, lineTotalPaise: 20000 },
      { productId: t.id('C'), sku: 'C', name: 'Product C', quantity: 1, unitPricePaise: 999, lineTotalPaise: 999 },
    ]);
    expect(order.events).toHaveLength(1);
    expect(order.events[0]).toMatchObject({ fromStatus: null, toStatus: 'PLACED' });

    expect(t.stock('A')).toBe(3);
    expect(t.stock('C')).toBe(1);
    expect(t.orderCount()).toBe(1);

    const products = await request(t.app).get('/api/products');
    expect(products.body.products.find((p: { sku: string }) => p.sku === 'A').stock).toBe(3);
  });

  it('allows ordering exactly the remaining stock (boundary)', async () => {
    const res = await request(t.app).post('/api/orders').send({ items: [{ productId: t.id('A'), quantity: 5 }] });
    expect(res.status).toBe(201);
    expect(t.stock('A')).toBe(0);
  });

  it('merges duplicate productIds into a single line', async () => {
    const res = await request(t.app)
      .post('/api/orders')
      .send({ items: [{ productId: t.id('A'), quantity: 2 }, { productId: t.id('A'), quantity: 1 }] });
    expect(res.status).toBe(201);
    expect(res.body.order.items).toHaveLength(1);
    expect(res.body.order.items[0]).toMatchObject({ quantity: 3, lineTotalPaise: 30000 });
    expect(t.stock('A')).toBe(2);
  });

  it('checks merged quantities against stock (2 + 4 of A when only 5 exist -> 409)', async () => {
    const res = await request(t.app)
      .post('/api/orders')
      .send({ items: [{ productId: t.id('A'), quantity: 2 }, { productId: t.id('A'), quantity: 4 }] });
    expect(res.status).toBe(409);
    expect(res.body.error.details.items).toEqual([
      expect.objectContaining({ name: 'Product A', requested: 6, available: 5 }),
    ]);
    expect(t.stock('A')).toBe(5);
  });

  it('ignores any price or total sent by the client', async () => {
    const res = await request(t.app)
      .post('/api/orders')
      .send({ total: 1, items: [{ productId: t.id('A'), quantity: 1, unitPricePaise: 1, price: 1 }] });
    expect(res.status).toBe(201);
    expect(res.body.order.totalPaise).toBe(10000);
    expect(res.body.order.items[0].unitPricePaise).toBe(10000);
  });

  it('snapshots the unit price: later price changes do not alter existing orders', async () => {
    const res = await request(t.app).post('/api/orders').send({ items: [{ productId: t.id('A'), quantity: 1 }] });
    t.db.prepare('UPDATE products SET price_paise = 99999 WHERE sku = ?').run('A');
    const detail = await request(t.app).get(`/api/orders/${res.body.order.reference}`);
    expect(detail.body.order.items[0].unitPricePaise).toBe(10000);
    expect(detail.body.order.totalPaise).toBe(10000);
  });

  it('issues sequential, unique references', async () => {
    const refs: string[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await request(t.app).post('/api/orders').send({ items: [{ productId: t.id('A'), quantity: 1 }] });
      refs.push(res.body.order.reference);
    }
    expect(refs).toEqual(['ORD-0001', 'ORD-0002', 'ORD-0003']);
  });
});

describe('POST /api/orders - insufficient stock is all-or-nothing', () => {
  it('A=5, B=0: ordering 2xA + 1xB -> 409, A still 5, no order created', async () => {
    const res = await request(t.app)
      .post('/api/orders')
      .send({ items: [{ productId: t.id('A'), quantity: 2 }, { productId: t.id('B'), quantity: 1 }] });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(res.body.error.message).toContain('Product B');
    expect(res.body.error.details.items).toEqual([
      { productId: t.id('B'), sku: 'B', name: 'Product B', requested: 1, available: 0 },
    ]);

    expect(t.stock('A')).toBe(5); // the successful A decrement was rolled back
    expect(t.stock('B')).toBe(0);
    expect(t.orderCount()).toBe(0);
    expect((t.db.prepare('SELECT COUNT(*) AS n FROM order_items').get() as { n: number }).n).toBe(0);
    expect((t.db.prepare('SELECT COUNT(*) AS n FROM order_events').get() as { n: number }).n).toBe(0);
  });

  it('lists EVERY unavailable item, not just the first', async () => {
    const res = await request(t.app)
      .post('/api/orders')
      .send({
        items: [
          { productId: t.id('A'), quantity: 6 },
          { productId: t.id('B'), quantity: 1 },
          { productId: t.id('C'), quantity: 2 },
        ],
      });
    expect(res.status).toBe(409);
    expect(res.body.error.details.items).toEqual([
      { productId: t.id('A'), sku: 'A', name: 'Product A', requested: 6, available: 5 },
      { productId: t.id('B'), sku: 'B', name: 'Product B', requested: 1, available: 0 },
    ]);
    expect(t.stock('A')).toBe(5);
    expect(t.stock('C')).toBe(2); // C was available, but its decrement must also be rolled back
    expect(t.orderCount()).toBe(0);
  });

  it('a failed order does not consume a reference number', async () => {
    await request(t.app).post('/api/orders').send({ items: [{ productId: t.id('B'), quantity: 1 }] });
    const ok = await request(t.app).post('/api/orders').send({ items: [{ productId: t.id('A'), quantity: 1 }] });
    expect(ok.body.order.reference).toBe('ORD-0001');
  });

  it('two back-to-back orders for the last units: one wins, stock never goes negative', async () => {
    const body = { items: [{ productId: t.id('C'), quantity: 2 }] };
    const [r1, r2] = await Promise.all([
      request(t.app).post('/api/orders').send(body),
      request(t.app).post('/api/orders').send(body),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    expect(t.stock('C')).toBe(0);
    expect(t.orderCount()).toBe(1);
  });

  it('the database itself refuses negative stock (CHECK constraint backstop)', () => {
    expect(() => t.db.prepare('UPDATE products SET stock = -1 WHERE sku = ?').run('A')).toThrow(/CHECK/);
  });
});
