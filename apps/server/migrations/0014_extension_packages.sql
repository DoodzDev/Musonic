-- Extensions shipped as files (.musonic, ADR-032): WebAssembly components run by the server.
-- Their package is kept in <data>/extensions/<id>.musonic (the previous version beside it, as
-- <id>.previous.musonic); `url` is where it came from (`file` when dropped in the console).
-- `settings` holds the values typed in the extension's Settings page, sealed (SecretBox).

ALTER TABLE extension ADD COLUMN kind TEXT NOT NULL DEFAULT 'http' CHECK (kind IN ('http', 'wasm'));
ALTER TABLE extension ADD COLUMN settings TEXT NOT NULL DEFAULT '';
