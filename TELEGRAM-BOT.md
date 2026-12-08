# Snus Shop 24 Telegram bot: setup and use

The bot lets you update the menu on snusshop.pl from Telegram. Changes appear on the site about 30 seconds after you confirm them.

Setup is done once and takes about 15 minutes. You need:
- Telegram
- the GitHub account that owns the website (**supremewaffler**)
- the Vercel account with the snus-shop project

> 🔒 The bot token and the GitHub key are passwords. Only paste them into **Vercel** (step 3). Never paste them into a chat, including the one with Claude.

---

## 1. Create the bot in Telegram (2 min)

1. In Telegram, search for **@BotFather** (it has a blue tick) and tap **Start**.
2. Send `/newbot`.
3. When asked for a **name**, send: `Snus Shop 24`.
4. When asked for a **username**, send something ending in `bot`, for example `SnusShop24Bot`. If it's taken, try another one, like `SnusShop24MenuBot`.
5. BotFather replies with a **token** that looks like `7123456789:AAH…`. Keep this message; you'll need the token in step 3.

## 2. Create a GitHub key (3 min)

This lets the bot save menu changes to the website. The key only works for this one project and can only change its files.

1. On **github.com**, log in as **supremewaffler**.
2. Tap your profile picture → **Settings** → scroll down to **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
3. Fill it in:
   - **Token name:** `snusshop menu bot`
   - **Expiration:** pick the longest option offered, and set a reminder to renew it before then. If it expires, the bot stops saving changes.
   - **Repository access:** **Only select repositories** → choose **Snus-Shop**.
   - **Permissions** → **Repository permissions** → **Contents** → **Read and write**. Leave everything else as it is.
4. Tap **Generate token** and copy the key, which starts with `github_pat_…`. GitHub only shows it once.

## 3. Add the settings to Vercel (3 min)

1. On **vercel.com**, open the **snus-shop** project → **Settings** → **Environment Variables**.
2. Add these two, one at a time. Tick **Production** (and **Preview** if offered), then tap **Save**:

   | Key | Value |
   |---|---|
   | `TELEGRAM_BOT_TOKEN` | the token from step 1 |
   | `GITHUB_TOKEN` | the key from step 2 |

3. Go to **Deployments**, tap **⋯** on the top deployment → **Redeploy**. New settings only apply after a redeploy.

## 4. Connect the bot to the website (1 min)

When the redeploy has finished, open this address in a browser:

**https://www.snusshop.pl/api/telegram?setup**

You should see a line containing `"ok":true`. That means Telegram will now send the bot's messages to the website.

## 5. Choose who can change the menu (3 min)

1. In Telegram, open your bot (search its username) and send `/id`. It replies with your number, e.g. `Twój ID w Telegramie: 123456789`.
2. Your cousin does the same.
3. Back in Vercel → **Settings** → **Environment Variables**, add:

   | Key | Value |
   |---|---|
   | `ALLOWED_USERS` | both numbers, separated by a comma, e.g. `123456789,987654321` |

4. **Redeploy** again (Deployments → ⋯ → Redeploy).
5. Send `/pokaz` to the bot. It should reply with the current menu.

