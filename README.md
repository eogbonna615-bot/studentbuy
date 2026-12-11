# StudentBuy

## Local development

1. Install Node.js 22 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and load it in your process environment.
4. Run `npm start`.
5. Open `http://localhost:3000`.

The application uses managed PostgreSQL and object storage in production.

## Platform

- Customer: browsing, search, cart, checkout, order history, reviews, account recovery.
- Seller: registration and verification, store profile, product uploads, inventory, order fulfilment, revenue and sales analytics.
- Admin: secure login, platform metrics, seller verification, product moderation, order monitoring, disputes, refunds, and audit logs.

## Production setup

1. Create a managed PostgreSQL database and apply `db/schema.sql`.
2. Set `DATABASE_URL`, `PUBLIC_ORIGIN`, and `NODE_ENV=production`.
3. Configure a PayFast merchant account and set the merchant ID, key, passphrase, notification URL, return URL, cancel URL, and exact PayFast notification IPs.
4. Configure an S3-compatible bucket and CDN/public base URL.
5. Configure the transactional email API and run `npm run email-worker` as a separate process.
6. Put the application behind HTTPS with a trusted reverse proxy, HSTS, request limits, and an allowlisted host.
7. Run database and object-storage backups, monitoring, log alerts, and restore tests.
8. Build and deploy with the included Dockerfile. Run `npm run db:migrate` before starting the application.
9. Run the CI workflow and require passing tests before deployment.
10. Create the Render Blueprint from `render.yaml`, then provide the `sync: false` secrets and URLs in Render's encrypted environment settings.
11. Configure `studentbuy.co.za` DNS and TLS in Render before enabling production traffic.
12. Set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` once, then remove the bootstrap password from the environment after the account is created.

The application never confirms an order from browser input. PayFast hosted checkout creates a pending order; only a signature-verified and provider-validated ITN can mark it paid, reduce stock, and queue its confirmation email.

## Provider abstraction

`paymentService.js` depends on a provider interface rather than PayFast-specific order logic. A future provider must implement `createCheckout`, `verifySignature`, `validateNotification`, and `normalizeStatus`. Add it to the `providers` map in `server.js`.

## API

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `POST /api/auth/verify-email`
- `POST /api/auth/password-reset/request`
- `POST /api/auth/password-reset`
- `GET /api/session`
- `GET /api/products`
- `GET /api/categories`
- `POST /api/reviews`
- `GET /api/seller/profile`, `PUT /api/seller/profile`
- `GET /api/seller/products`, `POST /api/seller/products`
- `PATCH /api/seller/products/:id`
- `GET /api/seller/orders`
- `PATCH /api/seller/orders/:id`
- `GET /api/seller/analytics`
- `GET /api/cart`, `PUT /api/cart`
- `GET /api/wishlist`, `PUT /api/wishlist`
- `POST /api/orders` with an `Idempotency-Key`
- `POST /api/payments/payfast/notify`
- `GET /api/orders`
- `GET /api/health`
- `GET /api/ready`
- `POST /api/orders/disputes`
- `GET /api/admin/dashboard`
- `GET /api/admin/users`
- `GET /api/admin/sellers`
- `GET /api/admin/products`
- `GET /api/admin/orders`
- `GET /api/admin/audit`
- `PATCH /api/admin/sellers/:id`
- `PATCH /api/admin/products/:id`
- `POST /api/admin/refunds`
- `PATCH /api/admin/refunds/:id`
- `PATCH /api/admin/disputes/:id`
