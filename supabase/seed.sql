-- Local development only (`supabase db reset` / `supabase start`); never runs on the cloud project.
-- The asset catalog is a migration (20261212090100_asset_catalog.sql) so production gets it too.

-- Let the quant ingest job log in locally:
--   DATABASE_URL=postgresql://crux_ingest:crux-ingest-local-only@127.0.0.1:54322/postgres
-- In the cloud project the password is set by hand in the SQL editor, never committed.
alter role crux_ingest with login password 'crux-ingest-local-only';
