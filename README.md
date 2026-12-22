# ArcadeApp Web

Web port of ArcadeApp running on Cloudflare Workers + D1 (SQLite).

## Development

```bash
npm install
npx wrangler d1 migrations apply arcade-db --local
npm run dev
```

## Database Setup (Cloudflare D1)

1. Create a D1 database named `arcade-db` in Cloudflare Dashboard (**Storage & Databases → D1 SQL Database**) or via `npx wrangler d1 create arcade-db`.
2. Put the `database_id` into `wrangler.jsonc`.
3. Apply `migrations/0001_init.sql` (via the D1 Console in Cloudflare Dashboard or `npx wrangler d1 migrations apply arcade-db --remote`).

## Seeding from iOS `data2.txt`

Convert an exported `data2.txt` (`game,score,ISO8601_date`) into SQL:

```bash
python3 scripts/export_to_sql.py /path/to/data2.txt seed.sql
```

Then run `seed.sql` in the Cloudflare D1 Console or via `npx wrangler d1 execute arcade-db --remote --file=seed.sql`.

## Deployment

Configured for automatic deployment via Cloudflare Workers Builds on push to `main` (`npx wrangler deploy`).
