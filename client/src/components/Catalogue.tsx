import { quantityInCart, type Cart } from '../cart';
import { formatPaise } from '../format';
import type { Product } from '../types';

interface Props {
  products: Product[];
  cart: Cart;
  onAdd: (product: Product) => void;
  disabled?: boolean;
}

function StockLabel({ stock }: { stock: number }) {
  if (stock <= 0) return <span className="stock stock-out">Out of stock</span>;
  if (stock <= 3) return <span className="stock stock-low">Only {stock} left</span>;
  return <span className="stock stock-ok">{stock} in stock</span>;
}

export function Catalogue({ products, cart, onAdd, disabled }: Props) {
  return (
    <ul className="catalogue" aria-label="Products">
      {products.map((p) => {
        const inCart = quantityInCart(cart, p.id);
        const out = p.stock <= 0;
        const maxed = !out && inCart >= p.stock;
        return (
          <li key={p.id} className={`product-card${out ? ' is-out' : ''}`} data-testid={`product-${p.sku}`}>
            <div className="product-main">
              <span className="product-name">{p.name}</span>
              <span className="product-sku">{p.sku}</span>
            </div>
            <div className="product-meta">
              <span className="product-price">{formatPaise(p.pricePaise)}</span>
              <StockLabel stock={p.stock} />
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onAdd(p)}
              disabled={disabled || out || maxed}
              aria-label={`Add ${p.name} to cart`}
            >
              {out ? 'Unavailable' : maxed ? 'Max in cart' : inCart > 0 ? `Add another (${inCart})` : 'Add to cart'}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
