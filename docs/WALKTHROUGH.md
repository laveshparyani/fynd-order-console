# Video walkthrough: talk-track (≈ 8–9 minutes)

This is a script for recording the submission video. Each section lists **what to say**, **what to click** and **what to show**. Section headings name the judging criteria they cover:

| Criterion | Weight | Where in the video |
|---|---|---|
| Completeness & correctness | 35 | §2, §3, §4, §5 (both acceptance examples, state machine, persistence) |
| Technical execution | 25 | §6 (code tour) |
| Testing & reliability | 25 | §4 (stale second cancel), §7 (`npm test`, race tests) |
| Documentation | 15 | §1, §8 (README, checklist) |

Timings are targets. The whole video should land between 7 and 10 minutes.

---

## Before you hit record (not in the video)

1. In a terminal at the repo root, run `npm install` (if not done), then `npm run reset`, then `npm run dev`.
2. Open **two browser tabs** at http://localhost:5173. Call them **Tab 1** and **Tab 2**.
3. Open a **second terminal** at the repo root for `curl` and `npm test`.
4. Open the editor with these files in tabs, in this order:
   1. `server/src/orders/stateMachine.ts`
   2. `server/src/orders/service.ts`
   3. `server/src/db.ts`
   4. `server/test/placeOrder.test.ts`
   5. `server/test/transitions.test.ts`
   6. `server/test/multiProcess.test.ts`
   7. `client/src/components/NewOrderPage.tsx`
   8. `client/src/components/OrderDetailPanel.tsx`
5. Zoom the browser to about 110% and use a large terminal font.
6. Keep these handy to paste:
   ```bash
   curl -s -X POST localhost:4000/api/orders -H 'content-type: application/json' -d '{"items":[{"productId":7,"quantity":2},{"productId":4,"quantity":1}]}'
   curl -s localhost:4000/api/products | grep -o '"name":"Everyday Daypack","pricePaise":199900,"stock":[0-9]*'
   curl -s -X POST localhost:4000/api/orders/ORD-0001/transitions -H 'content-type: application/json' -d '{"to":"CANCELLED"}'
   ```

---

## §1 Intro: 0:00–0:40 (Documentation)

**Say:** "This is the Commerce Order Console. Staff place orders against live stock and move them through PLACED, PACKED, SHIPPED or CANCELLED. The stack is an npm-workspaces monorepo: Express, TypeScript and SQLite on the server, React and Vite on the client. Every rule is enforced on the server inside database transactions. One `npm install`, then `npm run dev`."

**Show:** the README top on GitHub: the screenshots, then scroll briefly past *Requirements* and *Install, seed, run, test, reset*.

---

## §2 New order happy path: 0:40–1:40 (Completeness & correctness)

**Click (Tab 1, New Order):**

1. Point at **Navy Baseball Cap**. **Say:** "Out of stock is clearly marked and the button is disabled."
2. Click *Add to cart* on **White Canvas Sneakers** twice. **Say:** "Stock is 2, so after two the button says *Max in cart*. Quantities are capped at stock."
3. Click *Add to cart* on **Grey Pullover Hoodie**. In the cart, type `99` in its quantity box. **Say:** "It clamps to the 8 in stock." Then click − until it reads 1.
4. **Say:** "The total updates live. It's indicative only, because the server recomputes the real total from database prices."
5. Click **Place order**. **Say:** "The button disables while submitting, so there's no double submit." Point at the green banner showing **ORD-0001**. "The reference is shown, the cart is cleared, and stock refreshed: sneakers are now out of stock, hoodie is 7."

---

## §3 Acceptance example 1: A=5, B=0 → 409: 1:40–3:00 (Completeness & correctness)

**Say:** "Acceptance example 1. A is the Everyday Daypack with stock 5. B is the Navy Cap with stock 0. The UI won't let me add B, so I'll send the exact request to the server from the terminal."

**Click:** in the second terminal, paste the first curl command (2 × product 7 + 1 × product 4).

**Point at the output:** `409`, code `INSUFFICIENT_STOCK`, `details.items` showing the cap with `requested 1, available 0`.

**Say:** "Inside one transaction, the server decremented the daypack first, then the cap's conditional update changed zero rows. The throw rolled back everything."

**Click:** paste the second curl command. It shows `"stock":5`. Then in Tab 1, click **Refresh stock**: Daypack shows **5 in stock**. Click **Orders**: only ORD-0001 is there, and no new order was created.

**Then the UI view of the same rule (≈ 40 s):**

1. Tab 1 → **New Order**. Add **Everyday Daypack** ×2 and **Steel Water Bottle** ×1.
2. In the terminal, simulate another staff member taking all but one daypack:
   ```bash
   curl -s -X POST localhost:4000/api/orders -H 'content-type: application/json' -d '{"items":[{"productId":7,"quantity":4}]}'
   ```
3. Tab 1 → click **Place order**. **Point at** the red box: *"Everyday Daypack: you asked for 2, only 1 available."* **Say:** "Every failing item is listed with what was requested and what's available. The cart is kept and the line highlighted. Nothing was deducted: the bottle is still 15."
4. Click **Adjust cart to available stock**, then **Place order**. The new order succeeds.

---

## §4 Acceptance example 2: cancel restores stock exactly once: 3:00–4:30 (Correctness, Reliability)

