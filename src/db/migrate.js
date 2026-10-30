"use strict";

const { CONTRIBUTOR_NAMES } = require("../domain/constants");
const { transferBase } = require("../domain/transfers");

const MIGRATIONS = [
  { id: "001_base_schema", up: baseSchema },
  { id: "002_movement_columns", up: movementColumns },
  { id: "003_transfer_group", up: transferGroupColumn },
  { id: "004_indexes", up: movementIndexes },
  { id: "005_link_legacy_transfers", up: linkLegacyMigration },
  { id: "006_sessions", up: sessionsTable },
];

function tableExists(db, name) {
  return Boolean(db.prepare(
    "SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?"
  ).get(name));
}

function columnNames(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name);
}

function appliedIds(db) {
  if (!tableExists(db, "schema_migrations")) return new Set();
  return new Set(db.prepare("SELECT id FROM schema_migrations").all().map((row) => row.id));
}

function ensureMigrationTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);
}

function addColumn(db, table, name, definition) {
  if (columnNames(db, table).includes(name)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
  return true;
}

function baseSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS contributors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      contributor_id INTEGER NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('IN','OUT')),
      category TEXT NOT NULL CHECK(category IN ('EMILSE','DEPTO')),
      description TEXT,
      amount_local REAL NOT NULL,
      currency TEXT NOT NULL,
      fx_to_usd REAL NOT NULL,
      amount_usd REAL NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      movement_kind TEXT NOT NULL DEFAULT 'NORMAL',
      bank TEXT,
      transfer_group_id TEXT,
      FOREIGN KEY (contributor_id) REFERENCES contributors(id)
    )
  `);
}

function movementColumns(db) {
  addColumn(db, "movements", "movement_kind", "movement_kind TEXT NOT NULL DEFAULT 'NORMAL'");
  addColumn(db, "movements", "bank", "bank TEXT");
}

function transferGroupColumn(db) {
  addColumn(db, "movements", "transfer_group_id", "transfer_group_id TEXT");
}

function movementIndexes(db) {
  db.exec("CREATE INDEX IF NOT EXISTS idx_movements_date_id ON movements(date, id)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_movements_contributor ON movements(contributor_id)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_movements_kind ON movements(movement_kind)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_movements_bank ON movements(bank)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_movements_category ON movements(category)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_movements_transfer_group ON movements(transfer_group_id)");
}

function sessionsTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    )
  `);
  db.exec("CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)");
}

function linkLegacyTransfers(db) {
  const rows = db.prepare(`
    SELECT * FROM movements
    WHERE movement_kind = 'TRANSFER'
      AND (transfer_group_id IS NULL OR transfer_group_id = '')
    ORDER BY id
  `).all();
  const used = new Set();
  const pairs = [];

  const sameTransfer = (left, right) => left.date === right.date
    && left.amount_local === right.amount_local
    && left.amount_usd === right.amount_usd
    && left.fx_to_usd === right.fx_to_usd
    && String(left.currency).toUpperCase() === String(right.currency).toUpperCase()
    && String(left.bank || "").toUpperCase() !== String(right.bank || "").toUpperCase()
    && transferBase(left.description) === transferBase(right.description);

  for (const out of rows.filter((row) => row.direction === "OUT")) {
    const candidates = rows.filter((row) => (
      row.direction === "IN" && !used.has(row.id) && sameTransfer(out, row)
    ));
    if (candidates.length !== 1) continue;
    used.add(out.id);
    used.add(candidates[0].id);
    pairs.push([out, candidates[0]]);
  }

  const update = db.prepare("UPDATE movements SET transfer_group_id = ? WHERE id = ?");
  for (const [out, incoming] of pairs) {
    const groupId = `legacy-${out.id}-${incoming.id}`;
    update.run(groupId, out.id);
    update.run(groupId, incoming.id);
  }

  const ambiguous = rows
    .filter((row) => !used.has(row.id))
    .map((row) => ({ id: row.id, direction: row.direction }));

  return { linked: pairs.length, ambiguous };
}

function linkLegacyMigration(db) {
  return linkLegacyTransfers(db);
}

function pendingMigrationIds(db) {
  const done = appliedIds(db);
  return MIGRATIONS.filter((migration) => !done.has(migration.id)).map((migration) => migration.id);
}

function migrate(db) {
  ensureMigrationTable(db);
  const applied = [];
  const report = { linkedTransfers: 0, ambiguousTransfers: [] };
  const insert = db.prepare("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)");

  for (const migration of MIGRATIONS) {
    if (appliedIds(db).has(migration.id)) continue;
    const run = db.transaction(() => {
      const result = migration.up(db) || null;
      insert.run(migration.id, new Date().toISOString());
      return result;
    });
    try {
      const result = run();
      applied.push(migration.id);
      if (result && typeof result.linked === "number") {
        report.linkedTransfers = result.linked;
        report.ambiguousTransfers = result.ambiguous;
      }
    } catch (err) {
      const wrapped = new Error(`Falló la migración ${migration.id}. ${err.message}`);
      wrapped.cause = err;
      wrapped.migrationId = migration.id;
      throw wrapped;
    }
  }

  return { applied, report };
}

function ensureContributors(db) {
  const insert = db.prepare("INSERT OR IGNORE INTO contributors (name) VALUES (?)");
  const run = db.transaction((names) => {
    for (const name of names) insert.run(name);
  });
  run(CONTRIBUTOR_NAMES);
}

module.exports = {
  MIGRATIONS,
  migrate,
  pendingMigrationIds,
  ensureContributors,
  linkLegacyTransfers,
  columnNames,
};
