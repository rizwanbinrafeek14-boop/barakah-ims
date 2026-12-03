# Barakah IMS v2 (app)

React 19 + TypeScript + Vite + Tailwind CSS v4, on the existing Supabase project.

```bash
npm install
npm run dev        # http://localhost:5173 (talks to the live Supabase project)
npm test           # domain unit tests (Vitest)
npm run lint && npm run typecheck
npm run build      # → dist/ (static files + .htaccess for Hostinger)
```

Override the backend with `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in `.env.local`.

## Layout

| Path | What lives there |
|---|---|
| `src/domain/` | Business rules as pure, tested functions: product codes, catalogue, stock rules, VAT, companies, import heuristics |
| `src/data/` | Supabase queries (React Query hooks), mutations and document numbers |
| `src/lib/` | Supabase client, auth and roles, the global dialog store, theme, navigation |
| `src/components/` | UI kit (`ui/`), app shell (`layout/`) and shared widgets |
| `src/features/<area>/` | One folder per page area |
| `e2e/` | Mocked-Supabase Playwright harness: `shots.mjs` (screenshots) and `flows.mjs` (11 end-to-end flows) |

## Testing without the live database

```bash
npm run build && npx vite preview --port 4173 &
node e2e/flows.mjs                       # all flows must pass
node e2e/shots.mjs /tmp/shots / /products  # screenshots at desktop + phone sizes
```

The migrations have their own test, run against a throwaway local Postgres: `bash ../supabase/test/run.sh`.
