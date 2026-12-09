# DockVanta for Make.com

Official open-source Make.com Custom App specification for the [DockVanta](https://dockvanta.com/) Warehouse Management System Public API v1.

- **Integration Guide:** [https://dockvanta.com/integrations/make/](https://dockvanta.com/integrations/make/)
- **API Base URL:** `https://api.dockvanta.com`
- **Support:** `support@dockvanta.com`
- **License:** MIT

## Structure

- `metadata.json` — Make.com Custom App metadata and publisher identity (`DockVanta`)
- `base.json` — Base URL resolution, `X-Dockvanta-Api-Key` header injection, error mapping, and `429 Retry-After` rate-limit handling
- `connection.json` — API key connection tested against `GET /api/v1/me`
- `iml/dockvanta.js` — Custom IML functions (`normalizeBaseUrl`, `joinSkus`, `parseRetryAfterSeconds`, `verifyWebhookSignature`, `unwrapWebhookEnvelope`)
- `webhooks/` — Signed instant webhook triggers (`POST /api/v1/webhooks` attach, `DELETE /api/v1/webhooks/{id}` detach, HMAC-SHA256 `v1=` verification with `300s` replay tolerance):
  - `dockvanta-events.json` (multi-event watcher)
  - `order-received.json` (`order.received`)
  - `order-dispatched.json` (`order.dispatched`)
  - `shipment-created.json` (`shipment.created`)
  - `inventory-adjusted.json` (`inventory.adjusted`)
  - `short-pick-call-requested.json` (`short_pick.call_requested`)
  - `return-completed.json` (`return.completed`)
- `modules/` — Actions & Searches:
  - `list-orders.json` (`GET /api/v1/orders`)
  - `create-order.json` (`POST /api/v1/orders`)
  - `check-availability.json` (`GET /api/v1/availability`)
  - `list-products.json` (`GET /api/v1/products`)
  - `create-shipment.json` (`POST /api/v1/shipments`)

## Validation & Tests

```bash
npm test
npm run validate
```
