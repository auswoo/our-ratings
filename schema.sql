CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  place TEXT NOT NULL,
  item TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  monkey_tortilla REAL NOT NULL,
  monkey_fillings REAL NOT NULL,
  monkey_salsa REAL NOT NULL,
  monkey_value REAL NOT NULL,
  tree_tortilla REAL NOT NULL,
  tree_fillings REAL NOT NULL,
  tree_salsa REAL NOT NULL,
  tree_value REAL NOT NULL,
  comments TEXT NOT NULL DEFAULT '',
  photo_key TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_attempts (
  ip TEXT NOT NULL,
  ts INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_attempts_ip_ts ON auth_attempts (ip, ts);
