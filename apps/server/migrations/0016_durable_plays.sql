-- Listening statistics (ADR-038): the play history outlives the songs. A deleted song leaves
-- its plays behind with a copy of what the statistics need, taken by a trigger at deletion so
-- that counting a play costs nothing more.
CREATE TABLE scrobble_new (
    id          INTEGER PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    track_id    TEXT REFERENCES track(id) ON DELETE SET NULL,
    played_at   INTEGER NOT NULL,
    client      TEXT,
    tz          TEXT,              -- IANA zone of the device when heard, when it sent one
    -- Filled only once the song is gone.
    title       TEXT,
    artists     TEXT,              -- names, '|'-separated, in credit order
    album       TEXT,
    duration_ms INTEGER,
    year        INTEGER,
    genres      TEXT               -- names, '|'-separated
) STRICT;
-- A play whose song is already gone (kept while foreign keys were off) stays, without it.
INSERT INTO scrobble_new(id, user_id, track_id, played_at, client)
    SELECT id, user_id,
           CASE WHEN EXISTS (SELECT 1 FROM track t WHERE t.id = scrobble.track_id) THEN track_id END,
           played_at, client
      FROM scrobble;
DROP TABLE scrobble;
ALTER TABLE scrobble_new RENAME TO scrobble;
CREATE INDEX scrobble_user ON scrobble(user_id, played_at);
CREATE INDEX scrobble_track ON scrobble(track_id);

CREATE TRIGGER scrobble_keep_track BEFORE DELETE ON track
WHEN EXISTS (SELECT 1 FROM scrobble WHERE track_id = OLD.id)
BEGIN
    UPDATE scrobble SET
        title = OLD.title,
        artists = (SELECT group_concat(name, '|') FROM (
            SELECT a.name FROM track_artist ta JOIN artist a ON a.id = ta.artist_id
             WHERE ta.track_id = OLD.id AND ta.role = 'artist'
             ORDER BY ta.position, a.name)),
        album = (SELECT title FROM album WHERE id = OLD.album_id),
        duration_ms = OLD.duration_ms,
        -- A year 0 tag means no year.
        year = coalesce(nullif(OLD.year, 0),
            (SELECT coalesce(nullif(year, 0), nullif(CAST(substr(release_date, 1, 4) AS INTEGER), 0))
               FROM album WHERE id = OLD.album_id)),
        genres = coalesce(
            (SELECT group_concat(name, '|') FROM (
                SELECT g.name FROM track_genre tg JOIN genre g ON g.id = tg.genre_id
                 WHERE tg.track_id = OLD.id ORDER BY g.name)),
            (SELECT group_concat(name, '|') FROM (
                SELECT g.name FROM album_genre ag JOIN genre g ON g.id = ag.genre_id
                 WHERE ag.album_id = OLD.album_id ORDER BY g.name)))
    WHERE track_id = OLD.id;
END;

-- Online albums whose genres were asked of the catalogue (once each, even when it has none).
CREATE TABLE album_genre_check (
    album_id   TEXT PRIMARY KEY REFERENCES album(id) ON DELETE CASCADE,
    checked_at INTEGER NOT NULL,
    failures   INTEGER NOT NULL DEFAULT 0   -- 0: done; else tries Deezer refused so far
) STRICT;