1. Tab 1 → **Orders** → click the order you just placed (1 × Daypack + 1 × Bottle). **Say:** "The detail shows items, quantities, unit prices, line totals, status and history. Only the valid actions are offered: *Mark as packed* and *Cancel order*."
2. Click **Mark as packed**. **Point at** the notice and the history row *Placed → Packed*. **Say:** "Now the actions are *Mark as shipped* and *Cancel*. You can't skip a step or go backwards."
3. **Tab 2:** click **Orders**, then **Refresh**. This tab was opened before the order existed, and lists don't auto-update. Click the same order and leave it showing *Cancel order*. **Say:** "This is a second staff member with a screen that's about to go stale."
4. **Tab 1:** click **Cancel order**. **Say:** "Cancel asks for confirmation." Click **Yes, cancel order**. **Point at** *"Order cancelled. Returned to stock: 1 × Everyday Daypack, 1 × Steel Water Bottle 750ml."*
5. Tab 1 → **New Order**. Daypack and bottle are back up. **Say:** "Stock restored."
6. **Tab 2:** click **Cancel order** → **Yes, cancel order**. **Point at** *"Order is already cancelled."* **Say:** "That's the 409. The panel reloads to the real state, and stock is not restored a second time."
7. Terminal: paste the third curl command (cancel `ORD-0001`, which is still *Placed*). It returns 200. Paste it again: **409** `INVALID_TRANSITION`. **Say:** "Same rule over the API."

---

## §5 Restart persistence + filters: 4:30–5:30 (Completeness & correctness)

1. Tab 1 → **Orders**. Type `000` in **Search reference** and choose **Cancelled** in **Status**. **Say:** "Partial, case-insensitive search on the reference, a status filter, and status badges. Each row says, for example, *2 products · 2 units*, so it's clear whether we're counting products or quantity." Clear both filters.
2. First terminal: press **Ctrl + C**. Point at `[server] SIGINT received, shutting down`. **Say:** "The server closes the database cleanly."
3. Run `npm run dev` again. Point at `inserted 0 new product(s)`: the seed is idempotent and doesn't reset stock.
4. Reload Tab 1. **Say:** "All orders, statuses, history and stock levels are still here. It's a SQLite file in WAL mode, at `server/data/app.db`."

---

## §6 Code tour: 5:30–7:30 (Technical execution)

1. **`server/src/orders/stateMachine.ts`, line 16, `TRANSITIONS`.** **Say:** "One map is the single source of truth. Validation, error messages, the SQL guard (`sourceStatuses`, line 32) and the `allowedNextStatuses` the UI renders all come from here."
2. **`server/src/orders/service.ts`, `placeOrder`, line 185:**
   - zod validation, then merging duplicate product ids.
   - Line 199: `UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?`. **Say:** "A conditional decrement, not read-then-write."
   - Lines 234–248: "Every line is attempted and every failure collected, then one throw rolls back the whole transaction."
   - Line 252: "The total comes from database prices only. The client never sends prices."
   - Line 266, `tx.immediate()`: "IMMEDIATE takes the write lock up front, so concurrent orders are serialised."
3. **Same file, `applyTransition`, line 283:**
   - Line 296: "The UPDATE requires `status = <what we validated>` *and* `status IN (<legal sources>)`. For a cancel, that's literally `status IN ('PLACED','PACKED')`."
   - Line 305: "Zero rows changed means someone beat us to it, so we return 409 STATUS_CHANGED."
   - Line 318: "Stock is restored only after our UPDATE changed exactly one row. That's what makes it exactly-once."
4. **`server/src/db.ts`:** line 23, `CHECK (stock >= 0)`, a database-level backstop. Line 61, WAL mode.
5. **Client, briefly.** `client/src/components/NewOrderPage.tsx`, line 24: the `inFlight` ref plus the disabled button prevent double submit. `OrderDetailPanel.tsx`, line 171: the inline cancel confirmation, with buttons built from `allowedNextStatuses`. **Say:** "The UI prevents mistakes, but the server always decides."

---

## §7 Tests: 7:30–8:30 (Testing & reliability)

1. Second terminal: run `npm test`. While it runs, **say:** "Every server test gets a brand-new SQLite file in a temp directory, using real WAL databases, not mocks."
2. Show `server/test/placeOrder.test.ts`, line 93: the **A=5, B=0** test asserts the 409, A still 5, and zero orders, items and events.
3. Show `server/test/transitions.test.ts`, line 64: **cancel → A=5, cancel again → 409, A still 5**. Line 180: "All 16 status pairs are checked against the map."
4. Show `server/test/multiProcess.test.ts`, line 42: "Eight separate OS processes cancel the same order at the same instant. Exactly one wins and stock is restored once. Another test has eight processes fighting over the last two units: exactly two orders, stock never negative."
5. Point at the result: **96 server + 27 client tests passing**. Mention persistence (`persistence.test.ts`: close and reopen the file) and the client component tests (double submit, 409 handling, confirm-before-cancel).

---

## §8 Wrap-up: 8:30–9:00 (Documentation)

**Show:** the README sections *Verify it yourself*, *API*, *Design decisions*, *Known gaps* and the *Requirements checklist* table.

**Say:** "The README has exact setup steps for local and Codespaces, click-by-click checks for both acceptance examples and restart persistence, the API with real sample responses, my design decisions and assumptions, the known gaps, and a checklist mapping every requirement to the file and test that covers it. Thanks for watching."

---

### If something goes wrong while recording

- **Port in use:** stop the old `npm run dev`, or start with `PORT=4100 npm run dev`.
- **Demo data is messy:** run `npm run reset`. It's safe while the app is running. Then click **Refresh stock** / **Refresh**. Product ids go back to 1–8 and the next order is ORD-0001.
- **`npm install` fails with `edgesOut`:** the lockfile was deleted. Run `git checkout package-lock.json`.
