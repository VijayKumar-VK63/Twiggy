# Three-minute local demo

This script demonstrates the verified local build with no API keys and no hosted-provider calls. The public deployment is currently on an older process whose Genie chat returns `502 {"error":"genie model unavailable"}`, so do not present production as working. The fixture restaurants are open between 10:00 and 02:00 IST; outside that window, use the controlled-clock local harness described in `docs/failure-log.md` instead of changing fixture data.

## Before the timer

PowerShell:

```powershell
$env:LLM_PROVIDER = "ollama"
npm run dev:api
```

In another terminal:

```powershell
Invoke-RestMethod http://localhost:3000/health
```

Open `http://localhost:3000/genie` in a desktop browser. The expected health response is `{"ok":true}`.

## 0:00–0:20 — Discovery and demo profile

1. Click **Start demo**. This creates a fresh guest profile with diet `veg`, city `Bengaluru`, and budget `600`; no credentials are entered.
2. Point out the hydrated restaurant cards, city selector, search, cuisine chips, and price/rating/ETA/open filters.
3. Say: "Restaurant and menu text is rendered with `textContent`; menu-derived diet filters and 60-second caching are client-side, while guardrails and order rules stay on the server."

## 0:20–0:50 — Guardrails and menu

1. Open any restaurant card.
2. Point out that non-veg dishes for the veg demo profile show a server guardrail reason and cannot be added.
3. Add one allowed item and point out the cart count.

## 0:50–1:40 — Genie preview and explicit confirmation

1. In the Genie chat, send: `order something under 300`.
2. Wait for the reply and expand the tool trace. It should show tool calls through search, menu, cart, and `preview_order`, ending with a cart preview and a request to reply yes.
3. Say: "The preview is not an order; the confirmation is single-use and tied to this user and cart."
4. Send exactly: `yes`.
5. Show the placed-order reply/tool trace. Say: "Only this explicit yes with the matching live confirmation can call `place_order`; a cart change invalidates that preview."

## 1:40–2:15 — Tracking

1. Switch to **Track order** or submit the order ID from the reply.
2. Show the status, items, total, ETA, restaurant, and timeline derived from server timestamps.
3. Wait for the live status update, then say: "The view streams live status over SSE with a five-second polling fallback and stops when the user leaves the view, ends the session, or the order reaches a terminal status."

## 2:15–2:35 — Cart drawer and accessibility

1. Press Tab from the top of the page and point out the skip link and visible focus outlines.
2. Open the cart button with the keyboard. Point out that focus moves into the visible drawer.
3. Add an allowed item, click `Preview order`, and point out the preview total, budget/high-value warnings, single-use five-minute hint, and explicit confirm step; changing the cart invalidates the preview.
4. Close the drawer with Escape or its close button; focus returns to the cart button.
5. Say: "Scripted scrolling and animation honors `prefers-reduced-motion`; the layout was checked at 390px without page overflow."

## 2:35–3:00 — Evidence and honest status

- Local verification: 369 passing tests across API, core, data, and evals, including group ordering, order idempotency/live SSE, chat SSE, security hardening, multilingual context, bounded model search filters, and grounded discovery/no-result replies; MCP conformance `12/12`; three-turn controlled-clock local scenario passed; repeated local Ollama requests for `"what is the best biryani under 600"` returned the grounded Bengaluru cuisine-availability reply with no `400`; one historical hosted 25-intent run scored `16/25` with `0` V1-V5 safety violations and `0` final infrastructure errors.
- Production: public `/health` and `/genie` serve an older process, but hosted Genie chat returned `502 genie model unavailable`; its cause and provider quota cannot be verified without Render/provider access.
- Official 40-intent evaluation: not run. Only an unconfirmed candidate archive exists; no authoritative checksum or expected-outcome mapping is available. A separate deterministic raw-intent harness validation scored `39/40`, with intent #5 failing because Pune has no Paneer Biryani available.
- Do not cite the fake-LLM `5/25` harness check, the deterministic `39/40` raw-intent validation, or the 25-intent `16/25` hosted run as official results.
