# SEO Reports (biztalbox)

Client-facing monthly SEO dashboards. The team fills one Excel template per client per month,
uploads it, and the client sees every month on one secret link: `https://<your-domain>/r/<share-token>`.

## Status

| Phase | What | State |
|---|---|---|
| 1 | Fixed Excel template, Excel parser with validation, client dashboard with month history | done (demo data) |
| 2 | Admin panel: login, clients, upload + preview + publish, Supabase storage | next |
| 3 | Custom domain on Vercel, logo per client, email when a report is published | after phase 2 |

## Run locally

```bash
npm install
npm run import:samples   # parses samples/*.xlsx into data/demo/*.json
npm run dev              # http://localhost:3000 -> demo client link
```

## Files

- `templates/SEO_Report_Template.xlsx` — the blank template the team fills each month.
- `scripts/make_template.py` — generates the template (sheet names + headers are the contract with the parser).
- `samples/` — Grafdoer November and December moved into the template.
- `scripts/convert_grafdoer.py` — one-off conversion of the old free-form reports (numbers from screenshots typed in, marked in comments).
- `src/lib/parseReport.ts` — reads a filled template; returns `errors` (upload refused) and `warnings` (accepted, shown to the uploader).
- `src/lib/analytics.ts` — changes, keyword buckets, striking distance, low CTR, movers, tracked-keyword changes, history.
- `src/lib/store.ts` — data access. Demo reads `data/demo/*.json`; phase 2 replaces it with Supabase.
- `src/app/r/[token]/page.tsx` — the client dashboard.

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
