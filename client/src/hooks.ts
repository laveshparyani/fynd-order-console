import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, isAbortError } from './api';
import type { Product } from './types';

export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  return new ApiError(0, 'UNKNOWN', e instanceof Error ? e.message : 'Unexpected error.');
}

export interface ProductsState {
  products: Product[] | null;
  loading: boolean;
  error: ApiError | null;
  reload: () => Promise<void>;
}

/** Loads the catalogue once and exposes reload(); keeps showing old data while refreshing. */
export function useProducts(): ProductsState {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const controller = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    setLoading(true);
    try {
      const data = await api.listProducts(ac.signal);
      setProducts(data);
      setError(null);
    } catch (e) {
      if (isAbortError(e)) return;
      setError(toApiError(e));
    } finally {
      if (controller.current === ac) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    return () => controller.current?.abort();
  }, [reload]);

  return { products, loading, error, reload };
}

export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}
