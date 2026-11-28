CREATE TABLE shows (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    poster_url TEXT NOT NULL DEFAULT '',
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    age INTEGER NOT NULL CHECK (age BETWEEN 0 AND 18),
    stage TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    director TEXT NOT NULL DEFAULT '',
    cast TEXT NOT NULL DEFAULT '',
    is_hidden INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1)),
    is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1))
);
CREATE TABLE performances (
    id INTEGER PRIMARY KEY,
    show_id INTEGER NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
    starts_at INTEGER NOT NULL,
    stage TEXT NOT NULL DEFAULT '',
    price_kopecks INTEGER NOT NULL CHECK (price_kopecks >= 0),
    status TEXT NOT NULL CHECK (status IN ('available', 'limited', 'sold_out')),
    ticket_embed TEXT NOT NULL DEFAULT '',
    ticket_url TEXT NOT NULL DEFAULT ''
);
CREATE INDEX performances_show_date ON performances(show_id, starts_at);
CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    show_id INTEGER NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
    performance_id INTEGER REFERENCES performances(id) ON DELETE SET NULL,
    kind TEXT NOT NULL CHECK (kind IN ('show_view', 'buy_click')),
    created_at INTEGER NOT NULL
);
CREATE INDEX events_date_show ON events(created_at, show_id);
CREATE TABLE admins (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL
);
CREATE TABLE admin_sessions (
    token_hash TEXT PRIMARY KEY,
    admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
);
CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
