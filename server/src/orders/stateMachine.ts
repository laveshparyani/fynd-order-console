export const ORDER_STATUSES = ['PLACED', 'PACKED', 'SHIPPED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * The single source of truth for the order lifecycle.
 *
 *   PLACED ──► PACKED ──► SHIPPED
 *     │          │
 *     └────┬─────┘
 *          ▼
 *      CANCELLED
 *
 * Anything not listed here (skips, going backwards, leaving a final status,
 * or "moving" to the same status) is rejected.
 */
export const TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = Object.freeze({
  PLACED: ['PACKED', 'CANCELLED'],
  PACKED: ['SHIPPED', 'CANCELLED'],
  SHIPPED: [],
  CANCELLED: [],
});

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (ORDER_STATUSES as readonly string[]).includes(value);
}

export function allowedNextStatuses(from: OrderStatus): OrderStatus[] {
  return [...TRANSITIONS[from]];
}

/** Statuses an order may be in for a move to `to` to be legal, e.g. CANCELLED <- PLACED, PACKED. */
export function sourceStatuses(to: OrderStatus): OrderStatus[] {
  return ORDER_STATUSES.filter((from) => TRANSITIONS[from].includes(to));
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Human-readable reason a transition is not allowed (used in 409 responses). */
export function describeInvalidTransition(from: OrderStatus, to: OrderStatus): string {
  if (from === to) return `Order is already ${from}.`;
  const allowed = TRANSITIONS[from];
  if (allowed.length === 0) {
    return `Cannot change status from ${from} to ${to}: ${from} is a final status.`;
  }
  return `Cannot change status from ${from} to ${to}. Allowed next status: ${allowed.join(' or ')}.`;
}
