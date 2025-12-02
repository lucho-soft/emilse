const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'emilse.sqlite');
const db = new DatabaseSync(dbPath);

const INIT_SQL = `
CREATE TABLE IF NOT EXISTS actors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  actor_id INTEGER,
  account_id INTEGER,
  account_from_id INTEGER,
  account_to_id INTEGER,
  amount REAL NOT NULL,
  category TEXT,
  description TEXT,
  date TEXT NOT NULL,
  dollar_rate REAL,
  created_at TEXT DEFAULT (datetime('now'))
);
`;

db.exec(INIT_SQL);

const seedActors = ['Emilse', 'Gerardo', 'Nestor', 'Leandro'];
const seedAccounts = ['Frances', 'Galicia', 'Efectivo'];

const actorCount = db.prepare('SELECT COUNT(*) as count FROM actors').get().count;
if (actorCount === 0) {
  const stmt = db.prepare('INSERT INTO actors (name) VALUES (?)');
  for (const name of seedActors) {
    stmt.run(name);
  }
}

const accountCount = db.prepare('SELECT COUNT(*) as count FROM accounts').get().count;
if (accountCount === 0) {
  const stmt = db.prepare('INSERT INTO accounts (name) VALUES (?)');
  for (const name of seedAccounts) {
    stmt.run(name);
  }
}

module.exports = db;
