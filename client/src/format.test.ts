import { describe, expect, it } from 'vitest';
import { formatCounts, formatPaise } from './format';

describe('formatPaise', () => {
  it('formats integer paise as rupees with Indian digit grouping', () => {
    expect(formatPaise(0)).toBe('₹0.00');
    expect(formatPaise(29950)).toBe('₹299.50');
    expect(formatPaise(179900)).toBe('₹1,799.00');
    expect(formatPaise(12345678)).toBe('₹1,23,456.78');
  });
});

describe('formatCounts', () => {
  it('separates distinct products from total units, with correct plurals', () => {
    expect(formatCounts(2, 3)).toBe('2 products · 3 units');
    expect(formatCounts(1, 1)).toBe('1 product · 1 unit');
    expect(formatCounts(1, 5)).toBe('1 product · 5 units');
  });
});
