import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db.js';
import { applyTransition, transitionOrder } from '../src/orders/service.js';
import { ORDER_STATUSES, TRANSITIONS, type OrderStatus } from '../src/orders/stateMachine.js';
import { setupTestDb, type TestContext } from './helpers.js';

let t: TestContext;
beforeEach(() => {
  t = setupTestDb();
});
afterEach(() => t.cleanup());

async function placeOrder(qtyA = 2): Promise<string> {
  const res = await request(t.app).post('/api/orders').send({ items: [{ productId: t.id('A'), quantity: qtyA }] });
  expect(res.status).toBe(201);
  return res.body.order.reference;
}

const move = (ref: string, to: unknown) => request(t.app).post(`/api/orders/${ref}/transitions`).send({ to });

/** Drive a fresh order to `status` along valid transitions. */
async function orderIn(status: OrderStatus): Promise<string> {
  const ref = await placeOrder();
  const path: Record<OrderStatus, OrderStatus[]> = {
    PLACED: [],
    PACKED: ['PACKED'],
    SHIPPED: ['PACKED', 'SHIPPED'],
    CANCELLED: ['CANCELLED'],
  };
  for (const step of path[status]) expect((await move(ref, step)).status).toBe(200);
  return ref;
}

describe('happy path', () => {
  it('PLACED -> PACKED -> SHIPPED records history and exposes allowed actions', async () => {
    const ref = await placeOrder();

    const packed = await move(ref, 'PACKED');
    expect(packed.status).toBe(200);
    expect(packed.body.order.status).toBe('PACKED');
    expect(packed.body.order.allowedNextStatuses).toEqual(['SHIPPED', 'CANCELLED']);

    const shipped = await move(ref, 'SHIPPED');
    expect(shipped.body.order.status).toBe('SHIPPED');
    expect(shipped.body.order.allowedNextStatuses).toEqual([]);
    expect(shipped.body.order.events.map((e: { fromStatus: string | null; toStatus: string }) => [e.fromStatus, e.toStatus])).toEqual([
      [null, 'PLACED'],
      ['PLACED', 'PACKED'],
      ['PACKED', 'SHIPPED'],
    ]);
    expect(t.stock('A')).toBe(3); // shipping does not touch stock
  });

  it('reference lookup is case-insensitive', async () => {
    const ref = await placeOrder();
    const res = await request(t.app).get(`/api/orders/${ref.toLowerCase()}`);
    expect(res.status).toBe(200);
    expect(res.body.order.reference).toBe(ref);
  });
});

