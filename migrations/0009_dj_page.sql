-- /dj as a DJ page (2026-12-15): the first mix (audio in R2, served by /media with range requests), its real waveform,
-- the DJ photos (album 'dj') and Instagram in the site's links.
-- Every statement can run twice (IF NOT EXISTS, INSERT OR IGNORE, WHERE NOT EXISTS), and edits and deletions in /admin win.

-- A mix's loudness over time, 240 levels as letters 1-9a-z, kept by audio link: a session shows it only while its
-- audio link is that file (a new link in /admin simply has none). Written by migrations only; read by content.ts.
CREATE TABLE IF NOT EXISTS dj_waveforms (
  audio_url TEXT PRIMARY KEY,
  levels TEXT NOT NULL,
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO dj_sessions (id, number, title, date, description, audio_url, tracklist, duration, cover_key, sort_order, published, created_at, updated_at)
SELECT 'mix-001', (SELECT COALESCE(MAX(number), 0) + 1 FROM dj_sessions), 'house mix 001', '2026-12-15',
  '24 minutes of house, recorded in one continuous take.',
  'https://huismax.com/media/mixes/mix001-b5e5631cf7.m4a', '', '24:11', '', (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM dj_sessions), 1, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM dj_sessions WHERE audio_url LIKE '%/media/mixes/%');

INSERT OR IGNORE INTO dj_waveforms (audio_url, levels, created_at) VALUES
  ('https://huismax.com/media/mixes/mix001-b5e5631cf7.m4a',
  'pjzzyzwxyyyzzzxtuvuspitzzyzxzzyxzyzwzytghghuzzyvzzzzzwzzyxxrhhhhhggfdtzzzyyyyytkhxxxxxxxxvwxxxvfffhwvxxxyxxxxvusnkkjhvwvwjuwvwnoulkmjgghhhouwvwutvvtyysntonwyyyyyyyyywvvlruyyyxyyxyxxyxpqsttwvrvukooomuwwwrsxvvtjkiktxwwwqwuvwvwxxlnqnlvxxxxwxvj', '2026-12-15T00:00:00.000Z');

INSERT OR IGNORE INTO photos (id, album, image_key, thumb_key, width, height, title, caption, location, taken_at, sort_order, published, created_at, updated_at) VALUES
  ('djphoto1', 'dj', 'photos/dj/djphoto1-4cec57d8e5.webp', 'photos/dj/djphoto1-4cec57d8e5-t.webp', 1086, 1448, 'huismax, headphones around his neck', '', '', '', 1, 1, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('djphoto2', 'dj', 'photos/dj/djphoto2-9ea63da94c.webp', 'photos/dj/djphoto2-9ea63da94c-t.webp', 1536, 1024, 'huismax backstage in a leather jacket', '', '', '', 2, 1, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('djphoto3', 'dj', 'photos/dj/djphoto3-61c771a947.webp', 'photos/dj/djphoto3-61c771a947-t.webp', 1536, 1024, 'huismax mixing on a DJ controller', '', '', '', 3, 1, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'),
  ('djphoto4', 'dj', 'photos/dj/djphoto4-4140325e5e.webp', 'photos/dj/djphoto4-4140325e5e-t.webp', 1200, 1600, 'huismax at the mixer between two turntables', '', '', '', 4, 1, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z');

INSERT OR IGNORE INTO links (id, label, url, sort_order, visible, created_at, updated_at)
SELECT 'link-instagram', 'instagram', 'https://www.instagram.com/huismaxx/', (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM links), 1, '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM links WHERE url LIKE '%instagram.com/huismaxx%');
