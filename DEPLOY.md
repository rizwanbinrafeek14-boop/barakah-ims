# Going live on www.barakahims.com (Hostinger)

This guide takes Barakah IMS v2 from GitHub to **https://www.barakahims.com**. You don't need to install anything on your computer.

**Your data is safe throughout.** The new app uses the same Supabase database as the old one. Nothing below deletes or rewrites data, and the old Vercel site keeps working until you switch it off.

---

## Step 1: Back up your database (2 minutes)

Do one of these:

- **Supabase:** Dashboard → Database → Backups (daily backups are on by default on paid plans), **or**
- **The old app:** Products → Export Excel. Once v2 is running, use **Settings → Backup** instead, which saves every table to one Excel file.

## Step 2: Run the database updates (5 minutes)

1. Open the Supabase SQL editor: <https://supabase.com/dashboard/project/cmxmqofpnwyftliwuvgp/sql/new>
2. Paste each file from `app/supabase/migrations/` and click **Run**, in the order of the table below (005, then 023, go last). Once v2 is open, **Settings → Database setup** gives you the same SQL with a **Copy** button and shows which updates are already done.

| File | What it does | Old app still works? |
|---|---|---|
| `001_po_customers.sql` | Fixes *“Could not find the 'expected_date' column”* and adds the customer columns | ✅ yes |
| `002_suppliers.sql` | Adds the admin-only supplier list, filled from the supplier names on your POs | ✅ yes |
| `003_movements_backfill.sql` | Makes stock movements saved by the old desktop app and the old mobile app count in every report | ✅ yes |
| `004_doc_numbers.sql` | Running numbers such as `QT-BV-2026-0001` | ✅ yes |
| `006_invoices_realtime.sql` | Tax invoices (ZATCA QR) and live sync across screens | ✅ yes |
| `007_enquiries_rfq.sql` | Customer enquiries, supplier RFQs with price comparison, ENQ-/RFQ- numbers | ✅ yes |
| `008_chat.sql` | Team chat: channels, groups, DMs, files (25 MB, private bucket), record threads | ✅ yes |
| `009_calls.sql` | Call history for team voice calls (missed, incoming, outgoing) and the missed-call badge | ✅ yes |
| `010_profile_notifications.sql` | Profile pictures and display names, email/password change requests an admin approves, and phone notifications for calls (needs 002 and 009, then the `team-actions` function below) | ✅ yes |
| `011_quotation_terms.sql` | Validity, delivery time and payment terms as their own fields on quotations | ✅ yes |
| `012_…` to `022_…` | Later features and fixes. **Settings → Database setup** describes each one and shows which are done | ✅ yes |
| `005_security.sql` | Role protection: new sign-ups become viewers, and nobody can promote themselves | ⚠️ The **old** app's “Add user” stops working, so run this **after** you have switched to v2 |
| `023_code_audit_rules.sql` | Security fixes from the code audit: private chats, document numbers, issued invoices, receiving purchase orders, and nothing reachable without signing in. Run it after all the others, 005 included | Not checked: run it once everyone uses v2 |

After 023, deploy the current `extract-enquiry` and `team-actions` functions again (steps further below).

Every script only *adds* things and can safely be run twice.

## Step 2b: Create the main admin (admin@barakahgroup.com)

1. Supabase → **Authentication → Users → Add user → Create new user**. Type `admin@barakahgroup.com`, choose the password, and tick **Auto confirm user**. If the account already exists there, use **Send password recovery** or **Reset password** on it instead.
2. Run `app/supabase/snippets/make_admin.sql` in the SQL editor. It's also under Settings → Database setup → **Make an account admin**. It makes that account an admin with access to all three companies, and can safely be run again.
3. Sign in at **www.barakahims.com**. From now on, add and manage everyone else under **Users**.

> Change this password after your first sign-in, because it was shared in a chat. Passwords live only in Supabase and never in the website's code.

## Step 3: Connect GitHub to Hostinger (one time, 10 minutes)

Every change merged into `main` then goes live automatically.

1. **hPanel → Files → FTP Accounts.** Note the **FTP host** and **username**, and set a password.
2. **GitHub → your repo → Settings → Secrets and variables → Actions → New repository secret.** Add three secrets:
   - `FTP_SERVER`: the FTP host, e.g. `ftp.barakahims.com` or the IP shown in hPanel
   - `FTP_USERNAME`
   - `FTP_PASSWORD`
