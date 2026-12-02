-- The project does not grant API access to new tables automatically, and that includes the service role
-- the server uses for crediting payments, payout accounts, codes, USSD and the platform admin. Grant it
-- everything in public now and for tables made later.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
