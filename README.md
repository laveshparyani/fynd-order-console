# Commerce Order Console

A small full-stack console for operations staff. You place orders against live stock and move them through a fulfilment workflow: **PLACED → PACKED → SHIPPED**, or **CANCELLED**.

The server enforces every business rule. Stock can never oversell or go negative, a failed order leaves nothing behind, and cancelling returns stock **exactly once**, even if two people click at the same moment.

Built for the Fynd Hiring Hackathon (Full Stack SDE 1).

| New order | Stock conflict (409) | Orders + detail |
|---|---|---|
| ![New order](docs/screenshots/new-order.png) | ![Stock conflict](docs/screenshots/stock-conflict.png) | ![Orders](docs/screenshots/orders.png) |

---

## Contents

1. [Quick start](#quick-start)
2. [Scripts](#scripts)
3. [Tech stack & project layout](#tech-stack--project-layout)
4. [How the business rules are enforced](#how-the-business-rules-are-enforced)
5. [API reference](#api-reference)
6. [The UI](#the-ui)
7. [Testing](#testing)
8. [Design decisions, assumptions & trade-offs](#design-decisions-assumptions--trade-offs)
9. [Requirements checklist](#requirements-checklist)

---

## Quick start

**Requirements:** Node.js **20.19+** (22 also works) and npm 10+.

```bash
npm install      # one install at the root covers both workspaces (server + client)
npm run dev      # seeds the DB if needed, then starts the API (:4000) and the UI (:5173)
```

Then open **http://localhost:5173**.

### GitHub Codespaces

1. Open the repo in a Codespace. The default image already has Node 20+.
2. Run `npm install` and then `npm run dev`.
3. Codespaces forwards port **5173**. Open it from the *Ports* tab or the pop-up.

This works without extra setup for two reasons:

- Vite listens on all interfaces (`host: true`) and accepts `*.app.github.dev` hosts.
- The browser only ever talks to Vite. Vite proxies `/api` to Express on `localhost:4000` inside the container, so you don't need to forward port 4000 or configure CORS.

### Resetting data

```bash
npm run reset    # deletes server/data/app.db (+ WAL files) and re-seeds the catalogue with no orders
```

Stop `npm run dev` before you reset.

---

## Scripts

All scripts run from the repo root.

| Script | What it does |
|---|---|
| `npm run dev` | Runs `seed` (idempotent), then starts the server (`tsx watch`) and the client (Vite) together with `concurrently` |
| `npm run seed` | Inserts the synthetic catalogue. Running it again inserts nothing and never overwrites live stock |
| `npm run reset` | Deletes the database file and re-seeds it from scratch |
| `npm test` | Runs all server tests and all client tests (Vitest) |
| `npm run typecheck` | Runs `tsc --noEmit` for both workspaces |
| `npm run build` | Typechecks and builds the client for production |

Environment variables (all optional):

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | API port. The Vite proxy reads it too |
| `DB_PATH` | `server/data/app.db` | SQLite file location |
| `LOG_REQUESTS` | on | Set to `0` to silence the per-request log lines |

---

## Tech stack & project layout

- **Server:** Node 20, TypeScript, Express 5, better-sqlite3 (file DB in WAL mode), zod validation
- **Client:** React 19, TypeScript, Vite, plain CSS
- **Tests:** Vitest. The server uses supertest against a fresh temporary SQLite file per test. The client uses Testing Library with jsdom.
- **CI:** GitHub Actions runs typecheck, tests and build on Node 20 and 22 (`.github/workflows/ci.yml`)

```
.
├── package.json                 # npm workspaces + root scripts
├── server/
│   ├── src/
│   │   ├── index.ts             # process entry: opens DB, starts HTTP server, graceful shutdown
│   │   ├── app.ts               # createApp(db): routes + error handler (no globals, so it is easy to test)
│   │   ├── db.ts                # openDb(): schema, WAL, foreign keys, busy timeout
│   │   ├── errors.ts            # AppError -> {error:{code,message,details?}}
│   │   ├── seedData.ts          # synthetic catalogue
│   │   ├── orders/
│   │   │   ├── stateMachine.ts  # the single TRANSITIONS map + helpers
│   │   │   ├── schemas.ts       # zod request schemas
│   │   │   └── service.ts       # placeOrder / transitionOrder / listOrders / getOrder
│   │   ├── products/service.ts  # listProducts / upsertProducts (seed)
│   │   └── scripts/             # seed.ts, reset.ts
│   └── test/                    # API + rule tests (each test gets its own temp DB file)
└── client/
    └── src/
        ├── App.tsx              # two tabs: New Order, Orders
        ├── api.ts               # typed fetch wrapper; ApiError carries the server error shape
        ├── cart.ts              # pure cart logic (capped at stock, totals, fit-to-stock)
        ├── format.ts            # ₹ formatting (paise -> "₹1,23,456.78") and labels
        ├── hooks.ts             # useProducts, useDebouncedValue
        └── components/          # Catalogue, CartPanel, NewOrderPage, OrdersPage, OrderDetailPanel, ...
```

### Data model

```sql
products     (id, sku UNIQUE, name, price_paise INTEGER, stock INTEGER CHECK (stock >= 0))
orders       (id, reference UNIQUE, status CHECK IN (...), total_paise, created_at, updated_at)
order_items  (order_id, product_id, quantity CHECK (> 0), unit_price_paise)  -- PK (order_id, product_id); price snapshot
order_events (id, order_id, from_status NULL|status, to_status, at)          -- full history; creation = NULL -> PLACED
```

Money is stored and sent as **integer paise** everywhere. Only the UI formats it as ₹ (`client/src/format.ts`), using `Intl.NumberFormat('en-IN')` so you get Indian digit grouping.

---

## How the business rules are enforced

All logic lives in `server/src/orders/service.ts`. The client never sends prices or totals, and nothing it sends is trusted.

### 1. Placing an order is all-or-nothing

`placeOrder()` runs these steps:

1. **Validate** with zod. `items` must be a non-empty array. Each `productId` must be a positive integer, and each `quantity` a positive integer of at most 10,000. Strings, decimals, zero and negative values are rejected with **400**.
2. **Merge duplicate `productId`s.** For example, `[{A,2},{A,1}]` becomes `{A,3}`, and the merged quantity is what gets checked against stock.
3. Then, in **one `IMMEDIATE` transaction**:
   - Check that every product exists. If any don't, return **400 `UNKNOWN_PRODUCT`** listing every unknown id.
   - Reserve stock for each line with a conditional decrement:
     ```sql
     UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?
     ```
     If a line changes 0 rows, it is recorded as unavailable. Every line is attempted, so the response can list **all** failing items. If any line failed, the code **throws**. better-sqlite3 then rolls back the whole transaction: no order, no items, no events, and no stock change, including the lines that did succeed.
   - Compute the total from **DB prices**, read inside the same transaction.
   - Insert the order (`ORD-0001`, `ORD-0002`, …), the items with `unit_price_paise` snapshots, and a `NULL → PLACED` event.
4. A stock failure returns **409 `INSUFFICIENT_STOCK`** with `details.items = [{productId, sku, name, requested, available}]`.

`IMMEDIATE` takes SQLite's write lock at the start of the transaction. Two concurrent orders are therefore serialised and cannot both read the same stale stock. As a last line of defence, `CHECK (stock >= 0)` makes the database itself reject a negative stock value.

### 2. One transitions map

`server/src/orders/stateMachine.ts`:

```ts
export const TRANSITIONS = Object.freeze({
  PLACED:    ['PACKED', 'CANCELLED'],
  PACKED:    ['SHIPPED', 'CANCELLED'],
  SHIPPED:   [],
  CANCELLED: [],
});
```

This map is the only source of truth:

- Validation uses `canTransition()`.
- Error messages use `describeInvalidTransition()`, e.g. *"Cannot change status from PLACED to SHIPPED. Allowed next status: PACKED or CANCELLED."*, *"Order is already CANCELLED."*, or *"…SHIPPED is a final status."*
- Every order response includes `allowedNextStatuses`, so the UI renders only valid actions.

Skipping a step, going backwards, leaving a final status, or moving to the same status all return **409 `INVALID_TRANSITION`**. A target status outside the four known values returns 400.

### 3 & 4. Conditional updates and exactly-once stock restore

`transitionOrder()` opens an `IMMEDIATE` transaction, loads the order, and calls `applyTransition()`:

```sql
UPDATE orders SET status = :to, updated_at = :now
 WHERE id = :id AND status = :statusWeJustValidated
```

- The update only applies if the order is **still** in the status we checked against the map. For a cancel, that status is always `PLACED` or `PACKED`, so this is equivalent to `status IN ('PLACED','PACKED')`, but stricter, because it also guarantees the `from_status` written to history is accurate.
- If it changes **0 rows**, a concurrent change won the race and the request gets **409 `STATUS_CHANGED`** ("…is no longer PLACED (it is now CANCELLED). Refresh and try again.").
- **Stock is restored only after that UPDATE changed exactly one row**, in the same transaction:
  ```sql
  UPDATE products SET stock = stock + (SELECT quantity FROM order_items WHERE order_id = :id AND product_id = products.id)
   WHERE id IN (SELECT product_id FROM order_items WHERE order_id = :id)
  ```
  A second cancel request either fails the map check (`CANCELLED` → `CANCELLED` is not allowed) or changes 0 rows. Either way it returns 409 and stock is untouched.

The tests cover the race directly. One test sends two simultaneous HTTP cancels. Another uses two separate DB connections, as two server processes would. A third replays a **stale snapshot** straight into `applyTransition()` to show that the conditional UPDATE alone blocks a double restore.

### 5. Durability

SQLite file at `server/data/app.db` in WAL mode, with `foreign_keys=ON` and `busy_timeout=5000`. The schema uses `CREATE TABLE IF NOT EXISTS`, so restarts never wipe data. On SIGINT/SIGTERM the server closes the DB cleanly. A test closes the connection, reopens the same file, and checks that orders, items, history, stock and the reference sequence are all intact.

---

## API reference

Base path `/api`. Bodies are JSON. Money is integer paise.

**Error shape (every non-2xx response):**

```json
{ "error": { "code": "INSUFFICIENT_STOCK", "message": "Not enough stock for: …", "details": { } } }
```

| Status | Codes |
|---|---|
| 400 | `VALIDATION_ERROR` (details = `[{path, message}]`), `UNKNOWN_PRODUCT` (details = `{productIds}`), `INVALID_JSON` |
| 404 | `ORDER_NOT_FOUND`, `ROUTE_NOT_FOUND` |
| 409 | `INSUFFICIENT_STOCK` (details = `{items:[{productId, sku, name, requested, available}]}`), `INVALID_TRANSITION` (details = `{from, to, allowedNextStatuses}`), `STATUS_CHANGED` |

### `GET /api/products`

```json
{ "products": [ { "id": 3, "sku": "SNKR-CANVAS-WHT", "name": "White Canvas Sneakers", "pricePaise": 249900, "stock": 2 } ] }
```

### `GET /api/orders?search=&status=`

- `search`: partial, case-insensitive match on the reference (`0001`, `ord-00`). LIKE wildcards are escaped.
- `status`: one of `PLACED|PACKED|SHIPPED|CANCELLED`. Empty means all. Anything else returns 400.
- Results are sorted newest first.

```json
{ "orders": [ { "reference": "ORD-0002", "status": "PLACED", "totalPaise": 99800, "itemCount": 2,
                "createdAt": "…", "updatedAt": "…", "allowedNextStatuses": ["PACKED", "CANCELLED"] } ] }
```

### `GET /api/orders/:reference`

The reference lookup is case-insensitive.

```json
{ "order": {
  "reference": "ORD-0001", "status": "PACKED", "totalPaise": 129700,
  "createdAt": "…", "updatedAt": "…",
  "allowedNextStatuses": ["SHIPPED", "CANCELLED"],
  "items": [ { "productId": 1, "sku": "TEE-CLASSIC-BLK", "name": "Classic Cotton T-Shirt",
               "quantity": 2, "unitPricePaise": 49900, "lineTotalPaise": 99800 } ],
  "events": [ { "fromStatus": null, "toStatus": "PLACED", "at": "…" },
              { "fromStatus": "PLACED", "toStatus": "PACKED", "at": "…" } ]
} }
```

### `POST /api/orders`

```bash
curl -X POST localhost:4000/api/orders -H 'content-type: application/json' \
  -d '{"items":[{"productId":1,"quantity":2},{"productId":4,"quantity":1}]}'
```

Returns **201** `{ "order": OrderDetail }`, **400** for invalid input or an unknown product, or **409** if any item is short on stock.

### `POST /api/orders/:reference/transitions`

```bash
curl -X POST localhost:4000/api/orders/ORD-0001/transitions -H 'content-type: application/json' -d '{"to":"CANCELLED"}'
```

Returns **200** `{ "order": OrderDetail }`, **400** for an unknown `to`, **404** for an unknown order, or **409** for an invalid transition or a lost race.

`GET /api/health` returns `{ "ok": true }`.

---

## The UI

**New Order tab**

- **Catalogue:** name, SKU, ₹ price and a stock pill (*In stock / Only N left / Out of stock*). Out-of-stock items are greyed out and their button is disabled. The add button also disables ("Max in cart") once the cart holds all available units.
- **Cart:** −/+ buttons and a number input, all clamped to `[1, stock]`. A remove link and a live total. The submit button is disabled and reads *"Placing order…"* while the request is in flight. A ref guard also blocks a second submit within the same frame.
- **Success:** a banner shows the new reference with a *View order* link. The cart clears and stock refreshes.
- **Failure (409):** a list of each failing item, e.g. *"White Canvas Sneakers: you asked for 2, only 1 available."* The cart is kept, failing lines are highlighted, and stock refreshes. Submit stays disabled until quantities fit the stock. One click on *Adjust cart to available stock* fixes them.

**Orders tab**

- Search by reference (debounced), a status filter, and coloured status badges.
- **Detail view:** items with quantity, unit price and line totals, the order total, a status badge and the full history timeline.
- Only the actions in `allowedNextStatuses` are shown (*Mark as packed*, *Mark as shipped*, *Cancel order*).
- **Cancel asks for confirmation** in an inline dialog: *Yes, cancel order* or *Keep order*.
- Server errors appear inline. After a 409 the detail reloads, so the buttons match the order's real status. A successful change refreshes the list and the catalogue stock, which matters for cancels.

Every data view has loading, empty and error states, and every error state has a retry button. Both tabs stay mounted, so the cart and filters survive tab switches. The layout collapses to one column on narrow screens.

---

## Testing

```bash
npm test                     # everything (server: 85 tests, client: 25 tests)
npm test -w server           # API + rules only
npm test -w client           # UI logic + components only
```

- **Server tests** call the real Express app with supertest. Each test gets a brand-new SQLite file in a temp directory, which is deleted afterwards. The tests use real file-backed SQLite with WAL, not mocks or `:memory:`, so the persistence and multi-connection tests exercise the same code path as production.
- **Client tests** stub `fetch` with a small router (`client/src/test/fakeApi.ts`). They render the real `<App/>` with Testing Library and drive it with `user-event`.

| File | Covers |
|---|---|
| `server/test/placeOrder.test.ts` | Successful placement (stock, total, snapshot, history), boundary at exact stock, duplicate merge, client prices ignored, sequential references, the **A=5/B=0** acceptance case, listing *every* unavailable item, failed orders don't consume a reference, concurrent orders for the last units, DB `CHECK` backstop |
| `server/test/transitions.test.ts` | Happy path with history, the **cancel → A=5, cancel again → 409** acceptance case, cancel from PACKED, multi-line restore, concurrent cancels (HTTP and two connections), stale-snapshot guard, the three named invalid transitions, a **full 16-pair matrix** checked against the map, same→same messages, 400/404 cases |
| `server/test/validation.test.ts` | Empty or missing items, quantity 0 / negative / decimal / string / null / too large, bad productIds, unknown products (all listed, nothing changed), malformed JSON, the error shape, 404s, invalid status filter |
| `server/test/persistence.test.ts` | Place, close, reopen: data intact and rules still enforced. Rolled-back orders leave nothing behind. WAL and foreign keys are on. Reopening is idempotent |
| `server/test/listOrders.test.ts` | Newest-first listing, partial / case-insensitive / trimmed search, LIKE-wildcard escaping, status filter, search and status combined, empty results |
| `server/test/seed.test.ts` | At least 6 products, one with stock 0 and one with stock 2, integer money, idempotent, doesn't clobber stock |
| `server/test/stateMachine.test.ts` | The map's exact contents, 4 of 16 pairs allowed, no self-transitions, immutability, messages |
| `client/src/components/NewOrderPage.test.tsx` | Loading → catalogue, out-of-stock disabled, load error + retry, quantity capped at stock with a live total, **no double submit**, success flow (reference, cart cleared, stock refreshed, no prices sent), 409 flow (items listed, cart kept, submit blocked, fit-to-stock) |
| `client/src/components/OrdersPage.test.tsx` | Detail with totals and history, only allowed actions, none for final statuses, **confirm before cancel**, inline 409 error then reload, status filter + search + empty state |
| `client/src/cart.test.ts`, `format.test.ts`, `api.test.ts` | Pure cart rules, ₹ formatting with Indian grouping, ApiError parsing / network errors / query building |

---

## Design decisions, assumptions & trade-offs

- **SQLite + better-sqlite3 (synchronous).** Each request's transaction runs start to finish without yielding to the event loop, and `IMMEDIATE` transactions serialise writers across connections and processes. That gives correct stock handling without row locks or retry loops. The trade-off is a single-node, write-serialised store, which suits this scale. On Postgres, the same conditional `UPDATE … WHERE stock >= ?` / `WHERE status = ?` statements would work unchanged under READ COMMITTED.
- **Collect-then-throw for stock failures.** The spec says to throw as soon as a decrement fails. I still attempt every line before throwing, so the 409 can list *every* unavailable item. The rollback guarantee is the same, because the throw happens inside the transaction.
- **Unknown product → 400** (`UNKNOWN_PRODUCT`), not 404. The URL resource exists; the request body is what's invalid. It is checked inside the transaction, before any stock is touched.
- **`409 STATUS_CHANGED` vs `409 INVALID_TRANSITION`.** The first means *"someone beat you to it, refresh"*. The second means *"this move is never allowed from this status"*. The UI treats both the same way: show the message, then reload the order.
- **References** are `ORD-` plus a zero-padded sequence (`MAX(id)+1`), computed inside the write-locked transaction and protected by `UNIQUE`. A rolled-back order doesn't use up a number. Past 9999 the reference simply grows to `ORD-10000`.
- **Price snapshot.** `order_items.unit_price_paise` is copied at placement time, so later catalogue price changes never alter existing orders (tested).
- **Quantity cap of 10,000 per line** keeps integer arithmetic far from overflow. I assume a console order never legitimately needs more.
- **The UI prevents mistakes, but the server decides.** Capping quantities, hiding invalid actions and disabling submit all improve the experience. The server still re-validates everything, and the client tests confirm no prices are sent.
- **Out of scope, as the brief requires:** auth, payments, Docker, deployment. Natural next steps would be pagination on the orders list, an idempotency key on `POST /orders` to make network retries safe, and an audit "actor" column on `order_events` once logins exist.

### Troubleshooting

- **better-sqlite3 build errors:** it ships prebuilt binaries for Node 20/22 on Linux, macOS and Windows. On an unusual platform it compiles from source and needs Python 3, `make` and a C++ compiler.
- **Port already in use:** set `PORT=4100 npm run dev`. The Vite proxy follows `PORT`.

---

## Requirements checklist

### Stack

| Requirement | Where |
|---|---|
| npm workspaces, single root `npm install` | `package.json` (`workspaces: ["server","client"]`), one `package-lock.json` |
| Node 20, TS, Express, better-sqlite3, WAL file DB at `server/data/app.db`, zod | `server/package.json`, `server/src/db.ts` (`journal_mode = WAL`, `DEFAULT_DB_PATH`), `server/src/orders/schemas.ts`. Verified on Node 20.20 and in CI on 20/22 |
| React + TS + Vite, plain CSS, `/api` proxy, `host: true` (Codespaces) | `client/vite.config.ts`, `client/src/styles.css` |
| Vitest + supertest, fresh temp DB per test | `server/test/helpers.ts` (`setupTestDb` → `mkdtemp` + new file, removed in `afterEach`) |
| Root scripts `seed`, `dev`, `test`, `reset` | `package.json` |

### Data model & seed

| Requirement | Where |
|---|---|
| `products` with `price_paise INTEGER`, `stock CHECK (stock >= 0)` | `server/src/db.ts`; test *"the database itself refuses negative stock"* |
| `orders.reference UNIQUE` (`ORD-0001`), status, total, timestamps | `server/src/db.ts`, `formatReference()` in `service.ts`; test *"issues sequential, unique references"* |
| `order_items` price snapshot | `service.ts` `insertItem`; test *"snapshots the unit price"* |
| `order_events` history | `service.ts` (creation + each transition); test *"PLACED -> PACKED -> SHIPPED records history"* |
| Money in paise, ₹ only in UI | all API fields `*Paise`; `client/src/format.ts`; `format.test.ts` |
| Seed: idempotent, synthetic, ≥6 products, one stock 0, one stock 2 | `server/src/seedData.ts` (8 products), `upsertProducts` `ON CONFLICT DO NOTHING`; `seed.test.ts` |

### Business rules

| Rule | Implementation | Tests |
|---|---|---|
| 1. Validate non-empty, positive-integer qty, products exist, merge duplicates | `schemas.ts` `placeOrderSchema`; `placeOrder()` merge + `UNKNOWN_PRODUCT` | `validation.test.ts`; *"merges duplicate productIds"*, *"checks merged quantities against stock"* |
| 1. One transaction, conditional decrement per line, any 0-row → throw → full rollback | `placeOrder()`: `reserveStock` (`… WHERE id = ? AND stock >= ?`), `tx.immediate()` | *"A=5, B=0 … no order created"*, *"lists EVERY unavailable item"* (C's successful decrement rolled back), *"a rolled-back (409) order leaves nothing behind after a restart"* |
| 1. Total computed server-side from DB prices | `placeOrder()` `const total = …price_paise…` | *"deducts stock, computes the total…"*, *"ignores any price or total sent by the client"* |
| 1. 409 listing every unavailable item (name, requested, available) | `INSUFFICIENT_STOCK` with `details.items` | *"lists EVERY unavailable item, not just the first"* |
| 2. State machine; single transitions map; everything else 409 with clear message | `stateMachine.ts` `TRANSITIONS`, `describeInvalidTransition`; `applyTransition()` | `stateMachine.test.ts`; `transitions.test.ts` named cases + 16-pair matrix + messages |
| 2. API returns `allowedNextStatuses` | `buildDetail()` and `listOrders()` | *"PLACED -> PACKED -> SHIPPED … exposes allowed actions"*, `listOrders.test.ts` |
| 3. Cancel restores stock exactly once (conditional UPDATE, restore only if 1 row changed) | `applyTransition()`: `UPDATE orders … WHERE id = ? AND status = ?`, `changes !== 1` → 409, then restore | *"order 2xA, cancel -> A=5; cancel again -> 409, A still 5"*, *"two simultaneous cancel requests"*, *"two separate DB connections"*, *"a stale snapshot is rejected…"* |
| 4. Every transition is a conditional UPDATE on current status | same `applyTransition()` for all transitions | *"a stale PACKED click after someone else already packed is rejected"* |
| 5. Orders and stock survive restart | file DB + WAL, idempotent schema, graceful close in `index.ts` | `persistence.test.ts` |

### API

| Endpoint | Where | Tests |
|---|---|---|
| `GET /api/products` | `app.ts`, `products/service.ts` | `placeOrder.test.ts` (stock after order) |
| `GET /api/orders?search=&status=` (partial, case-insensitive) | `listOrders()` | `listOrders.test.ts` |
| `GET /api/orders/:reference` (items with names, qty, unit price, line totals, total, status, allowedNextStatuses, events) | `getOrder()` / `buildDetail()` | `placeOrder.test.ts` (full shape), `persistence.test.ts` |
| `POST /api/orders` | `placeOrder()` | `placeOrder.test.ts`, `validation.test.ts` |
| `POST /api/orders/:reference/transitions` | `transitionOrder()` | `transitions.test.ts` |
| Error shape `{error:{code,message,details?}}`; 400 / 404 / 409 | `errors.ts`, error handler in `app.ts` | `validation.test.ts` (*"error shape for other routes"*, malformed JSON), all 409 tests |

### UI

| Requirement | Where | Tests |
|---|---|---|
| Two tabs: New Order, Orders | `App.tsx` | component tests switch tabs |
| Catalogue: name, price, stock; out-of-stock marked + add disabled; qty capped at stock | `Catalogue.tsx`, `cart.ts` | *"…out-of-stock items disabled"*, *"caps quantity at available stock…"*, `cart.test.ts` |
| Cart: edit qty, remove, live total, no double submit | `CartPanel.tsx`, `NewOrderPage.tsx` (`inFlight` ref + disabled button) | *"caps quantity … live total"*, *"never double-submits"* |
| Success: reference, clear cart, refresh stock | `NewOrderPage.tsx` | *"on success shows the reference, clears the cart and refreshes stock"* |
| Failure: show which items failed and why, keep cart | `CartPanel.tsx` alert + highlighted lines | *"on 409 shows every failed item … keeps the cart"* |
| Orders list: search, status filter, status badges | `OrdersPage.tsx`, `StatusBadge.tsx` | *"filters by status and searches by reference"* |
| Detail: items, qty, totals, status, history; only allowed actions; confirm cancel; inline errors; refresh stock after cancel | `OrderDetailPanel.tsx`; `App.tsx` `onOrderChanged` → `productsState.reload()` | `OrdersPage.test.tsx` (all six tests) |
| Loading, empty and error states everywhere | `States.tsx`, used by every view | *"shows a loading state…"*, *"shows an error state with retry…"*, *"No orders match your filters"* |

### Acceptance examples

| Example | Test |
|---|---|
| Successful placement: stock deducted, correct total | `server/test/placeOrder.test.ts` → *"deducts stock, computes the total from DB prices and returns the order"* |
| A=5, B=0; order 2×A + 1×B → 409, A still 5, no order created | `server/test/placeOrder.test.ts` → *"A=5, B=0: ordering 2xA + 1xB -> 409, A still 5, no order created"* |
| Order 2×A, cancel → A=5; cancel again → 409, A still 5 | `server/test/transitions.test.ts` → *"order 2xA, cancel -> A=5; cancel again -> 409, A still 5"* |
| Invalid: PLACED→SHIPPED, SHIPPED→CANCELLED, CANCELLED→PACKED rejected | `server/test/transitions.test.ts` → *"invalid transitions are rejected with 409"* (`it.each`) + full matrix |
| Validation: empty items, qty 0 / negative / decimal, unknown product | `server/test/validation.test.ts` |
| Persistence: place, close DB, reopen file, data intact | `server/test/persistence.test.ts` → *"place order, close DB, reopen the file…"* |
| Search + status filter | `server/test/listOrders.test.ts` |