3. *Optional:* the app normally goes into `public_html/`. To test on a subdomain first, create one in hPanel (e.g. `test.barakahims.com`). Then go to the **Variables** tab and add `FTP_DIR` = that subdomain's folder, e.g. `public_html/app/` or `domains/test.barakahims.com/public_html/`.
4. Merge the `claude/barakah-ims-continue-lwnSC` branch into `main`. Then open **Actions → Deploy to Hostinger** and watch it go green (about 2 minutes). You can also run it by hand with **Run workflow**.

**No FTP?** Every workflow run also saves the finished site as a download called **barakah-ims-dist** (Actions → the run → Artifacts). Unzip it and upload *all* files, including `.htaccess`, into `public_html` with hPanel → File Manager.

## Step 4: Point your domain and turn on HTTPS

- **Domain bought at Hostinger:** it already points to your hosting. Skip to the SSL step.
- **Domain bought elsewhere:** at your registrar, set the nameservers to the ones hPanel shows under **Domains → DNS / Nameservers**, usually `ns1.dns-parking.com` and `ns2.dns-parking.com`. You can instead set an **A record** for `@` and `www` to your hosting IP from hPanel → Hosting → Details. DNS can take up to 24 hours (usually under 1).
- **SSL:** hPanel → Security → SSL → install the free SSL for `barakahims.com` (it covers `www` too). The included `.htaccess` forces HTTPS and sends `barakahims.com` to `www.barakahims.com`, so everyone uses one address.

## Step 5: Tell Supabase about the new address

Supabase → **Authentication → URL Configuration**:

- **Site URL:** `https://www.barakahims.com`
- **Redirect URLs:** add `https://www.barakahims.com/**` (and `https://test.barakahims.com/**` if you use a test subdomain)

Password sign-in works without this, but password-reset emails need it.

## Step 6: Check v2 with your real data before switching

Sign in on the new address and tick off each item:

- [ ] The product count on the Dashboard matches the old app
- [ ] Open 3 products. Their BV / IS / SW quantities match the old app
- [ ] Create a test quotation, print it, and open it on WhatsApp. Then delete it
- [ ] Create a test PO, receive it, and confirm the stock went up. Then fix the stock back with **Update stock**
- [ ] **Suppliers** shows your suppliers, and a manager account *cannot* see that page
- [ ] On your phone: open the site, use **Add to Home Screen** (or tap **Install** on the dashboard banner), and sign in from the icon
- [ ] Tap the scan icon and scan a printed QR label (Products → Select → Labels)
- [ ] Issue a test tax invoice from an accepted quotation; scan its QR with the ZATCA “VAT” app. Then void it
- [ ] Open the site on two devices, change a stock quantity on one, and watch it update on the other

## Step 7: Switch over

1. Tell the team the new address: **www.barakahims.com**.
2. Run `005_security.sql` (Step 2).
3. Keep the old Vercel site for about 2 weeks as a fallback, then remove it in Vercel.

---

### If something goes wrong

- **The site shows a blank page or 404 on refresh:** `.htaccess` wasn't uploaded. In File Manager, turn on “show hidden files” and upload it again.
- **“… needs a one-time database update”:** run the matching SQL from Settings → Database setup.
- **Rolling back the website:** in GitHub Actions, re-run the last good deployment. Your data is unaffected because it lives in Supabase.
- **A database update errored:** nothing was half-changed. Fix the cause (usually a typo while pasting) and run it again.

---

### Hostinger "Deployments" (Git-connected hosting)

If you connected the GitHub repo in hPanel → Websites → barakahims.com → **Deployments**, use these settings. Then the FTP workflow isn't needed.

| Setting | Value |
|---|---|
| Branch | `main` |
| Root / app directory | `app` |
| Install + build command | `npm ci && npm run build` |
| Output / publish directory | `dist` |
| Node version | 22 |

The build downloads the Excel library from `cdn.sheetjs.com`, which is SheetJS's official, patched release. Hostinger and GitHub can both reach it.

### Hostinger security scanner

**Security → Vulnerabilities** reads `app/package-lock.json`. As of this version `npm audit` reports **0 vulnerabilities**:

- `glob` and `minimatch` are pinned to patched versions through `overrides` in `app/package.json`. They are only used while building, never in the browser.
- `xlsx` comes from SheetJS's official 0.20.3 build.

After each deploy, press **Scan again** in hPanel. If a new alert appears later, run `npm audit` inside `app/` to see which package it comes from.

