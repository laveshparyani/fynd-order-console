import { useState } from 'react';
import { NewOrderPage } from './components/NewOrderPage';
import { OrdersPage } from './components/OrdersPage';
import { useProducts } from './hooks';

type Tab = 'new' | 'orders';

export default function App() {
  const [tab, setTab] = useState<Tab>('new');
  const [selectedRef, setSelectedRef] = useState<string | null>(null);
  const [ordersVersion, setOrdersVersion] = useState(0);
  const productsState = useProducts();

  const tabs: { id: Tab; label: string }[] = [
    { id: 'new', label: 'New Order' },
    { id: 'orders', label: 'Orders' },
  ];

  return (
    <div className="app">
      <header className="app-header">
        <h1>
          <span aria-hidden="true">📦</span> Commerce Order Console
        </h1>
        <nav className="tabs" role="tablist" aria-label="Sections">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              className={`tab${tab === t.id ? ' is-active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Both tabs stay mounted so the cart and list filters survive switching tabs. */}
      <main>
        <div role="tabpanel" id="panel-new" aria-labelledby="tab-new" hidden={tab !== 'new'}>
          <NewOrderPage
            productsState={productsState}
            onOrderPlaced={() => setOrdersVersion((v) => v + 1)}
            onViewOrder={(ref) => {
              setSelectedRef(ref);
              setTab('orders');
            }}
          />
        </div>
        <div role="tabpanel" id="panel-orders" aria-labelledby="tab-orders" hidden={tab !== 'orders'}>
          <OrdersPage
            refreshKey={ordersVersion}
            selectedRef={selectedRef}
            onSelect={setSelectedRef}
            onOrderChanged={() => {
              // A cancel returns stock to the catalogue, so refresh the stock shown on New Order.
              void productsState.reload();
            }}
          />
        </div>
      </main>
    </div>
  );
}
