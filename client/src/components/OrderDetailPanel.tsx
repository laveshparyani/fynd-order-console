import { useCallback, useEffect, useRef, useState } from 'react';
import { api, isAbortError, type ApiError } from '../api';
import { ACTION_LABEL, STATUS_LABEL, formatDateTime, formatPaise } from '../format';
import { toApiError } from '../hooks';
import type { OrderDetail, OrderStatus } from '../types';
import { ErrorState, Loading } from './States';
import { StatusBadge } from './StatusBadge';

interface Props {
  reference: string;
  /** Called after a successful status change (list + stock need refreshing). */
  onChanged: (order: OrderDetail) => void;
  onClose: () => void;
  /** Incremented by the parent's Refresh button to re-fetch this order. */
  reloadSignal?: number;
}

function successMessage(order: OrderDetail, to: OrderStatus): string {
  if (to === 'CANCELLED') {
    const returned = order.items.map((i) => `${i.quantity} × ${i.name}`).join(', ');
    return `Order cancelled. Returned to stock: ${returned}.`;
  }
  return `Order marked as ${STATUS_LABEL[to].toLowerCase()}.`;
}

export function OrderDetailPanel({ reference, onChanged, onClose, reloadSignal = 0 }: Props) {
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState<OrderStatus | null>(null);
  const [actionError, setActionError] = useState<ApiError | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async (): Promise<OrderDetail | null> => {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    setLoading(true);
    try {
      const fresh = await api.getOrder(reference, ac.signal);
      setOrder(fresh);
      setLoadError(null);
      return fresh;
    } catch (e) {
      if (!isAbortError(e)) setLoadError(toApiError(e));
      return null;
    } finally {
      if (controller.current === ac) setLoading(false);
    }
  }, [reference]);

  useEffect(() => {
    setOrder(null);
    setActionError(null);
    setConfirmingCancel(false);
    void load();
    return () => controller.current?.abort();
  }, [load]);

  const lastSignal = useRef(reloadSignal);
  useEffect(() => {
    if (lastSignal.current === reloadSignal) return;
    lastSignal.current = reloadSignal;
    setNotice(null);
    void load();
  }, [reloadSignal, load]);

  async function runTransition(to: OrderStatus) {
    if (!order || pending) return;
    setPending(to);
    setActionError(null);
    setNotice(null);
    try {
      const updated = await api.transition(order.reference, to);
      setOrder(updated);
      setConfirmingCancel(false);
      setNotice(successMessage(updated, to));
      onChanged(updated);
    } catch (e) {
      const err = toApiError(e);
      setActionError(err);
      setConfirmingCancel(false);
      // Someone else changed the order first: show its real state and actions,
      // and let the parent refresh the list badge and catalogue stock too.
      if (err.status === 409) {
        const fresh = await load();
        if (fresh) onChanged(fresh);
      }
    } finally {
      setPending(null);
    }
  }

  if (!order) {
    return (
      <section className="panel detail" aria-label={`Order ${reference}`}>
        {loading ? (
          <Loading label={`Loading ${reference}…`} />
        ) : (
          <ErrorState message={loadError?.message ?? 'Could not load order.'} onRetry={() => void load()} />
        )}
      </section>
    );
  }

  const progressActions = order.allowedNextStatuses.filter((s) => s !== 'CANCELLED');
  const canCancel = order.allowedNextStatuses.includes('CANCELLED');

  return (
    <section className="panel detail" aria-labelledby="detail-heading">
      <div className="panel-header">
        <div>
          <h2 id="detail-heading">{order.reference}</h2>
          <p className="muted small">Placed {formatDateTime(order.createdAt)}</p>
        </div>
        <div className="detail-header-right">
          <StatusBadge status={order.status} />
          <button type="button" className="btn btn-link" onClick={onClose} aria-label="Close order details">
            Close
          </button>
        </div>
      </div>

      {loadError && (
        <p className="alert alert-error" role="alert">
          Could not refresh: {loadError.message}
        </p>
      )}

      <table className="items-table">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col" className="num">Qty</th>
            <th scope="col" className="num">Unit price</th>
            <th scope="col" className="num">Line total</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((i) => (
            <tr key={i.productId}>
              <td>
                {i.name}
                <span className="product-sku">{i.sku}</span>
              </td>
              <td className="num">{i.quantity}</td>
              <td className="num">{formatPaise(i.unitPricePaise)}</td>
              <td className="num">{formatPaise(i.lineTotalPaise)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={3}>
              Total
            </th>
            <td className="num">
              <strong data-testid="order-total">{formatPaise(order.totalPaise)}</strong>
            </td>
          </tr>
        </tfoot>
      </table>

      <div className="actions" aria-label="Order actions">
        {order.allowedNextStatuses.length === 0 ? (
          <p className="muted">
            This order is {STATUS_LABEL[order.status].toLowerCase()}. No further actions are available.
          </p>
        ) : confirmingCancel ? (
          <div className="confirm" role="alertdialog" aria-labelledby="confirm-title">
            <p id="confirm-title">
              Cancel order <strong>{order.reference}</strong>? Its items will be returned to stock. This cannot be
              undone.
            </p>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void runTransition('CANCELLED')}
                disabled={pending !== null}
              >
                {pending === 'CANCELLED' ? 'Cancelling…' : 'Yes, cancel order'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmingCancel(false)}
                disabled={pending !== null}
              >
                Keep order
              </button>
            </div>
          </div>
        ) : (
          <div className="btn-row">
            {progressActions.map((s) => (
              <button
                key={s}
                type="button"
                className="btn btn-primary"
                onClick={() => void runTransition(s)}
                disabled={pending !== null}
              >
                {pending === s ? 'Updating…' : ACTION_LABEL[s]}
              </button>
            ))}
            {canCancel && (
              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={() => {
                  setActionError(null);
                  setNotice(null);
                  setConfirmingCancel(true);
                }}
                disabled={pending !== null}
              >
                {ACTION_LABEL.CANCELLED}
              </button>
            )}
          </div>
        )}
        {notice && (
          <p className="alert alert-success" role="status" data-testid="transition-notice">
            {notice}
          </p>
        )}
        {actionError && (
          <p className="alert alert-error" role="alert">
            {actionError.message}
          </p>
        )}
      </div>

      <h3>History</h3>
      <ol className="timeline">
        {order.events.map((e, idx) => (
          <li key={idx}>
            <StatusBadge status={e.toStatus} />
            <span>
              {e.fromStatus ? `${STATUS_LABEL[e.fromStatus]} → ${STATUS_LABEL[e.toStatus]}` : 'Order placed'}
            </span>
            <time className="muted small" dateTime={e.at}>
              {formatDateTime(e.at)}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}
