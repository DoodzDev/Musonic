-- Personalised avatar of each account (ADR-039, issue #22): JSON {kind, letter, color, motif},
-- checked by the server; NULL keeps the default (the initial of the name on orange).

ALTER TABLE user ADD COLUMN avatar TEXT;
