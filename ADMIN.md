# Admin page (snusshop.pl/admin)

A private page for the sellers. It replaced the Telegram bot (Telegram kept deleting the bot accounts). From it you can:

- **Zamówienia (Orders):** see orders from the website's basket. Tap ✅ **Sprzedane** (Sold) when the customer actually ordered on Instagram, which takes the pieces off the stock, or ❌ **Odrzuć** (Reject) if they didn't. When a flavour reaches 0, the page asks whether to mark it as sold out on the site. When one seller confirms an order, the other sees it as already done.
- **Stan (Stock):** − / + for each flavour (tap the number to type it), the **Oznacz jako wyprzedane** (Mark as sold out) / **przywróć** (bring back) switch, the can of the week (flavour + price, or **Wyłącz** to turn it off), and **Cofnij ostatnią zmianę menu** (Undo the last menu change) for the last menu change.
- **Nowe menu (New menu):** paste the menu as it's posted on Instagram, tap **Podgląd** (Preview) to check it, then **Opublikuj** (Publish). A number at the end of a flavour line is the stock (`🍉 Watermelon 6`), and it is never shown on the site. A flavour pasted without a number keeps its old count.
- **Phone notifications:** a ping on each new website order.

Stock numbers and orders are saved encrypted in `data/stock.enc` and `data/orders.enc`, so they stay private even though the repository is public. Customers only ever see "Wyprzedane" (Sold out).

## Setup (once)

In Vercel → the project → **Settings → Environment Variables**:

| Name | Value |
|---|---|
| `ADMIN_PASSWORD` | a long password that you share only with the other seller |
| `GITHUB_TOKEN` | already set: the fine-grained token for this repository ("Contents: Read and write") |
| `TELEGRAM_BOT_TOKEN` | **already set. Keep it**, even though Telegram isn't used any more: it is the key that locks the saved stock and orders. If it is deleted or changed, the saved numbers can't be read; then paste the menu with numbers again to start over. (`STOCK_KEY`, if set, is used instead.) |

Then go to **Deployments → ⋯ → Redeploy**. Changing `ADMIN_PASSWORD` later logs everyone out.

## On the phone

1. Open **snusshop.pl/admin**, enter your name (it's shown next to the orders you confirm) and the password.
2. **iPhone:** Share → **Do ekranu początkowego** (Add to Home Screen), then open the page from the new **SS24 Panel** icon. iPhones only allow notifications from the home-screen icon (iOS 16.4 or newer). **Android:** Chrome works directly; you can also use ⋮ → Add to home screen.
3. Tap **Włącz powiadomienia** (Turn on notifications) and allow them. **Wyślij próbne powiadomienie** (Send a test notification) checks that pings arrive.

Each seller does this on their own phone. Keep the link and the password private.

## How it works

- `admin.html`: the page (with `admin-sw.js` for notifications and `admin.webmanifest` for the home-screen icon). `/admin` is a rewrite in `vercel.json`, and the page is marked no-index.
- `api/admin.js`: everything the page does. Sign-in gives a signed token that lasts 90 days.
- `api/order.js`: the website's basket posts orders here; they are saved as "new" and every subscribed phone gets a ping. The notification carries no content: the phone asks `api/admin.js` for the open orders and shows them.
- `api/_lib.js`: GitHub, encryption, sign-in and Web Push helpers. `api/_menu.js`: reads pasted menus.
- Menu changes are commits to `menu.js` and redeploy the site (about 30 s). Commits that only touch `data/` don't redeploy.
