"use strict";

const fs = require("fs");
const path = require("path");

let DatabaseSync;
let sqliteBackup;
try {
  ({ DatabaseSync, backup: sqliteBackup } = require("node:sqlite"));
} catch (err) {
  throw new Error("Se necesita Node.js 24 o superior, con el módulo node:sqlite.");
}

function plain(row) {
  if (row == null) return undefined;
  return { ...row };
}

function call(stmt, method, params) {
  if (params.length === 1 && params[0] !== null && typeof params[0] === "object" && !Array.isArray(params[0]) && !Buffer.isBuffer(params[0])) {
    return stmt[method](params[0]);
  }
  return stmt[method](...params);
}

class Statement {
  constructor(stmt) {
    this.stmt = stmt;
  }

  get(...params) {
    return plain(call(this.stmt, "get", params));
  }

  all(...params) {
    const rows = call(this.stmt, "all", params);
    return rows.map((row) => plain(row));
  }

  run(...params) {
    const info = call(this.stmt, "run", params);
    let id = info.lastInsertRowid;
    if (typeof id === "bigint") id = Number(id);
    return { changes: info.changes, lastInsertRowid: id };
  }
}

class AppDatabase {
  constructor(filePath, options = {}) {
    this.path = filePath;
    this.readonly = Boolean(options.readonly);
    this.closed = false;
    this.raw = new DatabaseSync(filePath, {
      readOnly: this.readonly,
      timeout: options.timeout ?? 5000,
    });
    this.raw.exec("PRAGMA foreign_keys = ON");
    this.raw.exec("PRAGMA busy_timeout = 5000");
    this.journalMode = this.prepare("PRAGMA journal_mode").get().journal_mode;
    if (!this.readonly && filePath !== ":memory:") {
      this.raw.exec("PRAGMA journal_mode = WAL");
      this.journalMode = this.prepare("PRAGMA journal_mode").get().journal_mode;
    }
  }

  prepare(sql) {
    return new Statement(this.raw.prepare(sql));
  }

  exec(sql) {
    this.raw.exec(sql);
  }

  transaction(fn) {
    const db = this;
    return function run(...args) {
      if (db.closed) throw new Error("La base está cerrada.");
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = fn(...args);
        db.exec("COMMIT");
        return result;
      } catch (err) {
        try { db.exec("ROLLBACK"); } catch (rollbackError) { /* la transacción ya estaba cerrada */ }
        throw err;
      }
    };
  }

  async backupTo(dest) {
    if (typeof sqliteBackup !== "function") {
      throw new Error("Esta versión de Node no puede hacer un respaldo consistente de SQLite.");
    }
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    if (fs.existsSync(dest)) fs.rmSync(dest, { force: true });
    await sqliteBackup(this.raw, dest);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.raw.close();
  }
}

function integrityMessages(db) {
  return db.prepare("PRAGMA integrity_check").all().map((row) => row.integrity_check);
}

module.exports = { AppDatabase, integrityMessages };
