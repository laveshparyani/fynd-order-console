# Commerce Order Console

A small full-stack console for operations staff. You can place orders against live stock and move them through a fulfilment workflow: **PLACED → PACKED → SHIPPED**, or **CANCELLED**.

The server enforces every business rule:

- Stock never oversells or goes negative.
- A failed order leaves nothing behind.
- Cancelling returns stock **exactly once**, even if several people (or processes) click at the same moment.

Fynd Hiring Hackathon, Full Stack SDE 1.

| Failed order (409) | Cancelled, stock restored |
|---|---|
| ![Failed order: 409 lists the unavailable item, cart is kept](docs/screenshots/failed-order.png) | ![Cancelled order: notice lists returned stock, catalogue shows it back](docs/screenshots/cancelled-stock-restored.png) |

| Filtered order list | Order detail with history |
|---|---|
| ![Orders filtered by status and reference](docs/screenshots/filtered-orders.png) | ![Shipped order with full status history](docs/screenshots/order-detail-history.png) |

More screenshots: [new order / cart](docs/screenshots/new-order.png), [cancel confirmation](docs/screenshots/cancel-confirm.png), [second cancel → 409](docs/screenshots/second-cancel-409.png).
There's also a video talk-track: [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md).

---

## Contents

1. [Requirements](#requirements)
2. [Install, seed, run, test, reset](#install-seed-run-test-reset)
3. [GitHub Codespaces](#github-codespaces)
4. [Verify it yourself (click by click)](#verify-it-yourself-click-by-click)
5. [API](#api)
6. [How the business rules are enforced](#how-the-business-rules-are-enforced)
7. [Project layout & data model](#project-layout--data-model)
8. [Testing](#testing)
9. [Design decisions](#design-decisions)
10. [Assumptions](#assumptions)
11. [Known gaps / not tested](#known-gaps--not-tested)
12. [Requirements checklist](#requirements-checklist)

---

## Requirements

| Tool | Version | Why |
|---|---|---|
| **Node.js** | **20.19 or newer** (20.x LTS or 22.x) | Vite 7 needs ≥ 20.19. Verified on Node 20.20.2 and in CI on Node 20 and 22 |
| **npm** | **10 or newer** | npm workspaces + the committed lockfile. Verified with npm 10.9.9 |
| OS | Linux, macOS, Windows | `better-sqlite3` ships prebuilt binaries. On unusual platforms it compiles and needs Python 3, `make` and a C++ compiler |

Check your versions with `node -v` and `npm -v`. An `.nvmrc` is included, so with nvm you can run `nvm use`.

> [!WARNING]
> **Do not delete `package-lock.json`.**
>
> - It pins the exact dependency tree that was verified on Node 20 + npm 10.
> - npm 10 has a resolver bug with Vitest 4's optional peer dependencies. Without a lockfile, `npm install` fails with `Cannot read properties of null (reading 'edgesOut')`. With the lockfile, `npm install` and `npm ci` work normally.
> - If you deleted it by accident, restore it with `git checkout package-lock.json`.
> - If you really need to regenerate it, use npm 11: `npx npm@11 install`.

---

## Install, seed, run, test, reset

Run every command from the **repo root**. One install covers both workspaces (`server` and `client`).

```bash
git clone --branch main https://github.com/laveshparyani/fynd-order-console.git
cd fynd-order-console

npm install        # 1. install everything (server + client) from the lockfile
npm run seed       # 2. create server/data/app.db and insert the 8 demo products (idempotent)
npm run dev        # 3. start API on :4000 and UI on :5173 (dev also runs seed first)
```

Open **http://localhost:5173**. Stop the app with **Ctrl + C**.

```bash
npm test           # 4. all tests: server (96) + client (27), roughly 10–20 s
npm run reset      # 5. remove all orders and restore the catalogue to seed state
```

| Script | What it does |
|---|---|
| `npm run seed` | Inserts any missing seed products. Running it again changes nothing and **never** overwrites live stock |
| `npm run dev` | Runs `seed`, then starts the server (`tsx watch`) and the client (Vite) together |
| `npm test` | Runs the server tests (Vitest + supertest, a fresh temp DB per test), then the client tests (Vitest + Testing Library) |
| `npm run reset` | In one transaction: deletes all orders, items, history and products, resets the id counters, then re-seeds. Safe while the app is running. Afterwards product ids are 1–8 and the next order is `ORD-0001` |
| `npm run typecheck` | `tsc --noEmit` for both workspaces |
| `npm run build` | Production build of the client |

Optional environment variables: `PORT` (API port, default `4000`, and the Vite proxy follows it), `DB_PATH` (default `server/data/app.db`), `LOG_REQUESTS=0` (turns off per-request logs).

### Seeded catalogue (ids after `npm run reset`)

| id | Product | Price | Stock | Used in the demos as |
|---|---|---|---|---|
| 1 | Classic Cotton T-Shirt | ₹499.00 | 25 | |
| 2 | Slim Fit Indigo Jeans | ₹1,799.00 | 12 | |
| 3 | White Canvas Sneakers | ₹2,499.00 | **2** | low stock |
| 4 | Navy Baseball Cap | ₹349.00 | **0** | **B** (out of stock) |
| 5 | Grey Pullover Hoodie | ₹1,299.00 | 8 | |
| 6 | Ankle Socks (3-pack) | ₹299.50 | 40 | |
| 7 | Everyday Daypack | ₹1,999.00 | **5** | **A** (stock 5) |
| 8 | Steel Water Bottle 750ml | ₹649.50 | 15 | |

---

## GitHub Codespaces

1. On GitHub, click **Code → Codespaces → Create codespace on main**.
2. In the Codespace terminal, check the versions with `node -v` (must be ≥ 20.19) and `npm -v` (≥ 10). If Node is older, run `nvm install 20 && nvm use 20`.
3. Run `npm install`.
4. Run `npm run dev`.
5. When the pop-up says *"Your application running on port 5173 is available"*, click **Open in Browser**. Alternatively, open the **Ports** tab and click the globe icon next to **5173**.

You don't need to forward port 4000. The browser only talks to Vite (port 5173), and Vite proxies `/api` to Express inside the Codespace. Vite listens on all interfaces (`host: true`) and accepts `*.app.github.dev` host names (`client/vite.config.ts`). The `curl` commands below also work in the Codespace terminal, because they target `localhost:4000` inside the container.

---

## Verify it yourself (click by click)

Start from a clean state:

1. Run `npm run reset`.
2. Run `npm run dev`.
3. Open http://localhost:5173.

### Acceptance example 1: A=5, B=0; order 2×A + 1×B → 409, A still 5, no order created

Here **A = Everyday Daypack** (id 7, stock 5) and **B = Navy Baseball Cap** (id 4, stock 0).

**In the UI**, you cannot add B. Its button reads *Unavailable* and is disabled, so the UI never sends a request that would obviously fail. To send the exact acceptance request to the server, open a second terminal and run:

```bash
curl -s -X POST localhost:4000/api/orders -H 'content-type: application/json' \
  -d '{"items":[{"productId":7,"quantity":2},{"productId":4,"quantity":1}]}'
```

Expected response: **409**.

```json
{"error":{"code":"INSUFFICIENT_STOCK","message":"Not enough stock for: Navy Baseball Cap (requested 1, available 0).",
 "details":{"items":[{"productId":4,"sku":"CAP-BASEBALL-NVY","name":"Navy Baseball Cap","requested":1,"available":0}]}}}
```

Then check that nothing changed:

1. In the browser, on **New Order**, click **Refresh stock**. *Everyday Daypack* still shows **5 in stock**: the 2 units reserved inside the transaction were rolled back.
2. Click **Orders**. The list shows *"No orders yet"*: no order was created.

**The same rule seen through the UI (stock taken by someone else):**

1. On **New Order**, click *Add to cart* twice on **Everyday Daypack** and twice on **White Canvas Sneakers** (stock 2).
2. In the terminal, run this to simulate another staff member buying one sneaker:
   ```bash
   curl -s -X POST localhost:4000/api/orders -H 'content-type: application/json' -d '{"items":[{"productId":3,"quantity":1}]}'
   ```
3. In the browser, click **Place order**. A red box appears: *"Order not placed: some items are not available. **White Canvas Sneakers**: you asked for 2, only 1 available."*
   - The cart is kept, and the sneakers line is highlighted.
   - *Everyday Daypack* still shows **5 in stock**.
   - *Place order* stays disabled until you fix the quantities.
4. Click **Adjust cart to available stock**, then **Place order**. A green banner shows *"Order ORD-000N placed"*, the cart empties, and the stock updates.

### Acceptance example 2: order 2×A, cancel → A=5; cancel again → 409, A still 5

1. Run `npm run reset` (it's safe while the app is running). In the browser, on **New Order**, click **Refresh stock**.
2. Click *Add to cart* twice on **Everyday Daypack**, then click **Place order**. You get *"Order ORD-0001 placed"*, and the Daypack now shows **Only 3 left**.
3. **Before cancelling**, open a **second browser tab** at http://localhost:5173. Go to **Orders → ORD-0001** and leave the tab as it is. It is now a stale view that still offers *Cancel order*.
4. In the **first tab**:
   1. Click **Orders**, then **ORD-0001**, then **Cancel order**. An inline confirmation appears.
   2. Click **Yes, cancel order**. The badge becomes *Cancelled*, the notice says *"Order cancelled. Returned to stock: 2 × Everyday Daypack."*, and the history shows *Placed → Cancelled*.
   3. Click **New Order**. *Everyday Daypack* shows **5 in stock**.
5. **Cancel again** in the **second tab**: click **Cancel order**, then **Yes, cancel order**.
   - The server answers **409**, and the panel shows *"Order is already cancelled."* inline.
   - The panel then reloads with no actions left.
   - On New Order, *Everyday Daypack* is **still 5**.

The same second cancel from the terminal:

```bash
curl -s -X POST localhost:4000/api/orders/ORD-0001/transitions -H 'content-type: application/json' -d '{"to":"CANCELLED"}'
# {"error":{"code":"INVALID_TRANSITION","message":"Order is already cancelled.","details":{"from":"CANCELLED","to":"CANCELLED","allowedNextStatuses":[]}}}
curl -s localhost:4000/api/products | grep -o '"name":"Everyday Daypack","pricePaise":199900,"stock":[0-9]*'
# "name":"Everyday Daypack","pricePaise":199900,"stock":5
```

### Restart persistence

1. Place an order in the UI, e.g. 1 × Grey Pullover Hoodie (stock 8 → 7). On **Orders**, click it and then **Mark as packed**.
2. In the terminal running `npm run dev`, press **Ctrl + C**. Wait for `[server] SIGINT received, shutting down`.
3. Run `npm run dev` again. The startup seed prints `inserted 0 new product(s)`: it does not reset anything.
4. Reload the browser:
   - The order is still on **Orders** with status **Packed**.
   - Its history still shows *Order placed* and *Placed → Packed*.
   - On **New Order**, *Grey Pullover Hoodie* still shows **7 in stock**.

Everything lives in the SQLite file `server/data/app.db` (WAL mode). An automated version of this check runs in `server/test/persistence.test.ts`.

### Other things worth clicking

- **State machine:** a *Placed* order shows only **Mark as packed** and **Cancel order**. A *Packed* order shows only **Mark as shipped** and **Cancel order**. *Shipped* and *Cancelled* orders show *"No further actions are available."*
- **Order list rows** read e.g. *"2 products · 3 units"*: distinct products vs total quantity.
- **Search and filter:** on **Orders**, type `0001` or `ord-00` (partial and case-insensitive), and pick a status. *Clear filters* appears when nothing matches.
- **Quantity cap:** in the cart, type `99` into a quantity box. It clamps to the stock. The + button disables at the stock limit.

---

## API

Base path `/api`. JSON in and out. **Money is always integer paise** (`49900` = ₹499.00).

| Method & path | Purpose | Success | Errors |
|---|---|---|---|
| `GET /api/products` | Catalogue with live stock | 200 `{products: Product[]}` | — |
| `GET /api/orders?search=&status=` | List orders, newest first. `search` = partial, case-insensitive reference match. `status` = exact status (empty = all) | 200 `{orders: OrderSummary[]}`, each with `productCount` (distinct products) and `unitCount` (total quantity) | 400 bad `status` |
| `GET /api/orders/:reference` | Full order: items (name, qty, unit price, line total), total, status, `allowedNextStatuses`, `events` | 200 `{order: OrderDetail}` | 404 |
| `POST /api/orders` | Place an order `{items:[{productId, quantity}]}` | 201 `{order: OrderDetail}` | 400 validation / unknown product, 409 insufficient stock |
| `POST /api/orders/:reference/transitions` | Change status `{to}` | 200 `{order: OrderDetail}` | 400 bad `to`, 404, 409 invalid transition / lost race |
| `GET /api/health` | Liveness | 200 `{ok: true}` | — |

**Every error uses the same shape**: `{"error": {"code": "...", "message": "...", "details": ...}}`. `details` is optional.

| HTTP | `code` | `details` |
|---|---|---|
| 400 | `VALIDATION_ERROR` | `[{path, message}]`, one entry per invalid field |
| 400 | `UNKNOWN_PRODUCT` | `{productIds: [...]}` with every unknown id |
| 400 | `INVALID_JSON` | — |
| 404 | `ORDER_NOT_FOUND`, `ROUTE_NOT_FOUND` | — |
| 409 | `INSUFFICIENT_STOCK` | `{items: [{productId, sku, name, requested, available}]}` with **every** unavailable item |
| 409 | `INVALID_TRANSITION` | `{from, to, allowedNextStatuses}` |
| 409 | `STATUS_CHANGED` | `{expected, actual, to}`: someone changed the order first |
| 413 | `PAYLOAD_TOO_LARGE` | — |
| 500 | `INTERNAL_ERROR` | — (details are logged on the server, never sent) |

### Sample requests and responses

**Place an order (201):**

```bash
curl -s -X POST localhost:4000/api/orders -H 'content-type: application/json' \
  -d '{"items":[{"productId":1,"quantity":2},{"productId":6,"quantity":1},{"productId":1,"quantity":1}]}'
```

```json
{"order":{
  "reference":"ORD-0001","status":"PLACED","totalPaise":179650,
  "createdAt":"2026-11-28T08:00:00.000Z","updatedAt":"2026-11-28T08:00:00.000Z",
  "allowedNextStatuses":["PACKED","CANCELLED"],
  "items":[
    {"productId":6,"sku":"SOCK-ANKLE-3PK","name":"Ankle Socks (3-pack)","quantity":1,"unitPricePaise":29950,"lineTotalPaise":29950},
    {"productId":1,"sku":"TEE-CLASSIC-BLK","name":"Classic Cotton T-Shirt","quantity":3,"unitPricePaise":49900,"lineTotalPaise":149700}],
  "events":[{"fromStatus":null,"toStatus":"PLACED","at":"2026-11-28T08:00:00.000Z"}]}}
```

The two T-shirt lines were merged into quantity 3. The total, 3 × 49900 + 29950 = 179650 paise (₹1,796.50), comes from database prices.

**Validation error (400):**

```bash
curl -s -X POST localhost:4000/api/orders -H 'content-type: application/json' -d '{"items":[{"productId":1,"quantity":1.5}]}'
```

```json
{"error":{"code":"VALIDATION_ERROR","message":"Invalid order request.","details":[{"path":"items.0.quantity","message":"quantity must be a whole number"}]}}
```

**Unknown product (400):** `{"items":[{"productId":999,"quantity":1}]}` returns

```json
{"error":{"code":"UNKNOWN_PRODUCT","message":"Unknown product: 999.","details":{"productIds":[999]}}}
```

**Insufficient stock (409):** see [acceptance example 1](#acceptance-example-1-a5-b0-order-2a--1b--409-a-still-5-no-order-created).

**Transition (200 / 409):**

```bash
curl -s -X POST localhost:4000/api/orders/ORD-0001/transitions -H 'content-type: application/json' -d '{"to":"PACKED"}'
# 200 {"order":{"reference":"ORD-0001","status":"PACKED","allowedNextStatuses":["SHIPPED","CANCELLED"], ... ,
#      "events":[{"fromStatus":null,"toStatus":"PLACED",...},{"fromStatus":"PLACED","toStatus":"PACKED",...}]}}

curl -s -X POST localhost:4000/api/orders/ORD-0001/transitions -H 'content-type: application/json' -d '{"to":"PLACED"}'
# 409 {"error":{"code":"INVALID_TRANSITION","message":"A packed order cannot be changed to placed. It can only be changed to shipped or cancelled.",
#      "details":{"from":"PACKED","to":"PLACED","allowedNextStatuses":["SHIPPED","CANCELLED"]}}}
```

**List with filters (200):**

```bash
curl -s 'localhost:4000/api/orders?search=ord-00&status=PACKED'
```

```json
{"orders":[{"reference":"ORD-0001","status":"PACKED","totalPaise":179650,"productCount":2,"unitCount":4,
            "createdAt":"…","updatedAt":"…","allowedNextStatuses":["SHIPPED","CANCELLED"]}]}
```

---

## How the business rules are enforced

All rule logic lives in **`server/src/orders/service.ts`**, with the state machine in **`server/src/orders/stateMachine.ts`**. The client never sends prices or totals, and the server trusts nothing it receives.

### Rule 1: placing an order is all-or-nothing (`placeOrder`)

1. **Validate** with zod (`server/src/orders/schemas.ts`):
   - `items` must be a non-empty array of at most 100 lines.
   - `productId` must be a positive integer.
   - `quantity` must be an integer from 1 to 10,000. Strings, decimals, `0`, negatives and `null` are rejected with 400.
2. **Merge duplicate productIds**: `[{7,2},{7,1}]` becomes `{7,3}`, and the merged quantity is what gets checked.
3. Then, in **one `IMMEDIATE` transaction**:
   - Load every product. Any unknown id → **400 `UNKNOWN_PRODUCT`**, before stock is touched.
   - For each line, run `UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?`. If it changes 0 rows, record that line as unavailable. Every line is attempted, so the error can list all of them.
   - If anything is unavailable, **throw** `409 INSUFFICIENT_STOCK`. Throwing rolls back the whole transaction, including decrements that succeeded. Result: no order, no items, no events, no stock change.
   - Compute the total from **DB prices** read inside the transaction.
   - Insert the order (`ORD-0001`…), the items with a `unit_price_paise` snapshot, and a `NULL → PLACED` event.

`IMMEDIATE` takes SQLite's write lock up front, so concurrent orders are serialised and can never act on stale stock. As a last line of defence, `CHECK (stock >= 0)` makes the database itself reject negative stock.

### Rule 2: one transitions map

```ts
export const TRANSITIONS = Object.freeze({
  PLACED:    ['PACKED', 'CANCELLED'],
  PACKED:    ['SHIPPED', 'CANCELLED'],
  SHIPPED:   [],
  CANCELLED: [],
});
```

Everything is derived from this map:

- validation (`canTransition`)
- error messages (`describeInvalidTransition`)
- the SQL guard (`sourceStatuses`)
- `allowedNextStatuses` in every response, which the UI renders as the only available buttons

Skipping a step, going backwards, leaving a final status, or setting the same status again all return **409 `INVALID_TRANSITION`** with a clear message, e.g. *"A placed order cannot be changed to shipped. It can only be changed to packed or cancelled."*, *"Order is already cancelled."* or *"A shipped order cannot be changed to packed. Shipped is a final status."* Messages always use readable status names. The raw enum values (`PLACED`, …) appear only in the machine-readable `details`.

### Rules 3 and 4: conditional updates and exactly-once stock restore (`applyTransition`)

Inside an `IMMEDIATE` transaction, the order is loaded and checked against the map, then:

```sql
UPDATE orders SET status = :to, updated_at = :now
 WHERE id = :id
   AND status = :statusJustValidated              -- stale view / concurrent change → 0 rows
   AND status IN (:legal sources of :to)          -- for a cancel: status IN ('PLACED','PACKED')
```

- **0 rows changed** means someone else changed the order first. The response is **409 `STATUS_CHANGED`**: *"Order ORD-0001 is no longer placed (it is now cancelled). Refresh and try again."*
- **Stock is restored only when that UPDATE changed exactly 1 row**, in the same transaction, by adding each `order_items.quantity` back to its product. A second cancel either fails the map check (`CANCELLED → CANCELLED`) or changes 0 rows. Either way it returns 409 and stock is untouched.
- Every transition, not just cancel, goes through this same conditional UPDATE and writes an `order_events` row.

### Rule 5: durability

- The database is the SQLite file `server/data/app.db`, with `journal_mode=WAL`, `foreign_keys=ON` and `busy_timeout=5000`.
- The schema uses `CREATE TABLE IF NOT EXISTS`, so a restart never wipes data.
- On SIGINT/SIGTERM the server closes the DB cleanly.

---

## Project layout & data model

```
.
├── package.json              # npm workspaces (server, client) + root scripts; engines node>=20.19, npm>=10
├── package-lock.json         # DO NOT DELETE (see Requirements)
├── .github/workflows/ci.yml  # typecheck + test + build on Node 20 and 22
├── docs/                     # screenshots, WALKTHROUGH.md
├── server/
│   ├── src/
│   │   ├── index.ts          # opens DB, starts HTTP server, graceful shutdown
│   │   ├── app.ts            # createApp(db): routes, request log, error handler
│   │   ├── db.ts             # openDb(): schema, WAL, FK, busy timeout
│   │   ├── errors.ts         # AppError → {error:{code,message,details?}}
│   │   ├── maintenance.ts    # seedDatabase / resetDatabase
│   │   ├── seedData.ts       # 8 synthetic products
│   │   ├── orders/           # stateMachine.ts, schemas.ts, service.ts
│   │   ├── products/         # service.ts
│   │   └── scripts/          # seed.ts, reset.ts
│   └── test/                 # API, rule, race, persistence tests (+ fixtures/raceWorker.ts)
└── client/
    └── src/
        ├── App.tsx           # tabs: New Order, Orders
        ├── api.ts            # typed fetch wrapper, ApiError
        ├── cart.ts           # pure cart rules (capped at stock, totals, fit-to-stock)
        ├── format.ts         # paise → "₹1,23,456.78", labels
        ├── hooks.ts          # useProducts, useDebouncedValue
        └── components/       # Catalogue, CartPanel, NewOrderPage, OrdersPage, OrderDetailPanel, …
```

```sql
products     (id, sku UNIQUE, name, price_paise INTEGER CHECK >= 0, stock INTEGER CHECK (stock >= 0))
orders       (id, reference UNIQUE, status CHECK IN (PLACED,PACKED,SHIPPED,CANCELLED), total_paise, created_at, updated_at)
order_items  (order_id FK, product_id FK, quantity CHECK > 0, unit_price_paise)   -- PK (order_id, product_id); price snapshot
order_events (id, order_id FK, from_status NULL|status, to_status, at)          -- history; creation = NULL → PLACED
```

Money is integer paise in the DB and the API. It becomes ₹ only in the UI, through `Intl.NumberFormat('en-IN')` in `client/src/format.ts`.

---

## Testing

```bash
npm test                 # everything: 96 server tests + 27 client tests
npm test -w server       # API + business rules only
npm test -w client       # UI logic + components only
```

- **Server tests** call the real Express app with supertest. Each test gets a **brand-new SQLite file** in its own temp directory, deleted afterwards (`server/test/helpers.ts`). The tests use real file-backed WAL databases, not mocks or `:memory:`, so the persistence and multi-connection tests exercise the same code path as production.
- **Multi-process race tests** spawn 8 OS processes. Each opens its own connection to the same file and fires at the same instant.
- **Client tests** render the real `<App/>` with Testing Library + jsdom, drive it with `user-event`, and stub `fetch` with a small router (`client/src/test/fakeApi.ts`).

| File | What it proves |
|---|---|
| `server/test/placeOrder.test.ts` | Successful placement (stock deducted, total from DB prices, price snapshot, history), exact-stock boundary, duplicate merge, client prices ignored, sequential references, **A=5/B=0 → 409, A still 5, no order**, *every* unavailable item listed, failed orders don't consume a reference, back-to-back orders for the last units, DB `CHECK` backstop |
| `server/test/transitions.test.ts` | Happy path + history, **2×A, cancel → A=5, cancel again → 409, A still 5**, cancel from PACKED, multi-line restore, only the cancelled order's quantities restored, concurrent cancels (HTTP and two connections), stale-snapshot guard for cancel and pack, the three named invalid transitions, **all 16 status pairs checked against the map**, messages, 400/404 |
| `server/test/multiProcess.test.ts` | 8 processes cancel the same order: exactly 1 wins and stock is restored once. 8 processes buy the last 2 units: exactly 2 orders and stock 0 |
| `server/test/validation.test.ts` | Empty or missing items; quantity 0 / negative / decimal / string / null / huge; bad productIds; unknown products (all listed, nothing changed); every invalid line reported; malformed JSON; 404s; bad status filter; 413; >100 lines; 500 without leaking internals |
| `server/test/persistence.test.ts` | Place order, close DB, reopen file: order, items, history, stock and reference sequence intact, rules still enforced. Rolled-back orders leave nothing. WAL + FK on |
| `server/test/listOrders.test.ts` | Newest first; distinct-product and unit counts; partial, case-insensitive, trimmed search; LIKE wildcards escaped; status filter; search + status combined; empty results |
| `server/test/seed.test.ts`, `maintenance.test.ts` | ≥6 products incl. stock 0 and stock 2; seed idempotent and never overwrites stock; reset clears orders, restores stock, ids restart at 1, safe with a second open connection |
| `server/test/stateMachine.test.ts` | Exact map contents, only 4 of 16 pairs allowed, no self-transitions, immutability, `sourceStatuses`, messages |
| `client/src/components/NewOrderPage.test.tsx` | Loading → catalogue; out-of-stock disabled; load error + retry; quantity capped at stock; live total; **no double submit**; success (reference, cart cleared, stock refreshed, no prices sent); 409 (each item listed, cart kept, submit blocked, fit-to-stock) |
| `client/src/components/OrdersPage.test.tsx` | Detail with totals + history; only allowed actions; none on final statuses; **confirm before cancel**; success notices incl. returned stock; inline 409 + detail and list refresh; Refresh button; filter + search + empty state |
| `client/src/cart.test.ts`, `format.test.ts`, `api.test.ts` | Cart rules; ₹ formatting with Indian grouping; "2 products · 3 units" labels; ApiError parsing, network errors, query building |

---

## Design decisions

- **SQLite via better-sqlite3 (synchronous) with `IMMEDIATE` transactions.** A transaction runs start to finish without yielding to the event loop, and `IMMEDIATE` serialises writers across connections and processes. That makes the stock rules correct without row locks or retry loops (proven by `multiProcess.test.ts`). On Postgres, the same conditional `UPDATE … WHERE stock >= ?` / `WHERE status = ?` statements would work unchanged.
- **Conditional UPDATEs, not read-then-write.** Correctness doesn't depend on what was read earlier: the `WHERE` clause re-checks stock or status at write time, and `changes` tells us whether we won.
- **Attempt every line before throwing**, so a 409 lists *every* unavailable item rather than only the first. The rollback guarantee is identical, because the throw happens inside the transaction.
- **One transitions map** drives validation, messages, the SQL guard and the UI buttons. Adding a status is a one-line change.
- **Two distinct 409 codes.** `INVALID_TRANSITION` means *never allowed from this status*. `STATUS_CHANGED` means *someone beat you to it, refresh*. The UI handles both the same way: show the message inline, then reload the order and list.
- **Price snapshot** in `order_items.unit_price_paise`, so later price changes never alter existing orders.
- **Readable references** (`ORD-0001`): `MAX(id)+1`, computed inside the write-locked transaction and backed by a `UNIQUE` constraint. Rolled-back orders don't consume a number.
- **The UI prevents mistakes, but the server decides.** The UI caps quantities, hides invalid actions, disables submit while in flight (button + ref guard) and blocks submit when the cart exceeds known stock. The server still re-validates everything.
- **Reset deletes rows, not the file.** That makes it safe while the server holds the DB open, and it gives stable demo ids.
- **Vite proxy instead of CORS.** The client has no hard-coded server URL, which is also what makes Codespaces work without extra configuration.

## Assumptions

- An **unknown productId is a 400** (invalid request body), not a 404. The URL resource exists.
- **Quantity per line is capped at 10,000** and an order at 100 lines. That's enough for a console and keeps integer maths far from overflow.
- **Status values are case-sensitive** (`PACKED`, not `packed`). Reference lookups are case-insensitive.
- **Stock is reserved at placement**, and shipping doesn't touch stock. Only cancel (from PLACED or PACKED) returns it.
- **Seeding never overwrites live stock**. Use `npm run reset` to restore the catalogue.
- **Single currency (INR)**. Prices are stored as paise. Taxes, discounts and shipping are out of scope.
- No login, payments, Docker or deployment, as the brief requires.

## Known gaps / not tested

- **No automated browser end-to-end suite** in the repo. The UI is tested with component tests in jsdom. I also checked the full flow manually in Chromium, which is how the screenshots were made, but Firefox and Safari were not tested.
- **The Codespaces flow** is configured (`host: true`, `allowedHosts`, proxy) but was not run inside an actual Codespace during development.
- **Windows and macOS** were not tested. Development and CI ran on Linux only.
- **No idempotency key on `POST /api/orders`.** If a client retries after a network timeout, it could create a duplicate order. The UI's double-submit guard only covers clicks.
- **No pagination** on the orders list, and **no real-time updates**. Other staff members' changes appear after *Refresh*, or immediately when an action hits a 409.
- **No migrations framework.** The schema is created idempotently. A schema change would need a migration step or a fresh database.
- **No audit "actor"** on history events, because there are no logins.
- **Not load-tested.** The design is single-node by nature (SQLite, one writer at a time).
- **Accessibility:** semantic roles and labels, keyboard focus styles and reduced-motion handling are in place, but no formal audit was done.

---

## Requirements checklist

### Stack

| Requirement | Where |
|---|---|
| npm workspaces, single root `npm install` | `package.json` (`workspaces`), one `package-lock.json` |
| Node 20, TS, Express, better-sqlite3 file DB `server/data/app.db` in WAL, zod | `server/package.json`, `server/src/db.ts`, `server/src/orders/schemas.ts`; verified on Node 20.20.2 + npm 10.9.9 and in CI (20, 22) |
| React + TS + Vite, plain CSS, `/api` proxy, `host: true` | `client/vite.config.ts`, `client/src/styles.css` |
| Vitest + supertest, fresh temp DB per test | `server/test/helpers.ts` |
| Root scripts `seed`, `dev`, `test`, `reset` | `package.json` |

### Data model & seed

| Requirement | Where / test |
|---|---|
| `products` with integer paise, `CHECK (stock >= 0)` | `server/src/db.ts`; *"the database itself refuses negative stock"* |
| `orders.reference UNIQUE` (ORD-0001), status, total, timestamps | `db.ts`, `formatReference()`; *"issues sequential, unique references"* |
| `order_items` price snapshot | `placeOrder()`; *"snapshots the unit price"* |
| `order_events` history | `placeOrder()`, `applyTransition()`; *"PLACED -> PACKED -> SHIPPED records history"* |
| Money in paise, ₹ only in UI | API `*Paise` fields; `client/src/format.ts`; `format.test.ts` |
| Seed idempotent, synthetic, ≥6 products, one stock 0, one stock 2 | `seedData.ts`, `maintenance.ts`; `seed.test.ts`, `maintenance.test.ts` |

### Business rules

| Rule | Implementation | Tests |
|---|---|---|
| 1 · validate (non-empty, positive int qty, products exist, merge duplicates) | `schemas.ts`, `placeOrder()` | `validation.test.ts`; *"merges duplicate productIds"*, *"checks merged quantities against stock"* |
| 1 · one transaction, conditional decrement per line, any 0-row → full rollback | `placeOrder()` (`reserveStock`, `tx.immediate()`) | *"A=5, B=0 …"*, *"lists EVERY unavailable item"*, *"a rolled-back (409) order leaves nothing behind after a restart"*, multi-process *"buy the last 2 units"* |
| 1 · total computed server-side from DB prices | `placeOrder()` | *"deducts stock, computes the total…"*, *"ignores any price or total sent by the client"* |
| 1 · 409 lists every unavailable item (name, requested, available) | `INSUFFICIENT_STOCK` | *"lists EVERY unavailable item, not just the first"* |
| 2 · state machine; single map; everything else 409 with clear message | `stateMachine.ts`, `applyTransition()` | `stateMachine.test.ts`, `transitions.test.ts` (named cases + 16-pair matrix + messages) |
| 2 · `allowedNextStatuses` in API, UI shows only valid actions | `buildDetail()`, `listOrders()`, `OrderDetailPanel.tsx` | *"…exposes allowed actions"*, *"only offers the actions allowed by the server"* |
| 3 · cancel restores stock exactly once | `applyTransition()` (`… AND status IN ('PLACED','PACKED')`, restore only if `changes === 1`) | *"order 2xA, cancel -> A=5; cancel again -> 409, A still 5"*, concurrent/two-connection/stale-snapshot tests, multi-process *"cancel the same order at once"* |
| 4 · every transition is a conditional UPDATE on current status | `applyTransition()` | *"a stale PACKED click … is rejected"* |
| 5 · orders and stock survive restart | file DB + WAL, idempotent schema, graceful close | `persistence.test.ts` |

### API

| Endpoint | Where | Tests |
|---|---|---|
| `GET /api/products` | `app.ts`, `products/service.ts` | `placeOrder.test.ts` |
| `GET /api/orders?search=&status=` | `listOrders()` | `listOrders.test.ts` |
| `GET /api/orders/:reference` | `getOrder()` / `buildDetail()` | `placeOrder.test.ts` (full shape), `persistence.test.ts` |
| `POST /api/orders` | `placeOrder()` | `placeOrder.test.ts`, `validation.test.ts` |
| `POST /api/orders/:reference/transitions` | `transitionOrder()` | `transitions.test.ts` |
| Error shape; 400 / 404 / 409 | `errors.ts`, `app.ts` error handler | `validation.test.ts`, all 409 tests |

### UI

| Requirement | Where | Tests |
|---|---|---|
| Two tabs | `App.tsx` | component tests |
| Catalogue: name, price, stock; out-of-stock marked + disabled; qty capped | `Catalogue.tsx`, `cart.ts` | *"…out-of-stock items disabled"*, *"caps quantity at available stock…"*, `cart.test.ts` |
| Cart: edit qty, remove, live total, no double submit | `CartPanel.tsx`, `NewOrderPage.tsx` | *"…live total"*, *"never double-submits"* |
| Success: reference, clear cart, refresh stock | `NewOrderPage.tsx` | *"on success shows the reference…"* |
| Failure: which items and why, keep cart | `CartPanel.tsx` | *"on 409 shows every failed item…"* |
| Orders list: search, status filter, badges | `OrdersPage.tsx`, `StatusBadge.tsx` | *"filters by status and searches by reference"* |
| Detail: items, qty, totals, status, history; only allowed actions; confirm cancel; inline errors; refresh stock after cancel | `OrderDetailPanel.tsx`, `App.tsx` | `OrdersPage.test.tsx` |
| Loading, empty, error states | `States.tsx` | *"shows a loading state…"*, *"…error state with retry"*, *"No orders match your filters"* |

### Acceptance examples

| Example | Automated test | Manual steps |
|---|---|---|
| Successful placement: stock deducted, correct total | `placeOrder.test.ts` → *"deducts stock, computes the total from DB prices…"* | [Example 1, UI path, step 4](#acceptance-example-1-a5-b0-order-2a--1b--409-a-still-5-no-order-created) |
| A=5, B=0; 2×A + 1×B → 409, A still 5, no order | `placeOrder.test.ts` → *"A=5, B=0: …"* | [Acceptance example 1](#acceptance-example-1-a5-b0-order-2a--1b--409-a-still-5-no-order-created) |
| 2×A, cancel → A=5; cancel again → 409, A still 5 | `transitions.test.ts` → *"order 2xA, cancel -> A=5; …"* | [Acceptance example 2](#acceptance-example-2-order-2a-cancel--a5-cancel-again--409-a-still-5) |
| PLACED→SHIPPED, SHIPPED→CANCELLED, CANCELLED→PACKED rejected | `transitions.test.ts` → *"invalid transitions are rejected with 409"* + matrix | [Other things worth clicking](#other-things-worth-clicking) |
| Validation: empty, qty 0/negative/decimal, unknown product | `validation.test.ts` | [Sample requests](#sample-requests-and-responses) |
| Persistence: place, close DB, reopen, intact | `persistence.test.ts` | [Restart persistence](#restart-persistence) |
| Search + status filter | `listOrders.test.ts` | [Other things worth clicking](#other-things-worth-clicking) |

---

Built with AI coding assistance; all code reviewed, tested and understood by me.
