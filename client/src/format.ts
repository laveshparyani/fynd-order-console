import type { OrderStatus } from './types';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 });

/** Integer paise -> "₹1,23,456.78". Formatting only happens here, in the UI. */
export function formatPaise(paise: number): string {
  return inr.format(paise / 100);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "2 products · 3 units": distinct products vs total quantity, never an ambiguous "items". */
export function formatCounts(productCount: number, unitCount: number): string {
  return `${plural(productCount, 'product')} · ${plural(unitCount, 'unit')}`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PLACED: 'Placed',
  PACKED: 'Packed',
  SHIPPED: 'Shipped',
  CANCELLED: 'Cancelled',
};

/** Button label for moving an order INTO a status. */
export const ACTION_LABEL: Record<OrderStatus, string> = {
  PLACED: 'Mark as placed',
  PACKED: 'Mark as packed',
  SHIPPED: 'Mark as shipped',
  CANCELLED: 'Cancel order',
};
