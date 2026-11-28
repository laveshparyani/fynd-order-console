import type { DB } from '../db.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { formatIssues, listOrdersQuerySchema, placeOrderSchema, transitionSchema } from './schemas.js';
import {
  allowedNextStatuses,
  canTransition,
  describeInvalidTransition,
  sourceStatuses,
  statusLabel,
  type OrderStatus,
} from './stateMachine.js';

// ---------------------------------------------------------------------------
// Public shapes (camelCase, money always integer paise)
// ---------------------------------------------------------------------------

export interface OrderItemView {
  productId: number;
  sku: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface OrderEventView {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  at: string;
}

export interface OrderDetail {
  reference: string;
  status: OrderStatus;
  totalPaise: number;
  createdAt: string;
  updatedAt: string;
  allowedNextStatuses: OrderStatus[];
  items: OrderItemView[];
  events: OrderEventView[];
}

export interface OrderSummary {
  reference: string;
  status: OrderStatus;
  totalPaise: number;
  /** Number of distinct products (order lines). */
  productCount: number;
  /** Total quantity across all lines. */
  unitCount: number;
  createdAt: string;
  updatedAt: string;
  allowedNextStatuses: OrderStatus[];
}

export interface UnavailableItem {
  productId: number;
  sku: string;
  name: string;
  requested: number;
  available: number;
}

interface OrderRow {
  id: number;
  reference: string;
  status: OrderStatus;
  total_paise: number;
  created_at: string;
  updated_at: string;
}

const nowIso = () => new Date().toISOString();

export function formatReference(n: number): string {
  return `ORD-${String(n).padStart(4, '0')}`;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

function findOrderRow(db: DB, reference: string): OrderRow | undefined {
  return db
    .prepare(
      'SELECT id, reference, status, total_paise, created_at, updated_at FROM orders WHERE reference = ?',
    )
    .get(reference.trim().toUpperCase()) as OrderRow | undefined;
}

function buildDetail(db: DB, row: OrderRow): OrderDetail {
  const items = db
    .prepare(
      `SELECT oi.product_id, p.sku, p.name, oi.quantity, oi.unit_price_paise
         FROM order_items oi JOIN products p ON p.id = oi.product_id
        WHERE oi.order_id = ?
        ORDER BY p.name COLLATE NOCASE, oi.product_id`,
    )
    .all(row.id) as {
    product_id: number;
    sku: string;
    name: string;
    quantity: number;
    unit_price_paise: number;
  }[];

  const events = db
    .prepare('SELECT from_status, to_status, at FROM order_events WHERE order_id = ? ORDER BY id')
    .all(row.id) as { from_status: OrderStatus | null; to_status: OrderStatus; at: string }[];

  return {
    reference: row.reference,
    status: row.status,
    totalPaise: row.total_paise,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    allowedNextStatuses: allowedNextStatuses(row.status),
    items: items.map((i) => ({
      productId: i.product_id,
      sku: i.sku,
      name: i.name,
      quantity: i.quantity,
      unitPricePaise: i.unit_price_paise,
      lineTotalPaise: i.quantity * i.unit_price_paise,
    })),
    events: events.map((e) => ({ fromStatus: e.from_status, toStatus: e.to_status, at: e.at })),
  };
}

export function getOrder(db: DB, reference: string): OrderDetail {
  const row = findOrderRow(db, reference);
  if (!row) throw notFound('ORDER_NOT_FOUND', `Order ${reference} was not found.`);
  return buildDetail(db, row);
}

/** List orders, newest first. `search` is a partial, case-insensitive match on the reference. */
export function listOrders(db: DB, rawQuery: unknown): OrderSummary[] {
  const parsed = listOrdersQuerySchema.safeParse(rawQuery ?? {});
  if (!parsed.success) {
    throw badRequest('VALIDATION_ERROR', 'Invalid query parameters.', formatIssues(parsed.error));
  }
  const { search, status } = parsed.data;

  const where: string[] = [];
  const params: Record<string, string> = {};
  if (search) {
    // Escape LIKE wildcards so the user's text is matched literally.
    params.search = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push(`o.reference LIKE @search ESCAPE '\\'`); // SQLite LIKE is case-insensitive for ASCII
  }
  if (status) {
    params.status = status;
    where.push('o.status = @status');
  }

  const rows = db
    .prepare(
      `SELECT o.id, o.reference, o.status, o.total_paise, o.created_at, o.updated_at,
              (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) AS product_count,
              (SELECT COALESCE(SUM(quantity), 0) FROM order_items WHERE order_id = o.id) AS unit_count
         FROM orders o
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY o.id DESC`,
    )
    .all(params) as (OrderRow & { product_count: number; unit_count: number })[];

  return rows.map((r) => ({
    reference: r.reference,
    status: r.status,
    totalPaise: r.total_paise,
    productCount: r.product_count,
    unitCount: r.unit_count,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    allowedNextStatuses: allowedNextStatuses(r.status),
  }));
}

// ---------------------------------------------------------------------------
// Place order
// ---------------------------------------------------------------------------

/**
 * Validate, then reserve stock and create the order in ONE immediate transaction.
 *
 * Stock is reserved with a conditional decrement per line:
 *   UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?
 * If any line changes 0 rows we throw, which rolls back the whole transaction:
 * no order row, no item rows, and no stock change survive.
 */
export function placeOrder(db: DB, body: unknown): OrderDetail {
  const parsed = placeOrderSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('VALIDATION_ERROR', 'Invalid order request.', formatIssues(parsed.error));
  }

  // Merge duplicate productIds (first-seen order is preserved).
  const merged = new Map<number, number>();
  for (const { productId, quantity } of parsed.data.items) {
    merged.set(productId, (merged.get(productId) ?? 0) + quantity);
  }
  const lines = [...merged].map(([productId, quantity]) => ({ productId, quantity }));

  const selectProduct = db.prepare('SELECT id, sku, name, price_paise, stock FROM products WHERE id = ?');
  const reserveStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
  const insertOrder = db.prepare(
    `INSERT INTO orders (reference, status, total_paise, created_at, updated_at)
     VALUES (@reference, 'PLACED', @total, @now, @now)`,
  );
  const nextOrderNumber = db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM orders");
  const insertItem = db.prepare(
    'INSERT INTO order_items (order_id, product_id, quantity, unit_price_paise) VALUES (?, ?, ?, ?)',
  );
  const insertEvent = db.prepare(
    'INSERT INTO order_events (order_id, from_status, to_status, at) VALUES (?, ?, ?, ?)',
  );

  const tx = db.transaction(() => {
    // 1. Every product must exist (read inside the transaction so prices are consistent).
    const products = lines.map((l) => ({
      line: l,
      product: selectProduct.get(l.productId) as
        | { id: number; sku: string; name: string; price_paise: number; stock: number }
        | undefined,
    }));
    const missing = products.filter((p) => !p.product).map((p) => p.line.productId);
    if (missing.length > 0) {
      throw badRequest(
        'UNKNOWN_PRODUCT',
        `Unknown product${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`,
        { productIds: missing },
      );
    }

    // 2. Conditionally reserve stock for every line; collect ALL failures so the
    //    409 can list each unavailable item, then throw to roll everything back.
    const unavailable: UnavailableItem[] = [];
    for (const { line, product } of products) {
      const res = reserveStock.run(line.quantity, line.productId, line.quantity);
      if (res.changes === 0) {
        unavailable.push({
          productId: product!.id,
          sku: product!.sku,
          name: product!.name,
          requested: line.quantity,
          available: product!.stock,
        });
      }
    }
    if (unavailable.length > 0) {
      const summary = unavailable
        .map((u) => `${u.name} (requested ${u.requested}, available ${u.available})`)
        .join('; ');
      throw conflict('INSUFFICIENT_STOCK', `Not enough stock for: ${summary}.`, { items: unavailable });
    }

    // 3. Total from DB prices only - the client never sends prices.
    const total = products.reduce((sum, { line, product }) => sum + product!.price_paise * line.quantity, 0);

    const now = nowIso();
    const { n } = nextOrderNumber.get() as { n: number };
    const reference = formatReference(n);
    const orderId = Number(insertOrder.run({ reference, total, now }).lastInsertRowid);
    for (const { line, product } of products) {
      insertItem.run(orderId, line.productId, line.quantity, product!.price_paise);
    }
    insertEvent.run(orderId, null, 'PLACED', now);
    return reference;
  });

  // IMMEDIATE takes the write lock up front, so the reads above can't go stale.
  const reference = tx.immediate();
  return getOrder(db, reference);
}

// ---------------------------------------------------------------------------
// Status transitions
// ---------------------------------------------------------------------------

/**
 * Apply a transition to an order snapshot. The status change is a conditional
 * UPDATE on the status we believe the order is in, so a stale snapshot (e.g. a
 * second staff member clicking at the same moment) changes 0 rows and is rejected
 * instead of being applied twice. Stock is restored on cancel ONLY when our
 * UPDATE actually changed the row - this is what makes it exactly-once.
 *
 * Must be called inside a transaction (see transitionOrder).
 */
export function applyTransition(db: DB, order: Pick<OrderRow, 'id' | 'reference' | 'status'>, to: OrderStatus): void {
  if (!canTransition(order.status, to)) {
    throw conflict('INVALID_TRANSITION', describeInvalidTransition(order.status, to), {
      from: order.status,
      to,
      allowedNextStatuses: allowedNextStatuses(order.status),
    });
  }

  // Two guards in the WHERE clause:
  //  - status = <the status we just validated>  -> a stale snapshot / concurrent change updates 0 rows
  //  - status IN (<legal sources from the map>) -> the DB itself refuses illegal moves, e.g. for a
  //    cancel this is literally `status IN ('PLACED','PACKED')`
  const sources = sourceStatuses(to);
  const now = nowIso();
  const updated = db
    .prepare(
      `UPDATE orders SET status = ?, updated_at = ?
        WHERE id = ? AND status = ? AND status IN (${sources.map(() => '?').join(', ')})`,
    )
    .run(to, now, order.id, order.status, ...sources);

  if (updated.changes !== 1) {
    const current = db.prepare('SELECT status FROM orders WHERE id = ?').get(order.id) as
      | { status: OrderStatus }
      | undefined;
    throw conflict(
      'STATUS_CHANGED',
      `Order ${order.reference} is no longer ${statusLabel(order.status)}` +
        (current ? ` (it is now ${statusLabel(current.status)})` : '') +
        '. Refresh and try again.',
      { expected: order.status, actual: current?.status ?? null, to },
    );
  }

  if (to === 'CANCELLED') {
    const restore = db.prepare(
      `UPDATE products
          SET stock = stock + (SELECT quantity FROM order_items WHERE order_id = @orderId AND product_id = products.id)
        WHERE id IN (SELECT product_id FROM order_items WHERE order_id = @orderId)`,
    );
    restore.run({ orderId: order.id });
  }

  db.prepare('INSERT INTO order_events (order_id, from_status, to_status, at) VALUES (?, ?, ?, ?)').run(
    order.id,
    order.status,
    to,
    now,
  );
}

export function transitionOrder(db: DB, reference: string, body: unknown): OrderDetail {
  const parsed = transitionSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest('VALIDATION_ERROR', 'Invalid transition request.', formatIssues(parsed.error));
  }
  const { to } = parsed.data;

  const tx = db.transaction(() => {
    const row = findOrderRow(db, reference);
    if (!row) throw notFound('ORDER_NOT_FOUND', `Order ${reference} was not found.`);
    applyTransition(db, row, to);
    return row.reference;
  });
  return getOrder(db, tx.immediate());
}
