import { useEffect, useState } from 'react';
import { api, isAbortError, type ApiError } from '../api';
import { STATUS_LABEL, formatCounts, formatDateTime, formatPaise } from '../format';
import { toApiError, useDebouncedValue } from '../hooks';
import { ORDER_STATUSES, type OrderDetail, type OrderStatus, type OrderSummary } from '../types';
import { OrderDetailPanel } from './OrderDetailPanel';
import { EmptyState, ErrorState, Loading } from './States';
import { StatusBadge } from './StatusBadge';

interface Props {
  /** Bump to force the list to reload (e.g. after a new order is placed). */
  refreshKey: number;
  selectedRef: string | null;
  onSelect: (reference: string | null) => void;
  onOrderChanged: (order: OrderDetail) => void;
}

export function OrdersPage({ refreshKey, selectedRef, onSelect, onOrderChanged }: Props) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [detailReload, setDetailReload] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    api
      .listOrders({ search: debouncedSearch, status }, ac.signal)
      .then((data) => {
        setOrders(data);
        setError(null);
        setLoading(false);
      })
      .catch((e) => {
        if (isAbortError(e)) return;
        setError(toApiError(e));
        setLoading(false);
      });
    return () => ac.abort();
  }, [debouncedSearch, status, refreshKey, localRefresh]);

  const filtered = Boolean(debouncedSearch.trim() || status);

  return (
    <div className={`orders${selectedRef ? ' has-detail' : ''}`}>
      <section className="panel" aria-labelledby="orders-heading">
        <div className="panel-header">
          <h2 id="orders-heading">Orders</h2>
          <button
            type="button"
            className="btn btn-link"
            onClick={() => {
              setLocalRefresh((n) => n + 1);
              setDetailReload((n) => n + 1);
            }}
            disabled={loading}
          >
            {loading && orders ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        <div className="filters" role="search">
          <label className="field">
            <span>Search reference</span>
            <input
              type="search"
              placeholder="e.g. ORD-0001 or 12"
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
            />
          </label>
          <label className="field">
            <span>Status</span>
            <select value={status} onChange={(e) => setStatus(e.currentTarget.value as OrderStatus | '')}>
              <option value="">All statuses</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {orders === null ? (
          loading ? (
            <Loading label="Loading orders…" />
          ) : (
            <ErrorState message={error?.message ?? 'Could not load orders.'} onRetry={() => setLocalRefresh((n) => n + 1)} />
          )
        ) : (
          <>
            {error && (
              <ErrorState message={`Could not refresh orders: ${error.message}`} onRetry={() => setLocalRefresh((n) => n + 1)} />
            )}
            {orders.length === 0 ? (
              filtered ? (
                <EmptyState title="No orders match your filters">
                  <button
                    type="button"
                    className="btn btn-link"
                    onClick={() => {
                      setSearch('');
                      setStatus('');
                    }}
                  >
                    Clear filters
                  </button>
                </EmptyState>
              ) : (
                <EmptyState title="No orders yet">Place one from the New Order tab.</EmptyState>
              )
            ) : (
              <ul className="order-list" aria-label="Order list">
                {orders.map((o) => (
                  <li key={o.reference}>
                    <button
                      type="button"
                      className={`order-row${o.reference === selectedRef ? ' is-selected' : ''}`}
                      onClick={() => onSelect(o.reference)}
                      aria-current={o.reference === selectedRef ? 'true' : undefined}
                    >
                      <span className="order-ref">{o.reference}</span>
                      <StatusBadge status={o.status} />
                      <span className="order-total">{formatPaise(o.totalPaise)}</span>
                      <span className="muted small">
                        {formatCounts(o.productCount, o.unitCount)} · {formatDateTime(o.createdAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {selectedRef ? (
        <OrderDetailPanel
          key={selectedRef}
          reference={selectedRef}
          reloadSignal={detailReload}
          onClose={() => onSelect(null)}
          onChanged={(order) => {
            setLocalRefresh((n) => n + 1);
            onOrderChanged(order);
          }}
        />
      ) : (
        <section className="panel detail detail-placeholder">
          <EmptyState title="Select an order">Pick an order from the list to see its items, history and actions.</EmptyState>
        </section>
      )}
    </div>
  );
}
