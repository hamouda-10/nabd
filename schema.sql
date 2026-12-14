PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'donor',
  blood_type TEXT,
  governorate TEXT,
  city TEXT,
  lat REAL,
  lon REAL,
  available INTEGER NOT NULL DEFAULT 1,
  last_donation TEXT,
  weight INTEGER,
  gender TEXT,
  hospital_name TEXT,
  license_no TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  donations_count INTEGER NOT NULL DEFAULT 0,
  responses_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  patient_name TEXT,
  blood_type TEXT NOT NULL,
  units INTEGER NOT NULL DEFAULT 1,
  urgency TEXT NOT NULL DEFAULT 'urgent',
  governorate TEXT NOT NULL,
  city TEXT,
  hospital_name TEXT NOT NULL,
  lat REAL,
  lon REAL,
  needed_by TEXT,
  notes TEXT,
  contact_phone TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  fulfilled_at TEXT
);

CREATE TABLE IF NOT EXISTS responses (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  donor_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  confirm_code TEXT,
  created_at TEXT NOT NULL,
  responded_at TEXT,
  attended_at TEXT,
  UNIQUE(request_id, donor_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  link TEXT,
  seen INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  name TEXT NOT NULL,
  blood_type TEXT,
  governorate TEXT,
  body TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'user',
  approved INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS centers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  governorate TEXT NOT NULL,
  city TEXT,
  address TEXT,
  lat REAL,
  lon REAL,
  hours TEXT,
  kind TEXT NOT NULL DEFAULT 'center',
  verified INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS attempts (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  first_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status, created_at);
CREATE INDEX IF NOT EXISTS idx_requests_blood ON requests(blood_type, governorate);
CREATE INDEX IF NOT EXISTS idx_responses_req ON responses(request_id);
CREATE INDEX IF NOT EXISTS idx_responses_donor ON responses(donor_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
