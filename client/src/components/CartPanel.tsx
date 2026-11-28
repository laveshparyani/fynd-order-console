import type { ApiError } from '../api';
import { cartTotalPaise, overStockLines, type Cart } from '../cart';
import { formatPaise } from '../format';
import type { Product } from '../types';
import { EmptyState } from './States';

interface Props {
  cart: Cart;
  products: Product[];
  submitting: boolean;
  error: ApiError | null;
  onSetQuantity: (product: Product, quantity: number) => void;
  onRemove: (productId: number) => void;
  onSubmit: () => void;
  onFitToStock: () => void;
}

export function CartPanel({ cart, products, submitting, error, onSetQuantity, onRemove, onSubmit, onFitToStock }: Props) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const total = cartTotalPaise(cart, products);
  const overStock = new Set(overStockLines(cart, products).map((l) => l.productId));
  const failedIds = new Set(error?.unavailableItems.map((i) => i.productId) ?? []);

  return (
    <section className="panel cart" aria-labelledby="cart-heading">
      <h2 id="cart-heading">Cart</h2>

      {error && (
        <div className="alert alert-error" role="alert">
          {error.unavailableItems.length > 0 ? (
            <>
              <p className="alert-title">Order not placed: some items are not available.</p>
              <ul>
                {error.unavailableItems.map((i) => (
                  <li key={i.productId}>
                    <strong>{i.name}</strong>: you asked for {i.requested}, only {i.available} available.
                  </li>
                ))}
              </ul>
              <p>Nothing was charged and no stock was reserved. Your cart has been kept.</p>
              <button type="button" className="btn btn-secondary" onClick={onFitToStock}>
                Adjust cart to available stock
              </button>
            </>
          ) : (
            <>
              <p className="alert-title">Order not placed.</p>
              <p>{error.message}</p>
              {error.validationIssues.length > 0 && (
                <ul>
                  {error.validationIssues.map((v, idx) => (
                    <li key={idx}>
                      {v.path}: {v.message}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}

      {cart.length === 0 ? (
        <EmptyState title="Your cart is empty">Add products from the catalogue to start an order.</EmptyState>
      ) : (
        <>
          <ul className="cart-lines">
            {cart.map((line) => {
              const p = byId.get(line.productId);
              if (!p) return null;
              const flagged = overStock.has(p.id) || failedIds.has(p.id);
              return (
                <li key={p.id} className={`cart-line${flagged ? ' is-flagged' : ''}`} data-testid={`cart-line-${p.sku}`}>
                  <div className="cart-line-info">
                    <span className="product-name">{p.name}</span>
                    <span className="muted">{formatPaise(p.pricePaise)} each</span>
                    {overStock.has(p.id) && (
                      <span className="warn">
                        {p.stock === 0 ? 'Now out of stock' : `Only ${p.stock} available`}
                      </span>
                    )}
                  </div>
                  <div className="qty">
                    <button
                      type="button"
                      className="btn btn-icon"
                      aria-label={`Decrease ${p.name}`}
                      onClick={() => onSetQuantity(p, line.quantity - 1)}
                      disabled={submitting || line.quantity <= 1}
                    >
                      −
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={Math.max(p.stock, 1)}
                      step={1}
                      value={line.quantity}
                      aria-label={`Quantity of ${p.name}`}
                      disabled={submitting}
                      onChange={(e) => onSetQuantity(p, e.currentTarget.valueAsNumber)}
                    />
                    <button
                      type="button"
                      className="btn btn-icon"
                      aria-label={`Increase ${p.name}`}
                      onClick={() => onSetQuantity(p, line.quantity + 1)}
                      disabled={submitting || line.quantity >= p.stock}
                    >
                      +
                    </button>
                  </div>
                  <span className="line-total">{formatPaise(p.pricePaise * line.quantity)}</span>
                  <button
                    type="button"
                    className="btn btn-link"
                    onClick={() => onRemove(p.id)}
                    disabled={submitting}
                    aria-label={`Remove ${p.name}`}
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="cart-total">
            <span>Total</span>
            <strong data-testid="cart-total">{formatPaise(total)}</strong>
          </div>
          {overStock.size > 0 && (
            <p className="warn">Some quantities exceed the stock currently available. Adjust them to continue.</p>
          )}
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={onSubmit}
            disabled={submitting || overStock.size > 0}
          >
            {submitting ? 'Placing order…' : 'Place order'}
          </button>
          <p className="muted small">Final prices and stock are confirmed by the server when you place the order.</p>
        </>
      )}
    </section>
  );
}
