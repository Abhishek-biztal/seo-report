# SEO Reports (biztalbox)

Client-facing monthly SEO dashboards. The team fills one Excel template per client per month,
uploads it, and the client sees every month on one secret link: `https://<your-domain>/r/<share-token>`.

## Status

| Phase | What | State |
|---|---|---|
| 1 | Fixed Excel template, Excel parser with validation, client dashboard with month history | done |
| 2 | Admin panel: login, clients, upload → check → draft → preview → publish, Supabase storage | done |
| 3 | Deploy on Vercel with your domain | your steps below |

## How the team uses it

1. Log in at `/admin` with the team password.
2. **Add client** (name + website). Each client gets a secret link `/r/<token>`.
3. Fill `SEO_Report_Template.xlsx` (download link in the admin bar) for the month and **Upload & check**.
   - Errors (wrong headers, `54,00`, logins in Backlinks…) → nothing is saved; the cell is named.
   - Passes → saved as a **Draft**. Uploading the same month again replaces it.
4. **Preview** (shows drafts), then **Publish**. The client link now shows that month too.
5. **Copy link** and send it. **Make a new link** if it reached the wrong person (old link dies at once).

## Deploy (one time)

1. **Supabase** → New project → SQL Editor → paste `supabase/schema.sql` → Run.
   Then Project Settings → API: copy the Project URL and the `service_role` key.
2. **Vercel** → Add New → Project → import `Abhishek-biztal/seo-report`.
   Before deploying, add the environment variables from `.env.example`
   (`ADMIN_PASSWORD`, `SESSION_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_AGENCY_NAME`).
   Generate `SESSION_SECRET` with `openssl rand -base64 48`.
3. **Domain**: Vercel project → Settings → Domains → add `reports.biztalbox.com`; at your DNS provider add the
   CNAME record Vercel shows. Set `NEXT_PUBLIC_SITE_URL=https://reports.biztalbox.com` and redeploy.
4. Open `/admin`, add Grafdoer, upload `samples/Grafdoer_2026-11.xlsx` and `samples/Grafdoer_2026-12.xlsx`, publish both.

## Run locally

```bash
npm install
npm run dev              # http://localhost:3000/admin  (password "admin" in development)
```

Without Supabase keys the app uses `data/local/db.json`, seeded from `data/demo/*.json`
(`npm run import:samples` rebuilds the demo from `samples/*.xlsx`). In production on Vercel it refuses to start without Supabase.

## Files

- `templates/SEO_Report_Template.xlsx` — the blank template the team fills each month.
- `scripts/make_template.py` — generates the template (sheet names + headers are the contract with the parser).
- `samples/` — Grafdoer November and December moved into the template.
- `scripts/convert_grafdoer.py` — one-off conversion of the old free-form reports (numbers from screenshots typed in, marked in comments).
- `src/lib/parseReport.ts` — reads a filled template; returns `errors` (upload refused) and `warnings` (accepted, shown to the uploader).
- `src/lib/analytics.ts` — changes, keyword buckets, striking distance, low CTR, movers, tracked-keyword changes, history.
- `src/lib/store.ts` — data access: Supabase in production, local JSON file in development.
- `src/lib/auth.ts`, `src/middleware.ts` — team password login with a signed cookie; guards `/admin`.
- `src/app/admin/*` — admin panel (clients, upload, preview, publish).
- `supabase/schema.sql` — database tables (RLS on, server-only access).
- `src/app/r/[token]/page.tsx` + `src/components/ReportView.tsx` — the client dashboard.

## What the uploader checks

- All 10 sheets present, header rows unchanged.
- Numbers are numbers. `331k` / `35s` are accepted with a warning; `54,00` (misplaced comma) is refused.
- CTR written as a fraction (0.007) is converted to 0.7% with a warning.
- Clicks never exceed impressions; positions in range; report month like `2026-12`.
- Backlinks sheet refuses extra columns or email addresses, so logins never reach a client.

## Notes

- Reports with different period lengths (e.g. 30 vs 20 days) get a warning on the trend chart, and
  month-to-month chips are hidden where they would compare unequal periods.
- Pages are `noindex`; the share token is the only key, so treat links like passwords.
