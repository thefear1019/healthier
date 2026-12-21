# Healthier

A personal food diary website. Photograph or type each meal, and Claude estimates the nutrients, scores the meal and helps you spot food sensitivities. Sign in with Google or an emailed link; each person's data is private to their account.

- **Hosting:** Vercel (free), serves the site and the `/api` functions.
- **Login and data:** Supabase (free), with row-level security so each account only sees its own rows.
- **AI:** Claude API, called only from `api/claude.js`, so the API key never reaches the browser.

## Setup (about 20 minutes, works from a phone browser)

### 1. Supabase (login and database)
1. Go to supabase.com, sign in with GitHub, and create a **New project** (region: Southeast Asia, Singapore). Save the database password somewhere safe.
2. Open **SQL Editor**, paste everything from `supabase/setup.sql`, and tap **Run**.
3. Open **Project Settings > API keys** (or **Data API**) and copy the **Project URL** and the **anon / publishable key**.

### 2. Claude API key
1. Go to console.anthropic.com, sign in, add a few dollars of credit under **Billing**.
2. Under **API keys**, create a key and copy it (it starts with `sk-ant-`).

### 3. Vercel (the website)
1. Go to vercel.com, sign up with GitHub, tap **Add New > Project**, and import the `plate-log` repository.
2. Before deploying, open **Environment Variables** and add:
   | Name | Value |
   |---|---|
   | `SUPABASE_URL` | the Project URL from step 1 |
   | `SUPABASE_ANON_KEY` | the anon / publishable key from step 1 |
   | `ANTHROPIC_API_KEY` | the key from step 2 |
   | `ALLOWED_EMAILS` | your email (comma-separate several); only these accounts can use Claude |
3. Tap **Deploy**. Your site address appears, like `healthier-abc.vercel.app`.

### 4. Tell Supabase your site address
In Supabase, open **Authentication > URL Configuration**. Set **Site URL** to your Vercel address and add the same address under **Redirect URLs**. Now the emailed sign-in link works.

### 5. Optional: Google sign-in
1. In Google Cloud Console (console.cloud.google.com), create a project, then **APIs & Services > OAuth consent screen** (External, add your email as a test user), then **Credentials > Create credentials > OAuth client ID** (Web application).
2. Under **Authorized redirect URIs**, add `https://<your-project>.supabase.co/auth/v1/callback`.
3. Copy the client ID and secret into Supabase **Authentication > Sign In / Providers > Google** and turn it on.

### 6. Put it on your home screen
Open the site in Chrome on Android, tap the menu, then **Add to Home screen**. It opens like an app, and the camera button works directly.

## Custom domain later
Buy a domain (Vercel, Cloudflare or a Malaysian registrar for `.my`), then in Vercel open **Settings > Domains**, add it and follow the DNS instructions. Then update the Site URL and Redirect URLs in Supabase (step 4) to the new domain.

## Notes
- Model: `claude-opus-5-5` by default. Set `CLAUDE_MODEL` in Vercel to change it (for example `claude-sonnet-5-5` costs about half).
- Supabase free projects pause after a week with no use; open the Supabase dashboard and tap **Restore** if that happens.
- Supabase's built-in email sender allows only a few sign-in emails per hour, which is fine for personal use.
