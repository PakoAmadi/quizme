-- Roles live in user_roles since 010, and the API reads them from there.
-- Contract step of expand / contract: the single-role column goes away.
ALTER TABLE users DROP COLUMN role;