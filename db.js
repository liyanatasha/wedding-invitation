const Database = require('better-sqlite3');
const db = new Database('wedding.db');

// 1. Guests Table
db.exec(`
  CREATE TABLE IF NOT EXISTS guests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE,
    name TEXT NOT NULL,
    max_pax INTEGER NOT NULL,
    attending_pax INTEGER DEFAULT 0,
    status TEXT DEFAULT 'pending', -- 'attending', 'declined', 'pending'
    notes TEXT,
    updated_at DATETIME
  )
`);

// 2. Settings Table (For deadline & active toggle)
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  )
`);

// Insert default settings if empty
const deadline = db.prepare("SELECT value FROM settings WHERE key = 'deadline'").get();
if (!deadline) {
  db.prepare("INSERT INTO settings (key, value) VALUES ('deadline', '2025-12-01')").run();
  db.prepare("INSERT INTO settings (key, value) VALUES ('rsvp_active', '1')").run();
}

// Seed dummy guests if empty
const count = db.prepare('SELECT COUNT(*) as count FROM guests').get();
if (count.count === 0) {
  const insert = db.prepare('INSERT INTO guests (slug, name, max_pax) VALUES (?, ?, ?)');
  insert.run('philip-bobby', 'Philip Bobby & Keluarga', 4);
  insert.run('lilyana', 'Lilyana Faratasha', 1);
  insert.run('boboy', 'Joshua & Pasangan', 2);
}

module.exports = db;