---

## Optional: AI reading of customer enquiries (photos, screenshots, PDFs)

Enquiries → New enquiry → Upload reads Excel by matching columns, which needs no setup. For **photos, screenshots and PDFs** the app can use Claude to read the file much more accurately. Without this setup it falls back to a basic text reader, which is weaker.

1. Create an API key at <https://console.anthropic.com> (Settings → API keys) and add a few dollars of credit. Reading one enquiry costs a few cents.
2. In Supabase: **Edge Functions → Deploy a new function**, name it exactly `extract-enquiry`, paste the whole of `app/supabase/functions/extract-enquiry/index.ts` and deploy. Leave "Verify JWT" **on**.
3. In Supabase: **Edge Functions → Secrets → Add new secret**: name `ANTHROPIC_API_KEY`, value your key. The key lives only in Supabase and is never in the website.
4. Try it: Enquiries → New enquiry → upload a photo. If the yellow notice "The AI reader is not set up yet" appears, steps 2–3 are not finished.

Only signed-in managers and admins can use it. To change the model later, add a secret `ANTHROPIC_MODEL`.

---

## Notifications and account approvals (`team-actions` function)

Rings people's phones for team calls (and tells them about missed calls) even when the app is closed, and lets an admin approve email and password changes. Needs migration 010. No API key or secret is needed.

1. In Supabase: **Edge Functions → Deploy a new function**, change the suggested name to exactly `team-actions` (any other name does not work, and it can't be renamed later), paste the whole of `app/supabase/functions/team-actions/index.ts` and deploy. Leave "Verify JWT" **on**.
2. In the app, an admin opens **Settings → General → Notifications → Turn on notifications**. This creates the signing keys once and stores them in the database. Only the function can read the private half.
3. Each person taps **Turn on** in the "Turn on call alerts" message on the home page, or opens **My profile** (their name at the top right, or at the bottom of the sidebar) and taps **Turn on** under Notifications on every phone or computer they use.
   - **iPhone/iPad:** first open the site in Safari, tap **Share → Add to Home Screen**, open the app from the Home Screen icon, then turn notifications on (iOS 16.4 or newer).
   - **Android/desktop:** works in Chrome, Edge and Firefox. If the browser has blocked the site, allow notifications for www.barakahims.com in the browser settings.

Notifications use the phone's normal alert sound. They are not a continuous ringtone: the alert repeats about every 12 seconds, for up to a minute. The person taps it, and the app opens on the call. A ringing notification turns into "Missed call" if nobody answers.

**Email and password changes.** People ask from My profile. Admins see the request on the **Users** page, with a badge in the sidebar, and get a notification. An approved email change happens at once, and the person signs in with the new email. An approved password change lets the person choose a new password in My profile within 24 hours. An admin's own request needs a different admin, unless they are the only admin.

> Note: Supabase itself still allows a signed-in user to change their own password through its API. The approval step is enforced by the app and the function, which covers normal use. Someone would need to write their own code against the Supabase API to get around it.

---

## Search engines and AI agents

The site has a small public front that search engines and AI agents may read: the homepage, `/about/`, `/contact/`, `/terms/`, `/llms.txt` and `/sitemap.xml`, plus Markdown copies (`/index.md`, `/about/index.md`, …). The text comes from the letterheads in `app/src/domain/companies.ts`. If a phone number or address changes, update these files in `app/public/` and the JSON-LD in `app/index.html`.

- **Every app page stays private.** They need a sign-in, are `Disallow`ed in `robots.txt` and send `X-Robots-Tag: noindex`. When you add a page to `src/App.tsx`, add it to `public/.htaccess`, `vite.config.ts` and `public/robots.txt` too. `npm test` fails until all four match.
- **Content signals:** `search=yes, ai-input=yes, ai-train=no`: content may be used for search and to answer questions, not to train AI models. Change the `Content-Signal` line in `robots.txt` to change this.
- **Unknown addresses return a real 404** (`404.html`), not the app.
- **Bot protection:** if a scanner reports that AI agents are blocked, the block comes from hPanel, not from this code. Check **Security** (bot protection / firewall) and the **CDN** settings for the website, allow verified AI crawlers (GPTBot, ClaudeBot, PerplexityBot, …), then scan again.
- **Social profiles:** add LinkedIn, Google Business and similar profile URLs to the `sameAs` lists in the JSON-LD in `app/index.html` once you have them.
