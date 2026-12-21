# Healthier

A personal food diary website. Photograph or type each meal, and Claude estimates the nutrients, scores the meal and helps you spot food sensitivities. Sign in with Google or an emailed link; each person's data is private to their account.

- **Website:** GitHub Pages (free), at `https://thefear1019.github.io/healthier/`.
- **Login, data and the Claude call:** Supabase (free). Row-level security means each account only sees its own rows. The Claude API key lives only in a Supabase Edge Function secret, never in this code.

## Setup (about 20 minutes, works from a phone browser)

### 1. Supabase project and database
1. Go to supabase.com, sign in with GitHub, and create a **New project** (region: Southeast Asia, Singapore). Save the database password somewhere safe.
2. Open **SQL Editor**, paste everything from `supabase/setup.sql`, and tap **Run**.
3. Open **Project Settings > API keys** (or **Data API**) and copy the **Project URL** and the **anon / publishable key**.

### 2. Put those two values in `config.js`
On GitHub, open `config.js`, tap the pencil, replace the two `PASTE_...` placeholders, and **Commit changes**. (Or send them to Claude to do it. They are public values, not secrets.)

### 3. Claude API key
1. Go to console.anthropic.com, sign in, and add a few dollars of credit under **Billing**.
2. Under **API keys**, create a key and copy it (it starts with `sk-ant-`). Keep this one secret.

### 4. The Claude function in Supabase
1. In Supabase, open **Edge Functions > Deploy a new function > Via Editor**.
2. Name it exactly `claude`, replace the sample code with everything from `supabase/functions/claude/index.ts`, and tap **Deploy**.
3. Open **Edge Functions > Secrets** and add:
   | Name | Value |
   |---|---|
   | `ANTHROPIC_API_KEY` | the key from step 3 |
   | `UNLIMITED_EMAILS` | your own email, so the daily limit never applies to you |
   | `DAILY_LIMIT` | optional, Claude requests each other person gets per day (default 20) |
   | `ALLOWED_EMAILS` | optional. Leave it out so anyone can sign up and use the app. Set it to a list of emails to allow only those people |

   Anyone who signs in uses **your** Claude credit. The daily limit caps that, and you can also set a monthly spend limit in console.anthropic.com under **Limits**.

### 4b. Your Admin page
1. Deploy a second function the same way: name it exactly `admin` and paste everything from `supabase/functions/admin/index.ts`.
2. Add the secret `ADMIN_EMAILS` with your email. An **Admin** tab then appears only when you sign in with that email: everyone's sign-ups, Claude use today and this week, meals logged, suggestions (mark done or delete), and a per-person daily limit (0 blocks someone).

### 5. Make the repo public, rename it and turn on GitHub Pages
1. In the GitHub repo, open **Settings**. Under **Repository name** type `healthier` and tap **Rename**.
2. At the bottom of **Settings**, in **Danger Zone**, tap **Change visibility** and choose **Public**.
3. Open **Settings > Pages**, set **Source** to **Deploy from a branch**, pick **main** and **/ (root)**, and **Save**. After a minute the site is live at `https://thefear1019.github.io/healthier/`.

### 6. Tell Supabase your site address
In Supabase, open **Authentication > URL Configuration**. Set **Site URL** to `https://thefear1019.github.io/healthier/` and add the same address under **Redirect URLs**. Now the emailed sign-in link works.

### 7. Optional: Google sign-in
1. In Google Cloud Console (console.cloud.google.com), create a project, then **APIs & Services > OAuth consent screen** (External, add your email as a test user), then **Credentials > Create credentials > OAuth client ID** (Web application).
2. Under **Authorized redirect URIs**, add `https://<your-project>.supabase.co/auth/v1/callback`.
3. Copy the client ID and secret into Supabase **Authentication > Sign In / Providers > Google** and turn it on.
4. So anyone (not just test users) can use Google sign-in, go back to **OAuth consent screen** and tap **Publish app**.

### 8. Put it on your home screen
Open the site in Chrome on Android, tap the menu, then **Add to Home screen**. It opens like an app, and the camera button works directly.

## Suggestions and donations
- Ideas sent with **Suggest an idea** land in Supabase **Table Editor > suggestions**.
- The **Buy me a coffee** button shows your USDT (Tron TRC20) address from `DONATE_USDT_TRC20` in `config.js`, with the QR in `donate-usdt-trc20.png` and a copy button. If you change the address, replace the QR image too. `DONATE_URL` can add an extra link (for example a buymeacoffee.com page).

## Custom domain later
Buy a domain, then in GitHub **Settings > Pages > Custom domain** enter it and add the DNS records GitHub shows. Then update the Site URL and Redirect URLs in Supabase (step 6).

## Notes
- Model: `claude-opus-5-5` by default. Add a `CLAUDE_MODEL` secret in Supabase to change it (for example `claude-sonnet-5-5` costs about half).
- Supabase free projects pause after a week with no use; open the Supabase dashboard and tap **Restore** if that happens.
- Supabase's built-in email sender allows only a few sign-in emails per hour, which is fine for personal use.
