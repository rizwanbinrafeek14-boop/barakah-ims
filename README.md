# Barakah Group IMS

Inventory, quotations and purchasing for **Barakah Valves**, **Iron Spring** and **Stable Way**.

| Folder | What it is |
|---|---|
| `app/` | **v2:** the new responsive app (desktop, tablet, phone, installable). See [`app/README.md`](app/README.md) |
| `app/supabase/migrations/` | Safe, additive database updates for v2. They never delete data |
| `app/supabase/test/` | A local test that runs every migration twice against a copy of the live schema |
| `index.html`, `mobile.html` | v1 (legacy). Still live until cutover |
| `DEPLOY.md` | **How to go live on your own domain (Hostinger)** |
