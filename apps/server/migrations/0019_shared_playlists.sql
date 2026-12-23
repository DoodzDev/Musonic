-- Shared playlists (ADR-034): the owner invites accounts of this server, who then add, remove and
-- move songs. Name, description, cover and members stay the owner's.
CREATE TABLE playlist_member (
    playlist_id TEXT NOT NULL REFERENCES playlist(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    added_at    INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (playlist_id, user_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX playlist_member_user ON playlist_member(user_id);

-- Who added the song; NULL = the owner. Not a reference: once the account is deleted, the song
-- stays, added by nobody known.
ALTER TABLE playlist_track ADD COLUMN added_by TEXT;
