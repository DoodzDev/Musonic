-- Volume normalization (issue #27): how loud each file is, as ReplayGain 2 values (gain in dB
-- to reach -18 LUFS, peak where 1.0 is full scale), from its tags or measured by the server.

ALTER TABLE track_file ADD COLUMN replay_track_gain REAL;
ALTER TABLE track_file ADD COLUMN replay_track_peak REAL;
ALTER TABLE track_file ADD COLUMN replay_album_gain REAL;
ALTER TABLE track_file ADD COLUMN replay_album_peak REAL;
-- 0 = tags not read yet, 1 = from the tags, 2 = measured, 3 = could not be measured,
-- 4 = no tags, to measure.
ALTER TABLE track_file ADD COLUMN replay_state INTEGER NOT NULL DEFAULT 0;
CREATE INDEX track_file_replay ON track_file(replay_state) WHERE replay_state IN (0, 4);
