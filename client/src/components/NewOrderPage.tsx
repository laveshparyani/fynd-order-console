import { useRef, useState } from 'react';
import { api, type ApiError } from '../api';
import { addToCart, fitCartToStock, removeFromCart, setQuantity, toOrderItems, type Cart } from '../cart';
import { formatCounts, formatPaise } from '../format';
import { toApiError, type ProductsState } from '../hooks';
import type { OrderDetail } from '../types';
import { CartPanel } from './CartPanel';
import { Catalogue } from './Catalogue';
import { EmptyState, ErrorState, Loading } from './States';

interface Props {
  productsState: ProductsState;
  onOrderPlaced: (order: OrderDetail) => void;
  onViewOrder: (reference: string) => void;
}

export function NewOrderPage({ productsState, onOrderPlaced, onViewOrder }: Props) {
  const { products, loading, error: loadError, reload } = productsState;
  const [cart, setCart] = useState<Cart>([]);
  const [submitting, setSubmitting] = useState(false);
  const [placed, setPlaced] = useState<OrderDetail | null>(null);
  const [submitError, setSubmitError] = useState<ApiError | null>(null);
  // A ref guard in addition to the disabled button: two clicks in the same frame can't double-submit.
  const inFlight = useRef(false);

  async function submit() {
    if (inFlight.current || cart.length === 0) return;
    inFlight.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setPlaced(null);
    try {
      const order = await api.placeOrder(toOrderItems(cart));
      setCart([]);
      setPlaced(order);
      onOrderPlaced(order);
    } catch (e) {
      setSubmitError(toApiError(e)); // keep the cart so the user can fix it
    } finally {
      inFlight.current = false;
      setSubmitting(false);
      void reload(); // stock changed (success) or our view of it was stale (409)
    }
  }

  const clearMessages = () => {
    setPlaced(null);
    setSubmitError(null);
  };

  return (
    <div className="new-order">
      <section className="panel" aria-labelledby="catalogue-heading">
        <div className="panel-header">
          <h2 id="catalogue-heading">Catalogue</h2>
          <button type="button" className="btn btn-link" onClick={() => void reload()} disabled={loading}>
            {loading && products ? 'Refreshing…' : 'Refresh stock'}
          </button>
        </div>
        {products === null ? (
          loading ? (
            <Loading label="Loading products…" />
          ) : (
            <ErrorState message={loadError?.message ?? 'Could not load products.'} onRetry={() => void reload()} />
          )
        ) : (
          <>
            {loadError && (
              <p className="alert alert-error" role="alert">
                Could not refresh stock: {loadError.message}
              </p>
            )}
            {products.length === 0 ? (
              <EmptyState title="No products yet">
                Run <code>npm run seed</code> to load the sample catalogue.
              </EmptyState>
            ) : (
              <Catalogue
                products={products}
                cart={cart}
                disabled={submitting}
                onAdd={(p) => {
                  clearMessages();
                  setCart((c) => addToCart(c, p));
                }}
              />
            )}
          </>
        )}
      </section>

      <div className="side">
        {placed && (
          <div className="alert alert-success" role="status">
            <p className="alert-title">
              Order <strong data-testid="placed-reference">{placed.reference}</strong> placed
            </p>
            <p>
              Total {formatPaise(placed.totalPaise)} ·{' '}
              {formatCounts(placed.items.length, placed.items.reduce((n, i) => n + i.quantity, 0))}
            </p>
            <button type="button" className="btn btn-secondary" onClick={() => onViewOrder(placed.reference)}>
              View order
            </button>
          </div>
        )}
        <CartPanel
          cart={cart}
          products={products ?? []}
          submitting={submitting}
          error={submitError}
          onSubmit={() => void submit()}
          onSetQuantity={(p, q) => setCart((c) => setQuantity(c, p, q))}
          onRemove={(id) => setCart((c) => removeFromCart(c, id))}
          onFitToStock={() => {
            setCart((c) => fitCartToStock(c, products ?? []));
            setSubmitError(null);
          }}
        />
      </div>
    </div>
  );
}
