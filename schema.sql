CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'burrito',
  place TEXT NOT NULL,
  item TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  monkey_tortilla REAL,
  monkey_fillings REAL,
  monkey_salsa REAL,
  monkey_value REAL,
  monkey_overall REAL,
  monkey_comments TEXT NOT NULL DEFAULT '',
  monkey_item TEXT NOT NULL DEFAULT '',
  tree_tortilla REAL,
  tree_fillings REAL,
  tree_salsa REAL,
  tree_value REAL,
  tree_overall REAL,
  tree_comments TEXT NOT NULL DEFAULT '',
  tree_item TEXT NOT NULL DEFAULT '',
  lat REAL,
  lng REAL,
  photo_keys TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_attempts (
  ip TEXT NOT NULL,
  ts INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_attempts_ip_ts ON auth_attempts (ip, ts);