describe('cancel restores stock exactly once', () => {
  it('order 2xA, cancel -> A=5; cancel again -> 409, A still 5', async () => {
    const ref = await placeOrder(2);
    expect(t.stock('A')).toBe(3);

    const first = await move(ref, 'CANCELLED');
    expect(first.status).toBe(200);
    expect(first.body.order.status).toBe('CANCELLED');
    expect(first.body.order.allowedNextStatuses).toEqual([]);
    expect(t.stock('A')).toBe(5);

    const second = await move(ref, 'CANCELLED');
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('INVALID_TRANSITION');
    expect(second.body.error.message).toBe('Order is already cancelled.');
    expect(t.stock('A')).toBe(5);

    const events = (await request(t.app).get(`/api/orders/${ref}`)).body.order.events;
    expect(events.filter((e: { toStatus: string }) => e.toStatus === 'CANCELLED')).toHaveLength(1);
  });

  it('cancelling a PACKED order also restores stock, for every line', async () => {
    const res = await request(t.app)
      .post('/api/orders')
      .send({ items: [{ productId: t.id('A'), quantity: 3 }, { productId: t.id('C'), quantity: 2 }] });
    const ref = res.body.order.reference;
    await move(ref, 'PACKED');
    expect([t.stock('A'), t.stock('C')]).toEqual([2, 0]);

    expect((await move(ref, 'CANCELLED')).status).toBe(200);
    expect([t.stock('A'), t.stock('C')]).toEqual([5, 2]);
  });

  it('only restores the cancelled order\'s quantities, not other orders\'', async () => {
    const keep = await placeOrder(1);
    const cancel = await placeOrder(2);
    expect(t.stock('A')).toBe(2);
    await move(cancel, 'CANCELLED');
    expect(t.stock('A')).toBe(4);
    expect((await request(t.app).get(`/api/orders/${keep}`)).body.order.status).toBe('PLACED');
  });

  it('two simultaneous cancel requests: one succeeds, one gets 409, stock restored once', async () => {
    const ref = await placeOrder(2);
    const [r1, r2] = await Promise.all([move(ref, 'CANCELLED'), move(ref, 'CANCELLED')]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect(t.stock('A')).toBe(5);
  });

  it('two separate DB connections (e.g. two server processes) cannot both cancel', async () => {
    const ref = await placeOrder(2);
    const other = openDb(t.file);
    try {
      transitionOrder(other, ref, { to: 'CANCELLED' });
      expect(() => transitionOrder(t.db, ref, { to: 'CANCELLED' })).toThrow('Order is already cancelled.');
    } finally {
      other.close();
    }
    expect(t.stock('A')).toBe(5);
  });

  it('a stale snapshot is rejected by the conditional UPDATE and does not restore stock again', async () => {
    const ref = await placeOrder(2);
    // Staff member 1 loads the order while it is PLACED...
    const stale = t.db.prepare('SELECT id, reference, status FROM orders WHERE reference = ?').get(ref) as {
      id: number;
      reference: string;
      status: OrderStatus;
    };
    // ...staff member 2 cancels it first...
    transitionOrder(t.db, ref, { to: 'CANCELLED' });
    expect(t.stock('A')).toBe(5);

    // ...then staff member 1's cancel is applied against the stale "PLACED" snapshot.
    const attempt = t.db.transaction(() => applyTransition(t.db, stale, 'CANCELLED'));
    expect(() => attempt.immediate()).toThrow(
      expect.objectContaining({
        status: 409,
        code: 'STATUS_CHANGED',
        message: `Order ${ref} is no longer placed (it is now cancelled). Refresh and try again.`,
      }),
    );
    expect(t.stock('A')).toBe(5);
    const { n } = t.db
      .prepare("SELECT COUNT(*) AS n FROM order_events WHERE to_status = 'CANCELLED'")
      .get() as { n: number };
    expect(n).toBe(1);
  });

  it('a stale PACKED click after someone else already packed is rejected', async () => {
    const ref = await placeOrder(1);
    const stale = t.db.prepare('SELECT id, reference, status FROM orders WHERE reference = ?').get(ref) as {
      id: number;
      reference: string;
      status: OrderStatus;
    };
    transitionOrder(t.db, ref, { to: 'PACKED' });
    const attempt = t.db.transaction(() => applyTransition(t.db, stale, 'PACKED'));
    expect(() => attempt.immediate()).toThrow(expect.objectContaining({ code: 'STATUS_CHANGED' }));
    const events = (await request(t.app).get(`/api/orders/${ref}`)).body.order.events;
    expect(events).toHaveLength(2);
  });
});

describe('invalid transitions are rejected with 409', () => {
  it.each([
    ['PLACED', 'SHIPPED'],
    ['SHIPPED', 'CANCELLED'],
    ['CANCELLED', 'PACKED'],
  ] as const)('%s -> %s', async (from, to) => {
    const ref = await orderIn(from);
    const stockBefore = t.stock('A');
    const res = await move(ref, to);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
    expect(res.body.error.message).toContain(from.toLowerCase());
    expect(res.body.error.message).not.toMatch(/PLACED|PACKED|SHIPPED|CANCELLED/);
    expect(res.body.error.details).toMatchObject({ from, to });
    expect(t.stock('A')).toBe(stockBefore);
    expect((await request(t.app).get(`/api/orders/${ref}`)).body.order.status).toBe(from);
  });

  // Exhaustive: every pair not in the transitions map must be rejected, every pair in it accepted.
  const pairs = ORDER_STATUSES.flatMap((from) => ORDER_STATUSES.map((to) => [from, to] as const));
  it.each(pairs)('matrix: %s -> %s follows the transitions map', async (from, to) => {
    const ref = await orderIn(from);
    const res = await move(ref, to);
    const allowed = TRANSITIONS[from].includes(to);
    expect(res.status).toBe(allowed ? 200 : 409);
  });

  it('gives a clear message for same -> same and for final statuses', async () => {
    const ref = await placeOrder();
    expect((await move(ref, 'PLACED')).body.error.message).toBe('Order is already placed.');
    await move(ref, 'PACKED');
    await move(ref, 'SHIPPED');
    expect((await move(ref, 'PACKED')).body.error.message).toBe(
      'A shipped order cannot be changed to packed. Shipped is a final status.',
    );
  });
});

describe('transition request validation', () => {
  it('unknown target status -> 400', async () => {
    const ref = await placeOrder();
    for (const to of ['DELIVERED', 'placed', '', 42, null]) {
      const res = await move(ref, to);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('missing body -> 400', async () => {
    const ref = await placeOrder();
    const res = await request(t.app).post(`/api/orders/${ref}/transitions`);
    expect(res.status).toBe(400);
  });

  it('unknown order -> 404', async () => {
    const res = await move('ORD-9999', 'PACKED');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ORDER_NOT_FOUND');
  });
});
