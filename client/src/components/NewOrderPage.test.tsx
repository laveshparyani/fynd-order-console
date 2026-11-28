import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from '../App';
import { callsTo, deferred, fakeApi } from '../test/fakeApi';
import type { Product } from '../types';

const catalogue = (): Product[] => [
  { id: 1, sku: 'A', name: 'Product A', pricePaise: 10000, stock: 5 },
  { id: 2, sku: 'B', name: 'Product B', pricePaise: 25050, stock: 0 },
  { id: 3, sku: 'C', name: 'Product C', pricePaise: 999, stock: 2 },
];

const order = (reference = 'ORD-0001') => ({
  reference,
  status: 'PLACED',
  totalPaise: 20000,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  allowedNextStatuses: ['PACKED', 'CANCELLED'],
  items: [{ productId: 1, sku: 'A', name: 'Product A', quantity: 2, unitPricePaise: 10000, lineTotalPaise: 20000 }],
  events: [{ fromStatus: null, toStatus: 'PLACED', at: '2026-01-01T00:00:00.000Z' }],
});

const baseRoutes = (products = catalogue()) => ({
  'GET /api/products': () => ({ body: { products } }),
  'GET /api/orders': () => ({ body: { orders: [] } }),
});

const addButton = (name: string) => screen.getByRole('button', { name: `Add ${name} to cart` });

describe('New Order tab', () => {
  it('shows a loading state, then the catalogue with out-of-stock items disabled', async () => {
    fakeApi(baseRoutes());
    render(<App />);
    expect(screen.getByText('Loading products…')).toBeTruthy();
    await screen.findByText('Product A');
    expect((addButton('Product B') as HTMLButtonElement).disabled).toBe(true);
    expect(within(screen.getByTestId('product-B')).getByText('Out of stock')).toBeTruthy();
    expect((addButton('Product A') as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows an error state with retry when products fail to load', async () => {
    let fail = true;
    fakeApi({
      ...baseRoutes(),
      'GET /api/products': () =>
        fail
          ? { status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'Database unavailable' } } }
          : { body: { products: catalogue() } },
    });
    render(<App />);
    expect(await screen.findByText('Database unavailable')).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Product A')).toBeTruthy();
  });

  it('caps quantity at available stock and keeps a live total', async () => {
    fakeApi(baseRoutes());
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Product C');

    await user.click(addButton('Product C'));
    await user.click(addButton('Product C'));
    expect((addButton('Product C') as HTMLButtonElement).disabled).toBe(true); // 2 of 2 in cart
    expect(screen.getByTestId('cart-total').textContent).toBe('₹19.98');

    await user.click(addButton('Product A'));
    const qty = screen.getByLabelText('Quantity of Product A') as HTMLInputElement;
    await user.clear(qty);
    await user.type(qty, '9');
    expect(qty.value).toBe('5'); // clamped to stock
    expect(screen.getByTestId('cart-total').textContent).toBe('₹519.98');

    await user.click(screen.getByRole('button', { name: 'Remove Product C' }));
    expect(screen.getByTestId('cart-total').textContent).toBe('₹500.00');
  });

  it('disables submit while the order is in flight and never double-submits', async () => {
    const pending = deferred<{ status: number; body: unknown }>();
    const mock = fakeApi({ ...baseRoutes(), 'POST /api/orders': () => pending.promise });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Product A');
    await user.click(addButton('Product A'));

    const submit = screen.getByRole('button', { name: 'Place order' });
    await user.dblClick(submit);
    await user.click(submit);

    const busy = screen.getByRole('button', { name: 'Placing order…' }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(callsTo(mock, 'POST /api/orders')).toHaveLength(1);

    pending.resolve({ status: 201, body: { order: order() } });
    expect(await screen.findByTestId('placed-reference')).toBeTruthy();
    expect(callsTo(mock, 'POST /api/orders')).toHaveLength(1);
  });

  it('on success shows the reference, clears the cart and refreshes stock', async () => {
    let products = catalogue();
    const mock = fakeApi({
      'GET /api/products': () => ({ body: { products } }),
      'GET /api/orders': () => ({ body: { orders: [] } }),
      'POST /api/orders': (body) => {
        expect(body).toEqual({ items: [{ productId: 1, quantity: 2 }] }); // no prices sent
        products = products.map((p) => (p.id === 1 ? { ...p, stock: 3 } : p));
        return { status: 201, body: { order: order('ORD-0042') } };
      },
    });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Product A');
    await user.click(addButton('Product A'));
    await user.click(addButton('Product A'));
    await user.click(screen.getByRole('button', { name: 'Place order' }));

    expect((await screen.findByTestId('placed-reference')).textContent).toBe('ORD-0042');
    expect(screen.getByText(/1 product · 2 units/)).toBeTruthy();
    expect(screen.getByText('Your cart is empty')).toBeTruthy();
    await waitFor(() => expect(within(screen.getByTestId('product-A')).getByText('Only 3 left')).toBeTruthy());
    expect(callsTo(mock, 'GET /api/products').length).toBeGreaterThanOrEqual(2);
  });

  it('on 409 shows every failed item with requested/available and keeps the cart', async () => {
    let products = catalogue();
    fakeApi({
      'GET /api/products': () => ({ body: { products } }),
      'GET /api/orders': () => ({ body: { orders: [] } }),
      'POST /api/orders': () => {
        products = products.map((p) => (p.id === 3 ? { ...p, stock: 1 } : p)); // someone else bought one
        return {
          status: 409,
          body: {
            error: {
              code: 'INSUFFICIENT_STOCK',
              message: 'Not enough stock',
              details: { items: [{ productId: 3, sku: 'C', name: 'Product C', requested: 2, available: 1 }] },
            },
          },
        };
      },
    });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Product A');
    await user.click(addButton('Product A'));
    await user.click(addButton('Product C'));
    await user.click(addButton('Product C'));
    await user.click(screen.getByRole('button', { name: 'Place order' }));

    const alert = await screen.findByText(/some items are not available/);
    const box = alert.closest('.alert') as HTMLElement;
    expect(box.textContent).toContain('Product C: you asked for 2, only 1 available.');
    // Cart is kept intact
    expect(screen.getByTestId('cart-line-A')).toBeTruthy();
    expect((screen.getByLabelText('Quantity of Product C') as HTMLInputElement).value).toBe('2');
    // After stock refresh the over-stock line blocks submit until fixed
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Place order' }) as HTMLButtonElement).disabled).toBe(true),
    );
    await user.click(screen.getByRole('button', { name: 'Adjust cart to available stock' }));
    expect((screen.getByLabelText('Quantity of Product C') as HTMLInputElement).value).toBe('1');
    expect((screen.getByRole('button', { name: 'Place order' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
