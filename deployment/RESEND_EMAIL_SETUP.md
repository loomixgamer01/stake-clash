# 📧 Resend Email Setup — Step‑by‑Step Guide

CoinClash uses [Resend](https://resend.com) to deliver transactional emails:
forgot‑password OTP, recharge approved, withdrawal paid, VIP tier upgrade, etc.

Resend is the recommended provider. **Free tier: 3,000 emails / month, 100 / day** — more
than enough to launch.

---

## 1. Create your Resend account

1. Go to **https://resend.com** → click **Sign Up** (free, no credit card).
2. Verify your email and log in.
3. You'll land in the Resend Dashboard.

## 2. Get your API key

1. Left sidebar → **API Keys** → click **Create API Key**.
2. Name it `coinclash-prod` (or anything you like).
3. **Permission**: select **Full Access** (or "Sending Access" only).
4. Click **Create**.
5. **COPY THE KEY NOW** — it starts with `re_...` and looks like
   `re_AbCdEf12_GhIjKlMnOpQrSt`. You will not see it again.
6. Paste it somewhere safe for the next step.

## 3. Pick a "From" address

You have **two** options:

### Option A — Quick test (no domain needed)
- Use `onboarding@resend.dev` as your From address.
- ⚠️ It will **ONLY** deliver to the email you signed up to Resend with. Good for testing, **not** for production.

### Option B — Production (recommended) — verify your own domain
1. In Resend → **Domains** → **Add Domain**.
2. Enter your domain, e.g. `coinclash.cc`.
3. Resend gives you 4 DNS records (DKIM + SPF + DMARC). They look like:
   - `resend._domainkey.coinclash.cc` → TXT → `p=MIIB...`
   - `send.coinclash.cc` → MX → `feedback-smtp.us-east-1.amazonses.com`
   - `_dmarc.coinclash.cc` → TXT → `v=DMARC1; p=none;`
4. Add those records in your DNS panel (Cloudflare, GoDaddy, etc.).
   - In Cloudflare → DNS → Records → Add record → paste the values.
   - **Important:** for the DKIM TXT record, set **Proxy status = DNS only** (grey cloud), not proxied.
5. Wait 1–10 minutes, then click **Verify** in Resend.
6. Once green ✅, you can send from `no-reply@coinclash.cc`,
   `support@coinclash.cc`, anything `@coinclash.cc`.

## 4. Plug it into CoinClash admin panel

1. Open the **Admin Panel** at `http://YOUR_VPS_IP:9000/admin` and log in.
2. Sidebar → **Settings**.
3. Find the **Email notifications** card.
4. Click the **Resend (HTTP)** tab (selected by default).
5. Fill in:
   - **Resend API key** → paste the `re_...` key from step 2.
   - **From address** → e.g. `no-reply@coinclash.cc` (or `onboarding@resend.dev` for testing).
   - **From name** → `CoinClash`.
6. Check **Enabled**.
7. Click **Save settings**.

## 5. Send a test

In the same card:
1. Type your personal email in the **Send test** box.
2. Click **Send test**.
3. You should see a green toast "Test email sent" and receive the email
   within ~10 seconds.

If you get an error toast, common causes:
- Wrong API key → re-paste from step 2.
- From address using an unverified domain → use `onboarding@resend.dev` or
  finish DNS verification.
- Resend free tier limit reached (100/day).

---

## 6. What sends emails automatically

Once enabled, the app sends emails for:

| Event | Recipient |
|------|-----------|
| Forgot‑password OTP (6 digits, 10 min expiry) | The user requesting reset |
| Manual recharge approved | The user whose recharge was just credited |
| Withdrawal paid (with UTR) | The user whose withdrawal cleared |
| VIP tier upgrade | The user who just leveled up |
| Account locked (brute‑force) | (optional, future) |

All emails are HTML + plain‑text and contain a back‑link to your site.

---

## 7. Switching to SMTP later

If you ever want a different provider (Gmail, Zoho, AWS SES…), just click the
**SMTP** tab in the same card and fill the host/port/user/password instead.
The app dispatches based on the active **Provider** toggle.

---

## 8. Cost & limits cheat-sheet

| Plan | Price | Emails / month | Notes |
|------|------|----------------|-------|
| Free | $0 | 3,000 | 100/day cap, 1 domain |
| Pro | $20 | 50,000 | unlimited domains, dedicated IP option |
| Scale | $90+ | 100k+ | for high-volume senders |

For most growing apps, the **free** tier is plenty until you hit ~3k users
sending password resets per month. Upgrade only when needed.

---

**That's it!** Once you save the key & domain, every forgot-password, recharge
and withdrawal will email the user automatically. 🚀
