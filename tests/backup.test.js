"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { openDatabase } = require("../src/db/connection");
const { AppDatabase } = require("../src/db/sqlite");
const { createMovement } = require("../src/services/movements");
const { restoreDatabase } = require("../src/services/backup");

function aporte(description) {
  return {
    tipo: "aporte",
    date: "2026-04-01",
    amountLocal: 100,
    currency: "ARS",
    fx: 10,
    amountUsd: 10,
    userDescription: description,
    contributorId: null,
    category: "EMILSE",
    direction: "IN",
    movementKind: "NORMAL",
    bank: "GALICIA",
    bankFrom: null,
    bankTo: null,
    sentido: null,
  };
}

async function databaseWith(description) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "familia-bak-"));
  const dbPath = path.join(dir, "test.db");
  const db = await openDatabase(dbPath, { safetyBackupDir: null });
  const gerardo = db.prepare("SELECT id FROM contributors WHERE name = 'Gerardo'").get().id;
  createMovement(db, { ...aporte(description), contributorId: gerardo });
  return { dir, dbPath, db };
}

test("el respaldo incluye lo ya confirmado en WAL y no lo que se escribe después", async () => {
  const fixture = await databaseWith("primero");
  assert.equal(fixture.db.journalMode, "wal");
  const dest = path.join(fixture.dir, "copia.sqlite");
  await fixture.db.backupTo(dest);
  const gerardo = fixture.db.prepare("SELECT id FROM contributors WHERE name = 'Gerardo'").get().id;
  createMovement(fixture.db, { ...aporte("despues"), contributorId: gerardo });
  const copy = new AppDatabase(dest, { readonly: true });
  const descriptions = copy.prepare("SELECT description FROM movements").all().map((row) => row.description);
  assert.deepEqual(descriptions, ["primero"]);
  const integrity = copy.prepare("PRAGMA integrity_check").get().integrity_check;
  assert.equal(integrity, "ok");
  copy.close();
  fixture.db.close();
  fs.rmSync(fixture.dir, { recursive: true, force: true });
});

test("rechaza un archivo inválido sin tocar la base abierta", async () => {
  const fixture = await databaseWith("original");
  const bad = path.join(fixture.dir, "malo.txt");
  fs.writeFileSync(bad, "esto no es sqlite");
  await assert.rejects(() => restoreDatabase({
    current: fixture.db,
    dbPath: fixture.dbPath,
    uploadedPath: bad,
    safetyDir: path.join(fixture.dir, "backups"),
  }));
  assert.equal(fixture.db.closed, false);
  assert.equal(fixture.db.prepare("SELECT description FROM movements").get().description, "original");
  fixture.db.close();
  fs.rmSync(fixture.dir, { recursive: true, force: true });
});

test("restaura una base válida y puede volver atrás si la reapertura falla", async () => {
  const original = await databaseWith("original");
  const incoming = await databaseWith("nuevo");
  const upload = path.join(incoming.dir, "upload.sqlite");
  await incoming.db.backupTo(upload);
  const safetyDir = path.join(original.dir, "backups");
  const restored = await restoreDatabase({
    current: original.db,
    dbPath: original.dbPath,
    uploadedPath: upload,
    safetyDir,
  });
  assert.equal(restored.db.prepare("SELECT description FROM movements").get().description, "nuevo");
  const safety = new AppDatabase(restored.safetyPath, { readonly: true });
  assert.equal(safety.prepare("SELECT description FROM movements").get().description, "original");
  safety.close();
  restored.db.close();
  incoming.db.close();

  const again = await databaseWith("queda");
  const other = await databaseWith("no-queda");
  const otherUpload = path.join(other.dir, "upload.sqlite");
  await other.db.backupTo(otherUpload);
  await assert.rejects(async () => restoreDatabase({
    current: again.db,
    dbPath: again.dbPath,
    uploadedPath: otherUpload,
    safetyDir: path.join(again.dir, "backups"),
    beforeReopen() { throw new Error("fallo simulado"); },
  }), (err) => {
    assert.equal(err.recovered, true);
    assert.equal(err.db.prepare("SELECT description FROM movements").get().description, "queda");
    err.db.close();
    return true;
  });
  other.db.close();
  fs.rmSync(original.dir, { recursive: true, force: true });
  fs.rmSync(incoming.dir, { recursive: true, force: true });
  fs.rmSync(again.dir, { recursive: true, force: true });
  fs.rmSync(other.dir, { recursive: true, force: true });
});
