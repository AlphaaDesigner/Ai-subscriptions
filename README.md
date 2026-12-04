# Alphaa Designer store
## Deploy
1. Neon: create a project, copy the connection string (DATABASE_URL).
2. GitHub: push this folder to a new private repo.
3. Render: New > Web Service > your repo. Build `npm install`, start `npm start`. Add env vars:
   DATABASE_URL, PAYSTACK_SECRET (sk_live_...), AHM7_API_KEY, ADMIN_USER, ADMIN_PASS (long and unique),
   SITE_URL (https://your-app.onrender.com, no trailing slash), WHATSAPP (2349012919410)
4. Paystack dashboard > Settings > API & Webhooks: set webhook URL to SITE_URL/api/paystack/webhook
5. Open SITE_URL/admin, import products from AHM7 (enter the naira rate per USDT and your markup).

## Environment variable names
| Name | What it is |
|---|---|
| DATABASE_URL | Neon connection string |
| PAYSTACK_SECRET | Paystack secret key (sk_live_...) |
| AHM7_API_KEY | Your AHM7 key (ahm7_live_...) |
| ADMIN_USER / ADMIN_PASS | Login for /admin |
| SITE_URL | Your Render URL, no trailing slash |
| WHATSAPP | 2349012919410 |
| SESSION_SECRET | Any long random string (signs customer logins) |
| RESEND_API_KEY / EMAIL_FROM | For the "Email me my orders" form (resend.com). EMAIL_FROM must be a sender on a domain you verified there |
| USD_RATE | Naira per $1 for the USD price display (default 1500) |
| COMMUNITY / INSTAGRAM | Optional. Default to your WhatsApp community and Instagram links |

Tables are created automatically on first start. Never commit keys.

## Plans
In Admin > product form, add one plan per line: `Private - 1 month | 6800 | AHM7-product-id`. Customers pick a plan on the product page. A plan's AHM7 ID is used for delivery; leave it blank for manual delivery.

## App install
The site is installable (manifest + service worker). Customers see an Install app button in the footer on supported browsers.

## Live chat
Customers chat from the Chat button. Replies come from Admin > Live chat (open a chat, type, Send). New customer messages show a ● next to their name; the admin list refreshes every 8 seconds.

## Featured products, banners, reviews
- Tick Featured on a product to show it under Featured Products on the home page.
- Admin > Banners: add an image URL (and an optional mobile image URL) for each banner.
- Admin > Reviews: add a screenshot URL to show customer messages that can be tapped to enlarge.
