import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setupTestDb, type TestContext } from './helpers.js';

let t: TestContext;
beforeEach(() => {
  t = setupTestDb();
});
afterEach(() => t.cleanup());

const post = (body: unknown) => request(t.app).post('/api/orders').send(body as object);

function expectNoSideEffects() {
  expect(t.orderCount()).toBe(0);
  expect(t.stock('A')).toBe(5);
}

describe('POST /api/orders validation (400)', () => {
  it('rejects an empty items array', async () => {
    const res = await post({ items: [] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(res.body.error.details).toEqual([{ path: 'items', message: 'Order must contain at least one item' }]);
    expectNoSideEffects();
  });

  it.each([
    ['missing items', {}],
    ['items is not an array', { items: 'A' }],
    ['body is an array', [{ productId: 1, quantity: 1 }]],
  ])('rejects %s', async (_label, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expectNoSideEffects();
  });

  it.each([
    ['zero', 0],
    ['negative', -1],
    ['decimal', 1.5],
    ['string', '2'],
    ['null', null],
    ['huge', 1_000_000],
  ])('rejects a %s quantity', async (_label, quantity) => {
    const res = await post({ items: [{ productId: t.id('A'), quantity }] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].path).toBe('items.0.quantity');
    expectNoSideEffects();
  });

  it('rejects a missing quantity', async () => {
    const res = await post({ items: [{ productId: t.id('A') }] });
    expect(res.status).toBe(400);
    expectNoSideEffects();
  });

  it.each([
    ['decimal', 1.5],
    ['string', '1'],
    ['zero', 0],
  ])('rejects a %s productId', async (_label, productId) => {
    const res = await post({ items: [{ productId, quantity: 1 }] });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('items.0.productId');
    expectNoSideEffects();
  });

  it('rejects unknown products, listing every unknown id, and changes nothing', async () => {
    const res = await post({
      items: [
        { productId: t.id('A'), quantity: 1 },
        { productId: 9999, quantity: 1 },
        { productId: 8888, quantity: 1 },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UNKNOWN_PRODUCT');
    expect(res.body.error.details).toEqual({ productIds: [9999, 8888] });
    expectNoSideEffects();
  });

  it('reports every invalid line at once', async () => {
    const res = await post({ items: [{ productId: t.id('A'), quantity: 0 }, { productId: t.id('C'), quantity: -2 }] });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { path: string }) => d.path)).toEqual(['items.0.quantity', 'items.1.quantity']);
  });

  it('rejects malformed JSON with the standard error shape', async () => {
    const res = await request(t.app).post('/api/orders').set('Content-Type', 'application/json').send('{"items": [');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON.' } });
  });
});

describe('error shape for other routes', () => {
  it('unknown order -> 404', async () => {
    const res = await request(t.app).get('/api/orders/ORD-0404');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'ORDER_NOT_FOUND', message: 'Order ORD-0404 was not found.' } });
  });

  it('unknown API route -> 404 JSON', async () => {
    const res = await request(t.app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('invalid status filter -> 400', async () => {
    const res = await request(t.app).get('/api/orders?status=DELIVERED');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('robustness', () => {
  it('oversized bodies -> 413 with the standard error shape', async () => {
    const items = Array.from({ length: 5000 }, () => ({ productId: t.id('A'), quantity: 1, note: 'x'.repeat(20) }));
    const res = await post({ items });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expectNoSideEffects();
  });

  it('too many lines -> 400', async () => {
    const items = Array.from({ length: 101 }, (_, i) => ({ productId: i + 1, quantity: 1 }));
    const res = await post({ items });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('unexpected failures -> 500 INTERNAL_ERROR without leaking internals', async () => {
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (e: unknown) => errors.push(e); // keep test output clean
    try {
      t.db.close(); // simulate the database becoming unavailable
      const res = await request(t.app).get('/api/products');
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on the server.' } });
      expect(errors).toHaveLength(1); // but it IS logged server-side
    } finally {
      console.error = original;
    }
  });
});
