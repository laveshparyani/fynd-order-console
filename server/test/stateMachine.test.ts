import { describe, expect, it } from 'vitest';
import {
  ORDER_STATUSES,
  TRANSITIONS,
  allowedNextStatuses,
  canTransition,
  describeInvalidTransition,
  isOrderStatus,
  sourceStatuses,
} from '../src/orders/stateMachine.js';

describe('order state machine', () => {
  it('defines exactly the allowed transitions', () => {
    expect(TRANSITIONS).toEqual({
      PLACED: ['PACKED', 'CANCELLED'],
      PACKED: ['SHIPPED', 'CANCELLED'],
      SHIPPED: [],
      CANCELLED: [],
    });
  });

  it('allows exactly 4 of the 16 possible pairs', () => {
    const allowed = ORDER_STATUSES.flatMap((f) => ORDER_STATUSES.filter((t) => canTransition(f, t)).map((t) => `${f}->${t}`));
    expect(allowed.sort()).toEqual(['PACKED->CANCELLED', 'PACKED->SHIPPED', 'PLACED->CANCELLED', 'PLACED->PACKED']);
  });

  it('never allows same -> same', () => {
    for (const s of ORDER_STATUSES) expect(canTransition(s, s)).toBe(false);
  });

  it('allowedNextStatuses returns a copy (map cannot be mutated through it)', () => {
    const next = allowedNextStatuses('PLACED');
    next.push('SHIPPED');
    expect(allowedNextStatuses('PLACED')).toEqual(['PACKED', 'CANCELLED']);
    expect(Object.isFrozen(TRANSITIONS)).toBe(true);
  });

  it('describes why a transition is invalid', () => {
    expect(describeInvalidTransition('PLACED', 'SHIPPED')).toBe(
      'A placed order cannot be changed to shipped. It can only be changed to packed or cancelled.',
    );
    expect(describeInvalidTransition('CANCELLED', 'PACKED')).toBe(
      'A cancelled order cannot be changed to packed. Cancelled is a final status.',
    );
    expect(describeInvalidTransition('PACKED', 'PACKED')).toBe('Order is already packed.');
  });

  it('messages never contain raw enum values', () => {
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUSES) {
        if (canTransition(from, to)) continue;
        expect(describeInvalidTransition(from, to)).not.toMatch(/PLACED|PACKED|SHIPPED|CANCELLED/);
      }
    }
  });

  it('sourceStatuses is derived from the map (CANCELLED <- PLACED, PACKED)', () => {
    expect(sourceStatuses('CANCELLED')).toEqual(['PLACED', 'PACKED']);
    expect(sourceStatuses('PACKED')).toEqual(['PLACED']);
    expect(sourceStatuses('SHIPPED')).toEqual(['PACKED']);
    expect(sourceStatuses('PLACED')).toEqual([]);
  });

  it('isOrderStatus guards input', () => {
    expect(isOrderStatus('PLACED')).toBe(true);
    expect(isOrderStatus('placed')).toBe(false);
    expect(isOrderStatus(1)).toBe(false);
  });
});
