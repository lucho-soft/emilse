"use strict";

const fs = require("fs");
const path = require("path");
const { openReadonly, openDatabase } = require("../db/connection");
const { integrityMessages } = require("../db/sqlite");
const { columnNames } = require("../db/migrate");
const { RestoreError } = require("../errors");

const REQUIRED_MOVEMENT_COLUMNS = [
  "id", "date", "contributor_id", "direction", "category", "description",
  "amount_local", "currency", "fx_to_usd", "amount_usd",
];

function assertSqliteHeader(file) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const buffer = Buffer.alloc(16);
    const read = fs.readSync(fd, buffer, 0, 16, 0);
    if (read < 16 || buffer.toString("utf8", 0, 15) !== "SQLite format 3") {
      throw new RestoreError("El archivo no es una base SQLite.");
    }
  } catch (err) {
    if (err instanceof RestoreError) throw err;
    throw new RestoreError("No se pudo leer el archivo.");
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function assertCompatible(db) {
  const tables = new Set(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table'"
  ).all().map((row) => row.name));
  if (!tables.has("movements") || !tables.has("contributors")) {
    throw new RestoreError("La base no tiene las tablas de movimientos y personas.");
  }
  const movementColumns = new Set(columnNames(db, "movements"));
  for (const name of REQUIRED_MOVEMENT_COLUMNS) {
    if (!movementColumns.has(name)) {
      throw new RestoreError("La base no tiene la estructura de movimientos necesaria.");
    }
  }
  const contributorColumns = new Set(columnNames(db, "contributors"));
  if (!contributorColumns.has("id") || !contributorColumns.has("name")) {
    throw new RestoreError("La base no tiene la estructura de personas.");
  }
}

function moveAside(dbPath) {
  const previous = `${dbPath}.previous-${Date.now()}`;
  let moved = false;
  if (fs.existsSync(dbPath)) {
    fs.renameSync(dbPath, previous);
    moved = true;
  }
  for (const ext of ["-wal", "-shm"]) {
    if (fs.existsSync(dbPath + ext)) fs.renameSync(dbPath + ext, previous + ext);
  }
  return moved ? previous : null;
}

function discardAside(previous) {
  if (!previous) return;
  fs.rmSync(previous, { force: true });
  fs.rmSync(`${previous}-wal`, { force: true });
  fs.rmSync(`${previous}-shm`, { force: true });
}

function restoreAside(dbPath, previous) {
  fs.rmSync(dbPath, { force: true });
  fs.rmSync(`${dbPath}-wal`, { force: true });
  fs.rmSync(`${dbPath}-shm`, { force: true });
  if (!previous) return;
  if (fs.existsSync(previous)) fs.renameSync(previous, dbPath);
  for (const ext of ["-wal", "-shm"]) {
    if (fs.existsSync(previous + ext)) fs.renameSync(previous + ext, dbPath + ext);
  }
}

function pruneRestoreBackups(dir) {
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir)
    .filter((name) => name.startsWith("antes-de-restaurar-") && name.endsWith(".sqlite"))
    .map((name) => ({ name, time: fs.statSync(path.join(dir, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time);
  for (const file of files.slice(5)) fs.rmSync(path.join(dir, file.name), { force: true });
}

async function createConsistentBackup(db, dest) {
  await db.backupTo(dest);
  return dest;
}

async function restoreDatabase({ current, dbPath, uploadedPath, safetyDir, beforeReopen }) {
  assertSqliteHeader(uploadedPath);
  let incoming = null;
  try {
    incoming = openReadonly(uploadedPath);
    assertCompatible(incoming);
    const integrity = integrityMessages(incoming);
    if (integrity.length !== 1 || integrity[0] !== "ok") {
      throw new RestoreError("El archivo no pasó el control de integridad.");
    }
  } catch (err) {
    if (incoming) incoming.close();
    if (err instanceof RestoreError) throw err;
    throw new RestoreError("No se pudo abrir el archivo como base SQLite.");
  }
  incoming.close();

  await fs.promises.mkdir(safetyDir, { recursive: true });
  const safetyPath = path.join(safetyDir, `antes-de-restaurar-${Date.now()}.sqlite`);
  await createConsistentBackup(current, safetyPath);
  try { current.exec("PRAGMA wal_checkpoint(TRUNCATE)"); } catch (err) { /* el sidecar se conserva junto con la copia anterior */ }
  current.close();

  const previous = moveAside(dbPath);
  let next = null;
  try {
    fs.copyFileSync(uploadedPath, dbPath);
    if (beforeReopen) await beforeReopen();
    next = await openDatabase(dbPath, { safetyBackupDir: null });
    next.prepare("SELECT COUNT(*) AS n FROM movements").get();
    next.prepare("SELECT COUNT(*) AS n FROM contributors").get();
    discardAside(previous);
    pruneRestoreBackups(safetyDir);
    return { db: next, safetyPath };
  } catch (err) {
    if (next && !next.closed) next.close();
    let recovered = null;
    try {
      restoreAside(dbPath, previous);
      recovered = await openDatabase(dbPath, { safetyBackupDir: null });
    } catch (recoveryErr) {
      recovered = null;
    }
    const wrapped = err instanceof RestoreError
      ? err
      : new RestoreError(recovered
        ? "No se pudo restaurar. La base anterior sigue activa."
        : "No se pudo restaurar ni recuperar la base anterior.");
    wrapped.recovered = Boolean(recovered);
    wrapped.db = recovered;
    if (!recovered) wrapped.message = "No se pudo restaurar ni recuperar la base anterior.";
    throw wrapped;
  }
}

function recoverInterruptedRestore(dbPath) {
  if (fs.existsSync(dbPath)) return false;
  const directory = path.dirname(dbPath);
  const base = path.basename(dbPath);
  if (!fs.existsSync(directory)) return false;
  const previous = fs.readdirSync(directory)
    .filter((name) => name.startsWith(`${base}.previous-`) && !name.endsWith("-wal") && !name.endsWith("-shm"))
    .sort()
    .at(-1);
  if (!previous) return false;
  fs.renameSync(path.join(directory, previous), dbPath);
  for (const ext of ["-wal", "-shm"]) {
    const side = path.join(directory, previous + ext);
    if (fs.existsSync(side)) fs.renameSync(side, dbPath + ext);
  }
  return true;
}

module.exports = { createConsistentBackup, restoreDatabase, recoverInterruptedRestore };
