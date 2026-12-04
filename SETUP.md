# Setup

Everything below is a one-time job except the "Run it" section. Budget about 20 minutes.

## 1. Create the Supabase project

- Go to https://supabase.com/dashboard and create a new project (the free tier is fine).
- Pick the **US West** region. It is the closest one to Hawaii.
- Wait for the project to finish provisioning (about a minute).

## 2. Create the tables

- In the Supabase dashboard open **SQL Editor**, then **New query**.
- Paste the whole contents of `supabase/schema.sql` and click **Run**.
- You should see "Success. No rows returned". The script is safe to run again later.

## 3. Copy the API settings

- Open **Project Settings** > **API Keys** (older dashboards call it **API**).
- Copy the **Project URL** (looks like `https://abcdefgh.supabase.co`).
- Copy the **publishable** key (starts with `sb_publishable_`). If you only see an **anon** key, that works too.

## 4. Auth settings in Supabase

- Open **Authentication** > **URL Configuration**.
- Set **Site URL** to `http://localhost:3000` for now. You will change it to the Vercel address after the first deploy.
- Under **Redirect URLs** add these two:
  - `http://localhost:3000/auth/callback`
  - `http://localhost:3000/auth/confirm`
- Email sign-in (magic link) is on by default, nothing to do there.
- Magic links only work in the browser that asked for them, and only once. Click the link one time, in the same browser.
- Optional, later: custom email templates. Supabase only lets you edit the email templates once you connect your own SMTP provider (**Authentication** > **Emails** > **SMTP Settings**; Resend or Brevo have free tiers). Once that is in place, two upgrades are worth making in the **Magic link or OTP** template:
  - Add the 6-digit code so you can type it instead of clicking: `Your code: {{ .Token }}` (the sign-in page already has the code box).
  - Make the link work from any device by pointing it at the app instead of Supabase:
    `<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/">Sign in</a>`

## 5. Google sign-in (can wait until later)

- Until this is done, put `NEXT_PUBLIC_GOOGLE_LOGIN=off` in your env file so the Google button is hidden. Email sign-in works on its own.
- Go to https://console.cloud.google.com, create a project (or reuse one).
- **APIs & Services** > **OAuth consent screen**: External, fill in the app name and your email, add yourself as a test user.
- **APIs & Services** > **Credentials** > **Create credentials** > **OAuth client ID** > Web application.
- Authorized redirect URI: `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback` (the project ref is the first part of your Project URL).
- Copy the Client ID and Client Secret.
- In Supabase open **Authentication** > **Sign In / Providers** > **Google**, turn it on, paste both values, save.
- Remove `NEXT_PUBLIC_GOOGLE_LOGIN=off` from the env file (or set it to `on`).

## 6. Run it on your Mac

- Open Terminal and run:
  - `cd video-feed-app`
  - `cp .env.example .env.local`
  - Open `.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from step 3.
  - `npm install`
  - `npm run dev`
- Open http://localhost:3000, enter your email, click the link in the email once (in the same browser), and you are in.
- Click **Add**, paste a YouTube link, pick or create a collection, save. It shows up on the feed.
- To check that link metadata works from the terminal: `npm run resolve "https://www.youtube.com/watch?v=dQw4w9WgXcQ"`

## 7. Keep it to yourself (optional)

- Two ways, pick either or both:
  - In `.env.local` (and later on Vercel) set `ALLOWED_EMAILS=you@example.com`. Anyone else gets "invite-only" on the sign-in page.
  - After your own account exists: Supabase **Authentication** > **Sign In / Providers** > turn off **Allow new users to sign up**.
- Row-level security is on regardless, so even a stray account could only ever see its own empty library.

## 8. Push to GitHub

- The repo is already initialized with a first commit. From the project folder:
  - If you have the GitHub CLI: `gh repo create video-feed-app --private --source=. --push`
  - Otherwise create an empty private repo on github.com, then:
    - `git remote add origin git@github.com:YOUR-USER/video-feed-app.git`
    - `git push -u origin main`

## 9. Deploy to Vercel

- Go to https://vercel.com/new and import the GitHub repo. Framework is detected as Next.js, leave the defaults.
- Add environment variables before the first deploy:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  - `NEXT_PUBLIC_SITE_URL` = `https://YOUR-APP.vercel.app` (you can set this after the first deploy once you know the address, then redeploy)
  - `ALLOWED_EMAILS` if you use it
- Deploy. Then back in Supabase **Authentication** > **URL Configuration**:
  - Site URL: `https://YOUR-APP.vercel.app`
  - Redirect URLs, add:
    - `https://YOUR-APP.vercel.app/auth/callback`
    - `https://YOUR-APP.vercel.app/auth/confirm`
    - If you want sign-in to work on Vercel preview deployments too: `https://video-feed-app-*-YOUR-VERCEL-USER.vercel.app/**` (Vercel's preview address pattern; keep it scoped to your account, not all of vercel.app)
- Every push to `main` deploys automatically from here on.

## 10. Handy extras

- Add from any page with a bookmarklet. Make a new bookmark with this as the address (swap in your domain):
  `javascript:location.href='https://YOUR-APP.vercel.app/add?url='+encodeURIComponent(location.href)`
- On iPhone, a Shortcut that takes the share-sheet URL and opens `https://YOUR-APP.vercel.app/add?url=[URL]` does the same from the share menu.
- Useful commands:
  - `npm run typecheck` type check
  - `npm run lint` lint
  - `npm test` offline tests for the link resolver
  - `npm run build` production build, same as Vercel runs
