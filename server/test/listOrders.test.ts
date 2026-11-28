import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setupTestDb, type TestContext } from './helpers.js';

let t: TestContext;

const refs = (res: request.Response) => res.body.orders.map((o: { reference: string }) => o.reference);

beforeEach(async () => {
  t = setupTestDb([{ sku: 'A', name: 'Product A', pricePaise: 100, stock: 100 }]);
  // ORD-0001..ORD-0012; 0002 PACKED, 0003 SHIPPED, 0004 + 0011 CANCELLED, rest PLACED.
  for (let i = 0; i < 12; i++) {
    await request(t.app).post('/api/orders').send({ items: [{ productId: t.id('A'), quantity: 1 }] });
  }
  const move = (ref: string, to: string) => request(t.app).post(`/api/orders/${ref}/transitions`).send({ to });
  await move('ORD-0002', 'PACKED');
  await move('ORD-0003', 'PACKED');
  await move('ORD-0003', 'SHIPPED');
  await move('ORD-0004', 'CANCELLED');
  await move('ORD-0011', 'CANCELLED');
});
afterEach(() => t.cleanup());

describe('GET /api/orders', () => {
  it('lists all orders newest first with summary fields', async () => {
    const res = await request(t.app).get('/api/orders');
    expect(res.status).toBe(200);
    expect(res.body.orders).toHaveLength(12);
    expect(refs(res)[0]).toBe('ORD-0012');
    expect(res.body.orders[0]).toMatchObject({
      reference: 'ORD-0012',
      status: 'PLACED',
      totalPaise: 100,
      productCount: 1,
      unitCount: 1,
      allowedNextStatuses: ['PACKED', 'CANCELLED'],
    });
  });

  it('reports distinct products and total units separately', async () => {
    const b = t.db.prepare("INSERT INTO products (sku, name, price_paise, stock) VALUES ('B', 'Product B', 50, 10)").run();
    const res = await request(t.app)
      .post('/api/orders')
      .send({ items: [{ productId: t.id('A'), quantity: 2 }, { productId: Number(b.lastInsertRowid), quantity: 1 }] });
    const list = await request(t.app).get(`/api/orders?search=${res.body.order.reference}`);
    expect(list.body.orders[0]).toMatchObject({ productCount: 2, unitCount: 3 });
  });

  it('search is a partial match on the reference', async () => {
    expect(refs(await request(t.app).get('/api/orders?search=0001'))).toEqual(['ORD-0001']);
    expect(refs(await request(t.app).get('/api/orders?search=001'))).toEqual(['ORD-0012', 'ORD-0011', 'ORD-0010', 'ORD-0001']);
  });

  it('search is case-insensitive and trims whitespace', async () => {
    expect(refs(await request(t.app).get('/api/orders').query({ search: '  ord-0003 ' }))).toEqual(['ORD-0003']);
  });

  it('treats LIKE wildcards in the search literally', async () => {
    expect(refs(await request(t.app).get('/api/orders').query({ search: '%' }))).toEqual([]);
    expect(refs(await request(t.app).get('/api/orders').query({ search: 'ORD_' }))).toEqual([]);
  });

  it('filters by status', async () => {
    expect(refs(await request(t.app).get('/api/orders?status=CANCELLED'))).toEqual(['ORD-0011', 'ORD-0004']);
    expect(refs(await request(t.app).get('/api/orders?status=SHIPPED'))).toEqual(['ORD-0003']);
    expect(refs(await request(t.app).get('/api/orders?status=PLACED'))).toHaveLength(8);
  });

  it('combines search and status filter', async () => {
    expect(refs(await request(t.app).get('/api/orders?search=001&status=CANCELLED'))).toEqual(['ORD-0011']);
    expect(refs(await request(t.app).get('/api/orders?search=0003&status=PLACED'))).toEqual([]);
  });

  it('empty search/status mean "no filter"', async () => {
    expect(refs(await request(t.app).get('/api/orders?search=&status='))).toHaveLength(12);
  });

  it('returns an empty list when nothing matches', async () => {
    const res = await request(t.app).get('/api/orders?search=XYZ');
    expect(res.status).toBe(200);
    expect(res.body.orders).toEqual([]);
  });
});
