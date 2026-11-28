import { describe, expect, it, vi } from 'vitest';
import { ApiError, api } from './api';
import { fakeApi } from './test/fakeApi';

describe('api client', () => {
  it('turns the server error shape into an ApiError with details', async () => {
    const items = [{ productId: 2, sku: 'B', name: 'B', requested: 1, available: 0 }];
    fakeApi({
      'POST /api/orders': () => ({
        status: 409,
        body: { error: { code: 'INSUFFICIENT_STOCK', message: 'Not enough stock', details: { items } } },
      }),
    });
    const err = await api.placeOrder([{ productId: 2, quantity: 1 }]).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'INSUFFICIENT_STOCK', message: 'Not enough stock' });
    expect(err.unavailableItems).toEqual(items);
  });

  it('reports network failures clearly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const err = await api.listProducts().catch((e) => e);
    expect(err).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('handles non-JSON error bodies (e.g. proxy errors)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Bad Gateway', { status: 502 })));
    const err = await api.listProducts().catch((e) => e);
    expect(err).toMatchObject({ status: 502, code: 'HTTP_502' });
  });

  it('builds the orders query string from filters', async () => {
    const mock = fakeApi({ 'GET /api/orders': () => ({ body: { orders: [] } }) });
    await api.listOrders({ search: ' ord-1 ', status: 'PACKED' });
    await api.listOrders({ search: '', status: '' });
    expect(String(mock.mock.calls[0]![0])).toBe('/api/orders?search=ord-1&status=PACKED');
    expect(String(mock.mock.calls[1]![0])).toBe('/api/orders');
  });
});
