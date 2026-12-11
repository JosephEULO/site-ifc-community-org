-- Undo 20261112100400_api_grants.sql: the API roles lose all access to our tables.
revoke all on all tables in schema public from anon, authenticated, service_role;
revoke all on all sequences in schema public from service_role;