Only the people in `ALLOWED_USERS` can change anything. Anyone else gets "Nie masz dostępu" (You don't have access).

## 6. (Optional) Add the bot to your group chat

In the group: **Add members** → search for the bot's username → add it. In a group, the bot only sees messages that start with `/`, so ordinary chat stays private.

---

## Using the bot

| Send | What happens |
|---|---|
| `/nowemenu` (or tap **Menu → nowemenu**, or type `nowe menu`) | The bot asks you to paste the new menu. Paste it as the next message, exactly as it's posted on Instagram, and you get the same **preview** as below. In a private chat with the bot you can also just paste a menu without any command. |
| `/menu` followed by the menu on the next lines | Shows a **preview** of the new menu and what changes. Tap **✅ Opublikuj** (Publish) to put it on the site, or **❌ Anuluj** (Cancel). |
| `/wyprzedane cherry` | Marks Cherry as sold out (sticker on the site, can't be ordered). |
| `/dostepne cherry` | Cherry is available again. |
| `/wyprzedane` or `/dostepne` on its own | Shows buttons for every flavour. |
| `/pokaz` | Shows the menu that's on the site now. |
| `/stan` | 🔒 Shows how many of each flavour are left. Only you see this; it's never on the site. |
| `/stan cherry 20` | Sets Cherry's stock to 20 (e.g. after a delivery). |
| `/odejmij cherry 2` | Takes 2 Cherry off the stock, for sales made outside the website (e.g. in DMs). |
| `/puszka cola 15` | 🏷️ Makes Cola the **can of the week** at 15 zł: a gold card at the top of the menu with the price and an "Add" button, and a price tag on its tin. The order message shows the price too. `/puszka` shows the current one, `/puszka off` removes it. It stays when you paste a new menu; if that flavour is left out of the new menu or sold out, the card disappears from the site. |
| `/cofnij` | Undoes the last change and restores the previous menu. |
| `/id` | Shows your Telegram ID. |
| `/pomoc` | Help. |

## Stock and website orders

Stock numbers are **private**. They live only in the bot, in an encrypted file (`data/stock.enc`) that only the bot can read. They're never on the website, and nobody can read them on GitHub.

- **Set the stock:** add the number at the end of each flavour when you paste the menu, e.g. `🍒 Cherry 20` (the format in your Notes works as-is). `🍒 Cherry 0` means sold out. A flavour pasted without a number keeps its old count. Or use `/stan cherry 20`.
- **Website orders:** when a customer taps **Wyślij zamówienie na Instagramie**, the bot messages every person in `ALLOWED_USERS` with the order and the current stock, plus **✅ Sprzedane** (Sold) and **❌ Odrzuć** (Reject) buttons. Tap ✅ once the customer has actually ordered in the DM, and the bot takes it off the stock. One tap is enough: if your cousin taps it too, it isn't counted twice.
- **Sold out:** when a flavour reaches 0, the bot asks **"Oznaczyć jako wyprzedane na stronie?"** (Mark as sold out on the site?). Tap **✅ Tak, wyprzedane** and the site shows the sold-out sticker about 30 seconds later.
- **Group chat (optional):** to get orders in a group too, send `/id` in the group, then add `ORDER_CHAT_ID` = that chat ID in Vercel and redeploy.
- **Changing the bot token** (e.g. after making a new bot): first add `STOCK_KEY` in Vercel with the **old** `TELEGRAM_BOT_TOKEN` value, then replace `TELEGRAM_BOT_TOKEN`. The saved stock stays readable, and future token changes won't affect it. Without `STOCK_KEY`, the bot says it can't read the stock; paste the menu with numbers again to start fresh.

**Menu format:** the same as the one you post on Instagram. Each brand goes on its own line with its strength, and the flavours go under it, one per line, with emoji:

```
/menu
📍 CUBA — 66 mg/g
🍒 Cherry 20
🍇 Grape 15
🔥 Banana Hit wyprzedane

📍 KILLA — 12 mg/g
🍇 Grape Ice
```

- A strength after a flavour (`🍒 Dark Cherry – 50 mg`) is fine: it's taken out of the name, and a flavour that's different from its brand (50 vs 66 mg/g) shows its own strength on the tin.
- Greetings at the top ("cześć, na stocku mamy…") are ignored.
- Writing `wyprzedane` or `❌` next to a flavour adds it as sold out.
- A new menu **replaces** the old one: flavours you leave out disappear from the site.
- If two flavours share a name (e.g. "grape"), the bot asks which one you mean. You can also be more specific, e.g. `/wyprzedane cuba grape`.

## If something doesn't work

- **The bot doesn't answer at all:** open https://www.snusshop.pl/api/telegram?setup again and check it says `"ok":true`. Also check you redeployed after adding the settings.
- **"Nie masz dostępu" (You don't have access):** your ID isn't in `ALLOWED_USERS`, or you didn't redeploy after adding it.
- **"⚠️ Coś poszło nie tak… GitHub 401"** (Something went wrong): the GitHub key has expired or was copied wrong. Make a new one (step 2), update `GITHUB_TOKEN` in Vercel and redeploy.
- **The site still shows the old menu:** wait 30–60 seconds, then reload the page.
