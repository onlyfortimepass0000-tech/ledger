# Baithak Counter Ledger

Order entry, live ingredient stock and sales analytics for the Baithak cafe counter.
The entry screen follows the cafe's paper ledger: **Sr. No. → Table → Item → Q → Price → Total**,
with the bill total circled.

- **Orders**: tap items (or the Quick Tab), pick the table, save. Each saved entry deducts
  its recipe ingredients from stock automatically and shows what was used.
- **Tables**: tap a table to see everything ordered there (item, price, quantity, table total).
  Rounds of orders add up on one bill until you **Settle & invoice**, which frees the table and
  downloads the invoice. Recent bills can be downloaded again any time.
- **Kitchen**: every order arrives here, newest on top, with a big **Mark served / undo** button.
  It refreshes itself every few seconds, can beep on new orders, and keeps the screen awake.
- **Invoices**: an 80 mm receipt-style PDF (table, items, total, date). It is built in the browser,
  so any number of invoices puts no load on the server. Counter orders (no table) are paid at once
  and get their own invoice.
- **Inventory**: live stock with low-stock warnings and restock / set-exact adjustments.
- **Analytics**: revenue, top sellers, and which ingredient is used most and which items drive it.

Works on phone (bottom tab bar + order sheet), tablet and laptop.

## Stack

| Part | Tech |
| --- | --- |
| UI | React 19, Vite, React Router, TanStack Query (`src/`) |
| API | Vercel Functions in `api/` (shared code in `server/`, types in `shared/`) |
| Database | Postgres (Neon via the Vercel Storage tab), driver `postgres` |

## Deploying on Vercel

1. Import the repo as a Vite project (this repo's `vercel.json` already sets the framework and region).
2. **Storage tab → Create Database → Neon**, connect it to the project for all environments.
   That adds `DATABASE_URL` automatically.
3. Deploy. `npm run build` first runs `scripts/migrate.mjs`, which creates the tables and, on a
   brand-new database only, loads the starting menu, ingredients and recipes from `db/seed.sql`.
   It is safe to run on every deploy and never deletes or overwrites data.

If `DATABASE_URL` is missing, the build still succeeds and the app shows a clear
"database is not connected" message instead of crashing.

## Local development

```bash
npm install
cp .env.example .env        # then set DATABASE_URL to any Postgres you have
export DATABASE_URL=postgres://user:pass@127.0.0.1:5432/baithak
npm run db:migrate          # create tables + starting menu
npm run dev:api &           # the /api functions on :3001
npm run dev                 # the UI on :5173 (proxies /api)
```

`npm run typecheck` checks the whole project.

### Load test

With a **test** database behind `npm run dev:api` (the script refuses non-local servers because it writes orders):

```bash
DATABASE_URL=postgres://... npm run stress -- --cashiers 8 --kitchens 4 --seconds 30
```

It runs cashiers (order, view bill, settle, fetch invoice) and kitchen screens in parallel, then
checks the database: no lost or doubled orders, no repeated Sr. No., one open bill per table,
bill totals = item totals, nothing added to a settled bill, stock = before + every movement.

### Business details on the invoice

The invoice header shows the cafe name. Add the address / phone / GSTIN lines in
`CAFE_HEADER_LINES` in `shared/cafe.ts` and they print under the name.

## Customising

- Menu, prices and recipes: `db/seed.sql` (only applied to an empty database), or edit the tables directly.
- Number of tables in the picker: `TABLE_COUNT` in `shared/cafe.ts`.
- The cafe's day (serial numbers restart, "Today" starts) runs on India time: `CAFE_TIMEZONE` in `shared/cafe.ts`.
