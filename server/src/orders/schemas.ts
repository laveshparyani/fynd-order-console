import { z } from 'zod';
import { ORDER_STATUSES } from './stateMachine.js';

/** Upper bound per line: keeps arithmetic far away from integer overflow. */
export const MAX_QUANTITY_PER_LINE = 10_000;
export const MAX_LINES = 100;

export const placeOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z
          .number({ error: 'productId must be a number' })
          .int('productId must be an integer')
          .positive('productId must be positive'),
        quantity: z
          .number({ error: 'quantity must be a number' })
          .int('quantity must be a whole number')
          .positive('quantity must be at least 1')
          .max(MAX_QUANTITY_PER_LINE, `quantity cannot exceed ${MAX_QUANTITY_PER_LINE}`),
      }),
      { error: 'items must be an array' },
    )
    .min(1, 'Order must contain at least one item')
    .max(MAX_LINES, `Order cannot contain more than ${MAX_LINES} lines`),
});
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;

export const transitionSchema = z.object({
  to: z.enum(ORDER_STATUSES, {
    error: `to must be one of ${ORDER_STATUSES.join(', ')}`,
  }),
});

export const listOrdersQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(50, 'search is too long')
    .optional()
    .transform((v) => (v ? v : undefined)),
  status: z
    .union([z.literal(''), z.enum(ORDER_STATUSES)], {
      error: `status must be one of ${ORDER_STATUSES.join(', ')}`,
    })
    .optional()
    .transform((v) => (v ? v : undefined)),
});

/** Flatten zod issues into a stable, client-friendly list. */
export function formatIssues(error: z.ZodError): { path: string; message: string }[] {
  return error.issues.map((i) => ({ path: i.path.join('.') || '(root)', message: i.message }));
}
