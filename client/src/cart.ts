import type { Product } from './types';

/** Pure cart logic, kept out of components so it is easy to unit test. */
export interface CartLine {
  productId: number;
  quantity: number;
}
export type Cart = CartLine[];

const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);

export function quantityInCart(cart: Cart, productId: number): number {
  return cart.find((l) => l.productId === productId)?.quantity ?? 0;
}

/** Add one unit, never exceeding known stock. Out-of-stock products are ignored. */
export function addToCart(cart: Cart, product: Product): Cart {
  if (product.stock <= 0) return cart;
  const current = quantityInCart(cart, product.id);
  if (current === 0) return [...cart, { productId: product.id, quantity: 1 }];
  if (current >= product.stock) return cart;
  return cart.map((l) => (l.productId === product.id ? { ...l, quantity: current + 1 } : l));
}

/** Set a line's quantity, coerced to a whole number in [1, stock]. Invalid input leaves the cart unchanged. */
export function setQuantity(cart: Cart, product: Product, quantity: number): Cart {
  if (!Number.isFinite(quantity)) return cart;
  if (!cart.some((l) => l.productId === product.id)) return cart;
  const next = clamp(Math.trunc(quantity), 1, Math.max(product.stock, 1));
  return cart.map((l) => (l.productId === product.id ? { ...l, quantity: next } : l));
}

export function removeFromCart(cart: Cart, productId: number): Cart {
  return cart.filter((l) => l.productId !== productId);
}

/** Indicative total from catalogue prices. The server recomputes the real total. */
export function cartTotalPaise(cart: Cart, products: Product[]): number {
  const byId = new Map(products.map((p) => [p.id, p]));
  return cart.reduce((sum, l) => sum + (byId.get(l.productId)?.pricePaise ?? 0) * l.quantity, 0);
}

/** Lines whose quantity is above the latest known stock (e.g. after someone else ordered). */
export function overStockLines(cart: Cart, products: Product[]): CartLine[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  return cart.filter((l) => {
    const p = byId.get(l.productId);
    return !p || l.quantity > p.stock;
  });
}

export function toOrderItems(cart: Cart): { productId: number; quantity: number }[] {
  return cart.map(({ productId, quantity }) => ({ productId, quantity }));
}

/** Shrink every line to what is actually available; drop lines with no stock left. */
export function fitCartToStock(cart: Cart, products: Product[]): Cart {
  const byId = new Map(products.map((p) => [p.id, p]));
  return cart.flatMap((l) => {
    const stock = byId.get(l.productId)?.stock ?? 0;
    if (stock <= 0) return [];
    return [{ ...l, quantity: Math.min(l.quantity, stock) }];
  });
}
