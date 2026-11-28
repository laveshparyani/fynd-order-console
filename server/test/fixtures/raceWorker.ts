/**
 * Child process used by multiProcess.test.ts. Each worker opens its OWN connection to the
 * same SQLite file (like a separate server instance), waits for a shared start time so all
 * workers fire together, performs one action through the real service layer and prints the
 * outcome as JSON.
 *
 * usage: raceWorker.ts <dbFile> <startAtMs> cancel <reference>
 *        raceWorker.ts <dbFile> <startAtMs> order <productId> <quantity>
 */
import { openDb } from '../../src/db.js';
import { AppError } from '../../src/errors.js';
import { placeOrder, transitionOrder } from '../../src/orders/service.js';

const [dbFile, startAt, action, a, b] = process.argv.slice(2);
const db = openDb(dbFile);

while (Date.now() < Number(startAt)) {
  // spin until the shared start time so the workers really overlap
}

try {
  const order =
    action === 'cancel'
      ? transitionOrder(db, String(a), { to: 'CANCELLED' })
      : placeOrder(db, { items: [{ productId: Number(a), quantity: Number(b) }] });
  console.log(JSON.stringify({ ok: true, reference: order.reference }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, status: e instanceof AppError ? e.status : 500, code: e instanceof AppError ? e.code : String(e) }));
} finally {
  db.close();
}
