import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from '../App';
import { callsTo, fakeApi } from '../test/fakeApi';
import type { OrderDetail, OrderStatus } from '../types';

const NEXT: Record<OrderStatus, OrderStatus[]> = {
  PLACED: ['PACKED', 'CANCELLED'],
  PACKED: ['SHIPPED', 'CANCELLED'],
  SHIPPED: [],
  CANCELLED: [],
};

function detail(status: OrderStatus, reference = 'ORD-0001'): OrderDetail {
  return {
    reference,
    status,
    totalPaise: 20999,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    allowedNextStatuses: NEXT[status],
    items: [
      { productId: 1, sku: 'A', name: 'Product A', quantity: 2, unitPricePaise: 10000, lineTotalPaise: 20000 },
      { productId: 3, sku: 'C', name: 'Product C', quantity: 1, unitPricePaise: 999, lineTotalPaise: 999 },
    ],
    events: [{ fromStatus: null, toStatus: 'PLACED', at: '2026-01-01T00:00:00.000Z' }],
  };
}

function setup(initial: OrderStatus, transition?: (to: OrderStatus) => { status?: number; body: unknown }) {
  let current = detail(initial);
  const mock = fakeApi({
    'GET /api/products': () => ({ body: { products: [] } }),
    'GET /api/orders': (_b, url) => {
      const status = url.searchParams.get('status');
      const search = url.searchParams.get('search')?.toUpperCase() ?? '';
      const all = [current, { ...detail('SHIPPED', 'ORD-0002') }];
      const orders = all
        .filter((o) => (!status || o.status === status) && o.reference.includes(search))
        .map((o) => ({ ...o, productCount: o.items.length, unitCount: o.items.reduce((n, i) => n + i.quantity, 0) }));
      return { body: { orders } };
    },
    'GET /api/orders/ORD-0001': () => ({ body: { order: current } }),
    'POST /api/orders/ORD-0001/transitions': (body) => {
      const to = (body as { to: OrderStatus }).to;
      if (transition) return transition(to);
      current = { ...current, status: to, allowedNextStatuses: NEXT[to] };
      return { body: { order: current } };
    },
  });
  return { mock, setCurrent: (o: OrderDetail) => (current = o) };
}

async function openOrder(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(screen.getByRole('tab', { name: 'Orders' }));
  await user.click(await screen.findByRole('button', { name: /ORD-0001/ }));
  await screen.findByRole('heading', { name: 'ORD-0001' });
}

describe('Orders tab', () => {
  it('lists orders with status badges and shows item details and totals', async () => {
    setup('PLACED');
    const user = userEvent.setup();
    await openOrder(user);
    expect(screen.getByTestId('order-total').textContent).toBe('₹209.99');
    // list row: 2 distinct products, 3 units in total
    const row = within(screen.getByRole('list', { name: 'Order list' })).getByRole('button', { name: /ORD-0001/ });
    expect(row.textContent).toContain('2 products · 3 units');
    expect(screen.getByText('₹200.00')).toBeTruthy(); // line total
    expect(screen.getByText('Order placed')).toBeTruthy(); // history
  });

  it('only offers the actions allowed by the server', async () => {
    setup('PACKED');
    const user = userEvent.setup();
    await openOrder(user);
    expect(screen.getByRole('button', { name: 'Mark as shipped' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel order' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark as packed' })).toBeNull();
  });

  it('shows no actions for a final status', async () => {
    setup('SHIPPED');
    const user = userEvent.setup();
    await openOrder(user);
    expect(screen.getByText(/No further actions are available/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).toBeNull();
  });

  it('asks for confirmation before cancelling, and "Keep order" sends nothing', async () => {
    const { mock } = setup('PLACED');
    const user = userEvent.setup();
    await openOrder(user);

    await user.click(screen.getByRole('button', { name: 'Cancel order' }));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Keep order' }));
    expect(callsTo(mock, 'POST /api/orders/ORD-0001/transitions')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Cancel order' }));
    await user.click(screen.getByRole('button', { name: 'Yes, cancel order' }));
    await screen.findByText(/No further actions are available/);
    expect(screen.getByTestId('transition-notice').textContent).toBe(
      'Order cancelled. Returned to stock: 2 × Product A, 1 × Product C.',
    );
    expect(callsTo(mock, 'POST /api/orders/ORD-0001/transitions')).toHaveLength(1);
    // stock is refreshed after cancel
    await waitFor(() => expect(callsTo(mock, 'GET /api/products').length).toBeGreaterThanOrEqual(2));
  });

  it('shows server errors inline and reloads the real status after a 409', async () => {
    const { setCurrent } = setup('PLACED', () => {
      setCurrent(detail('CANCELLED')); // someone else cancelled it meanwhile
      return {
        status: 409,
        body: { error: { code: 'INVALID_TRANSITION', message: 'A cancelled order cannot be changed to packed. Cancelled is a final status.' } },
      };
    });
    const user = userEvent.setup();
    await openOrder(user);
    await user.click(screen.getByRole('button', { name: 'Mark as packed' }));
    expect(await screen.findByText(/Cancelled is a final status/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Mark as packed' })).toBeNull());
    // the list badge is refreshed too, not just the detail
    const list = screen.getByRole('list', { name: 'Order list' });
    await waitFor(() => expect(within(list).getByRole('button', { name: /ORD-0001/ }).textContent).toContain('Cancelled'));
  });

  it('confirms a successful status change and the Refresh button picks up changes made elsewhere', async () => {
    const { setCurrent } = setup('PLACED');
    const user = userEvent.setup();
    await openOrder(user);
    await user.click(screen.getByRole('button', { name: 'Mark as packed' }));
    expect((await screen.findByTestId('transition-notice')).textContent).toBe('Order marked as packed.');

    setCurrent(detail('SHIPPED')); // another staff member ships it
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByText(/No further actions are available/);
    const list = screen.getByRole('list', { name: 'Order list' });
    await waitFor(() => expect(within(list).getByRole('button', { name: /ORD-0001/ }).textContent).toContain('Shipped'));
  });

  it('filters by status and searches by reference', async () => {
    const { mock } = setup('PLACED');
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Orders' }));
    await screen.findByRole('button', { name: /ORD-0002/ });

    await user.selectOptions(screen.getByLabelText('Status'), 'SHIPPED');
    await waitFor(() => expect(screen.queryByRole('button', { name: /ORD-0001/ })).toBeNull());
    expect(screen.getByRole('button', { name: /ORD-0002/ })).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Status'), '');
    await user.type(screen.getByLabelText('Search reference'), '0001');
    await waitFor(() => expect(screen.queryByRole('button', { name: /ORD-0002/ })).toBeNull());
    expect(callsTo(mock, 'GET /api/orders').some(([u]) => String(u).includes('search=0001'))).toBe(true);

    await user.clear(screen.getByLabelText('Search reference'));
    await user.type(screen.getByLabelText('Search reference'), 'zzz');
    expect(await screen.findByText('No orders match your filters')).toBeTruthy();
  });
});
