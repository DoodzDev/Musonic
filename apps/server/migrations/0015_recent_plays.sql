-- "Recently played" of each account (issue #18): what was launched (an album, a playlist,
-- liked songs, the whole library, a Magic Mix, an artist or a song alone), newest first, the
-- same on every device. Names are copied in so the shelf shows without another request.

CREATE TABLE recent_play (
    user_id   TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    kind      TEXT NOT NULL CHECK (kind IN ('album', 'playlist', 'liked', 'library', 'mix', 'artist', 'song')),
    item_id   TEXT NOT NULL,              -- album, playlist, artist or song id; the genre of a mix
    name      TEXT NOT NULL DEFAULT '',
    artist    TEXT,
    cover_art TEXT,
    played_at INTEGER NOT NULL,           -- milliseconds since 1970, as the clients count
    PRIMARY KEY (user_id, kind, item_id)
) STRICT;

CREATE INDEX recent_play_latest ON recent_play(user_id, played_at DESC);
