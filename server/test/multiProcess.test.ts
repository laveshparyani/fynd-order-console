import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setupTestDb, type TestContext } from './helpers.js';

/**
 * True parallelism: N separate OS processes, each with its own SQLite connection,
 * hit the same database file at the same instant. This is stronger than in-process
 * tests (where Express handles requests one after another).
 */
const run = promisify(execFile);
const worker = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'raceWorker.ts');
const WORKERS = 8;

interface Outcome {
  ok: boolean;
  reference?: string;
  status?: number;
  code?: string;
}

async function race(args: string[]): Promise<Outcome[]> {
  const startAt = String(Date.now() + 2500); // leave time for every process to boot
  const results = await Promise.all(
    Array.from({ length: WORKERS }, () =>
      run(process.execPath, ['--import', 'tsx', worker, t.file, startAt, ...args], { timeout: 20_000 }),
    ),
  );
  return results.map((r) => JSON.parse(r.stdout.trim()) as Outcome);
}

let t: TestContext;
beforeEach(() => {
  t = setupTestDb();
});
afterEach(() => t.cleanup());

describe('multi-process races on the same database file', () => {
  it(`${WORKERS} processes cancel the same order at once: exactly one wins, stock restored once`, async () => {
    const placed = await request(t.app).post('/api/orders').send({ items: [{ productId: t.id('A'), quantity: 2 }] });
    expect(t.stock('A')).toBe(3);

    const outcomes = await race(['cancel', placed.body.order.reference]);

    expect(outcomes.filter((o) => o.ok)).toHaveLength(1);
    for (const o of outcomes.filter((o) => !o.ok)) {
      expect(o.status).toBe(409);
      expect(['INVALID_TRANSITION', 'STATUS_CHANGED']).toContain(o.code);
    }
    expect(t.stock('A')).toBe(5); // not 5 + 2*7
    const { n } = t.db.prepare("SELECT COUNT(*) AS n FROM order_events WHERE to_status = 'CANCELLED'").get() as { n: number };
    expect(n).toBe(1);
  }, 30_000);

  it(`${WORKERS} processes each buy 1 of the last 2 units: exactly 2 orders, stock 0, never negative`, async () => {
    const outcomes = await race(['order', String(t.id('C')), '1']);

    const winners = outcomes.filter((o) => o.ok);
    expect(winners).toHaveLength(2);
    expect(new Set(winners.map((w) => w.reference)).size).toBe(2); // unique references
    for (const o of outcomes.filter((o) => !o.ok)) {
      expect(o).toMatchObject({ status: 409, code: 'INSUFFICIENT_STOCK' });
    }
    expect(t.stock('C')).toBe(0);
    expect(t.orderCount()).toBe(2);
  }, 30_000);
});
