import { describe, expect, it } from 'vitest';
import { formatPaise } from './format';

describe('formatPaise', () => {
  it('formats integer paise as rupees with Indian digit grouping', () => {
    expect(formatPaise(0)).toBe('₹0.00');
    expect(formatPaise(29950)).toBe('₹299.50');
    expect(formatPaise(179900)).toBe('₹1,799.00');
    expect(formatPaise(12345678)).toBe('₹1,23,456.78');
  });
});
