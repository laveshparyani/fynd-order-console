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

/** Status as it should read in a sentence shown to people: CANCELLED -> "cancelled". */
export function statusLabel(status: OrderStatus): string {
  return status.toLowerCase();
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Human-readable reason a transition is not allowed (used in 409 messages).
 * Messages never contain raw enum values; machine-readable values stay in `details`.
 */
export function describeInvalidTransition(from: OrderStatus, to: OrderStatus): string {
  const f = statusLabel(from);
  const t = statusLabel(to);
  if (from === to) return `Order is already ${f}.`;
  const allowed = TRANSITIONS[from];
  if (allowed.length === 0) {
    return `A ${f} order cannot be changed to ${t}. ${capitalise(f)} is a final status.`;
  }
  return `A ${f} order cannot be changed to ${t}. It can only be changed to ${allowed.map(statusLabel).join(' or ')}.`;
}
