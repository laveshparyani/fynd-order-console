import type { OrderDetail, OrderStatus, OrderSummary, Product, UnavailableItem } from './types';

/** Error thrown for any non-2xx response, carrying the server's {error:{code,message,details}}. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Items reported by a 409 INSUFFICIENT_STOCK response (empty otherwise). */
  get unavailableItems(): UnavailableItem[] {
    if (this.code !== 'INSUFFICIENT_STOCK') return [];
    const items = (this.details as { items?: unknown } | undefined)?.items;
    return Array.isArray(items) ? (items as UnavailableItem[]) : [];
  }

  /** Field-level messages from a 400 VALIDATION_ERROR response. */
  get validationIssues(): { path: string; message: string }[] {
    return this.code === 'VALIDATION_ERROR' && Array.isArray(this.details)
      ? (this.details as { path: string; message: string }[])
      : [];
  }
}

export const isAbortError = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch (e) {
    if (isAbortError(e)) throw e;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check that it is running and try again.');
  }

  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? `HTTP_${res.status}`,
      err?.message ?? `Request failed with status ${res.status}.`,
      err?.details,
    );
  }
  return body as T;
}

export const api = {
  listProducts: (signal?: AbortSignal) =>
    request<{ products: Product[] }>('/products', { signal }).then((r) => r.products),

  listOrders: (filters: { search?: string; status?: OrderStatus | '' }, signal?: AbortSignal) => {
    const params = new URLSearchParams();
    if (filters.search?.trim()) params.set('search', filters.search.trim());
    if (filters.status) params.set('status', filters.status);
    const qs = params.toString();
    return request<{ orders: OrderSummary[] }>(`/orders${qs ? `?${qs}` : ''}`, { signal }).then((r) => r.orders);
  },

  getOrder: (reference: string, signal?: AbortSignal) =>
    request<{ order: OrderDetail }>(`/orders/${encodeURIComponent(reference)}`, { signal }).then((r) => r.order),

  placeOrder: (items: { productId: number; quantity: number }[]) =>
    request<{ order: OrderDetail }>('/orders', { method: 'POST', body: JSON.stringify({ items }) }).then(
      (r) => r.order,
    ),

  transition: (reference: string, to: OrderStatus) =>
    request<{ order: OrderDetail }>(`/orders/${encodeURIComponent(reference)}/transitions`, {
      method: 'POST',
      body: JSON.stringify({ to }),
    }).then((r) => r.order),
};
