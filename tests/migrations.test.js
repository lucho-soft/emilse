"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { AppDatabase } = require("../src/db/sqlite");
const { openDatabase } = require("../src/db/connection");
const { migrate, linkLegacyTransfers, ensureContributors } = require("../src/db/migrate");
const { computeSummary, snapshotSummary } = require("../src/accounting/summary");
const { listContributors } = require("../src/repositories/contributors");
const { listAllMovements } = require("../src/repositories/movements");

test("abrir dos veces no duplica personas ni vuelve a migrar", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "familia-mig-"));
  const file = path.join(dir, "test.db");
  const first = await openDatabase(file, { safetyBackupDir: null });
  assert.equal(first.prepare("SELECT COUNT(*) AS n FROM contributors").get().n, 4);
  assert.ok(first.migration.applied.includes("005_link_legacy_transfers"));
  first.close();
  const second = await openDatabase(file, { safetyBackupDir: null });
  assert.equal(second.prepare("SELECT COUNT(*) AS n FROM contributors").get().n, 4);
  assert.deepEqual(second.migration.applied, []);
  const names = second.prepare("SELECT name FROM contributors ORDER BY id").all().map((row) => row.name);
  assert.deepEqual(names, ["Gerardo", "Néstor", "Leandro", "Emilse"]);
  const indexes = second.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((row) => row.name);
  assert.ok(indexes.includes("idx_movements_date_id"));
  assert.ok(indexes.includes("idx_movements_transfer_group"));
  second.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("solo vincula transferencias históricas cuando el par es único", () => {
  const db = new AppDatabase(":memory:");
  migrate(db);
  ensureContributors(db);
  const insert = db.prepare(`
    INSERT INTO movements (
      date, contributor_id, direction, category, description,
      amount_local, currency, fx_to_usd, amount_usd, movement_kind, bank
    ) VALUES ('2026-01-01', 1, ?, 'EMILSE', ?, 100, 'ARS', 1, 0, 'TRANSFER', ?)
  `);
  insert.run("OUT", "mismo (origen)", "GALICIA");
  insert.run("IN", "mismo (destino)", "FRANCES");
  insert.run("OUT", "mismo (origen)", "GALICIA");
  insert.run("IN", "mismo (destino)", "FRANCES");
  const ambiguous = linkLegacyTransfers(db);
  assert.equal(ambiguous.linked, 0);
  assert.equal(ambiguous.ambiguous.length, 4);

  insert.run("OUT", "unico (origen)", "EFECTIVO");
  insert.run("IN", "unico (destino)", "GALICIA");
  const linked = linkLegacyTransfers(db);
  assert.equal(linked.linked, 1);
  const again = linkLegacyTransfers(db);
  assert.equal(again.linked, 0);
  const group = db.prepare("SELECT COUNT(*) AS n FROM movements WHERE transfer_group_id LIKE 'legacy-%'").get().n;
  assert.equal(group, 2);
  db.close();
});

test("la base familiar conserva importes y saldos después de migrar", () => {
  const root = path.join(__dirname, "..");
  const source = path.join(root, "familia-emilse.db");
  if (!fs.existsSync(source)) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "familia-real-"));
  const dest = path.join(dir, "familia-emilse.db");
  fs.copyFileSync(source, dest);
  for (const ext of ["-wal", "-shm"]) {
    if (fs.existsSync(source + ext)) fs.copyFileSync(source + ext, dest + ext);
  }
  const db = new AppDatabase(dest);
  const fingerprintSql = `
    SELECT id, date, contributor_id, direction, category, description,
           amount_local, currency, fx_to_usd, amount_usd, movement_kind, bank, created_at
    FROM movements ORDER BY id
  `;
  const beforeRows = db.prepare(fingerprintSql).all();
  const beforePeople = db.prepare("SELECT id, name FROM contributors ORDER BY id").all();
  const beforeSummary = snapshotSummary(computeSummary(listContributors(db), listAllMovements(db)));
  migrate(db);
  const afterRows = db.prepare(fingerprintSql).all();
  const afterPeople = db.prepare("SELECT id, name FROM contributors ORDER BY id").all();
  const afterSummary = snapshotSummary(computeSummary(listContributors(db), listAllMovements(db)));
  assert.deepEqual(afterRows, beforeRows);
  assert.deepEqual(afterPeople, beforePeople);
  assert.deepEqual(afterSummary, beforeSummary);
  assert.ok(beforeRows.length >= 201);
  const groups = db.prepare(`
    SELECT transfer_group_id AS id, COUNT(*) AS n,
           SUM(direction = 'OUT') AS outs,
           SUM(direction = 'IN') AS ins
    FROM movements
    WHERE movement_kind = 'TRANSFER' AND transfer_group_id IS NOT NULL
    GROUP BY transfer_group_id
  `).all();
  assert.ok(groups.length >= 25);
  for (const group of groups) {
    assert.equal(group.n, 2);
    assert.equal(group.outs, 1);
    assert.equal(group.ins, 1);
  }
  const unlinked = db.prepare(`
    SELECT COUNT(*) AS n FROM movements
    WHERE movement_kind = 'TRANSFER' AND (transfer_group_id IS NULL OR transfer_group_id = '')
  `).get().n;
  assert.equal(unlinked, 0);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
