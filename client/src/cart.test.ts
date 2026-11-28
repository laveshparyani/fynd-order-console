import { describe, expect, it } from 'vitest';
import {
  addToCart,
  cartTotalPaise,
  fitCartToStock,
  overStockLines,
  quantityInCart,
  removeFromCart,
  setQuantity,
  toOrderItems,
  type Cart,
} from './cart';
import type { Product } from './types';

const A: Product = { id: 1, sku: 'A', name: 'A', pricePaise: 10000, stock: 5 };
const B: Product = { id: 2, sku: 'B', name: 'B', pricePaise: 25050, stock: 0 };
const C: Product = { id: 3, sku: 'C', name: 'C', pricePaise: 999, stock: 2 };
const products = [A, B, C];

describe('cart logic', () => {
  it('adds one unit at a time and caps at stock', () => {
    let cart: Cart = [];
    cart = addToCart(cart, C);
    cart = addToCart(cart, C);
    cart = addToCart(cart, C); // ignored - only 2 in stock
    expect(cart).toEqual([{ productId: 3, quantity: 2 }]);
  });

  it('never adds an out-of-stock product', () => {
    expect(addToCart([], B)).toEqual([]);
  });

  it('setQuantity clamps to [1, stock] and truncates decimals', () => {
    const cart: Cart = [{ productId: 1, quantity: 1 }];
    expect(quantityInCart(setQuantity(cart, A, 99), 1)).toBe(5);
    expect(quantityInCart(setQuantity(cart, A, 0), 1)).toBe(1);
    expect(quantityInCart(setQuantity(cart, A, -3), 1)).toBe(1);
    expect(quantityInCart(setQuantity(cart, A, 2.7), 1)).toBe(2);
  });

  it('setQuantity ignores NaN (e.g. an emptied number input) and unknown lines', () => {
    const cart: Cart = [{ productId: 1, quantity: 3 }];
    expect(setQuantity(cart, A, Number.NaN)).toBe(cart);
    expect(setQuantity(cart, C, 1)).toBe(cart);
  });

  it('removes lines', () => {
    expect(removeFromCart([{ productId: 1, quantity: 1 }, { productId: 3, quantity: 1 }], 1)).toEqual([
      { productId: 3, quantity: 1 },
    ]);
  });

  it('computes a live total in paise', () => {
    expect(cartTotalPaise([{ productId: 1, quantity: 2 }, { productId: 3, quantity: 1 }], products)).toBe(20999);
    expect(cartTotalPaise([], products)).toBe(0);
  });

  it('flags and fixes lines that exceed refreshed stock', () => {
    const cart: Cart = [
      { productId: 1, quantity: 3 },
      { productId: 2, quantity: 1 },
      { productId: 3, quantity: 2 },
    ];
    const refreshed = [{ ...A, stock: 2 }, B, C];
    expect(overStockLines(cart, refreshed).map((l) => l.productId)).toEqual([1, 2]);
    expect(fitCartToStock(cart, refreshed)).toEqual([
      { productId: 1, quantity: 2 },
      { productId: 3, quantity: 2 },
    ]);
  });

  it('builds the order payload with only productId and quantity', () => {
    expect(toOrderItems([{ productId: 1, quantity: 2 }])).toEqual([{ productId: 1, quantity: 2 }]);
  });
});
