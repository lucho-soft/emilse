"use strict";

const fs = require("fs");
const path = require("path");
const { loadConfig } = require("./config");
const { createLogger } = require("./logger");
const { openDatabase } = require("./db/connection");
const { resolveCredentials } = require("./auth/passwords");
const { createApp } = require("./http/createApp");
const { recoverInterruptedRestore } = require("./services/backup");

async function start() {
  const config = loadConfig();
  const logger = createLogger();
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(path.join(config.dataDir, "backups"), { recursive: true });
  fs.mkdirSync(path.join(config.dataDir, "uploads"), { recursive: true });
  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

  if (recoverInterruptedRestore(config.dbPath)) {
    logger.warn("Se recuperó una base que había quedado a mitad de una restauración");
  }

  const credentials = resolveCredentials({
    username: config.username,
    password: config.password,
    dataDir: config.dataDir,
  });
  if (credentials.generatedPassword) {
    console.log("");
    console.log("Contraseña inicial de la familia");
    console.log(`Usuario: ${credentials.username}`);
    console.log(`Contraseña: ${credentials.generatedPassword}`);
    console.log("También quedó en data/clave-inicial.txt. Borrá ese archivo cuando la guardes.");
    console.log("");
  }

  const db = await openDatabase(config.dbPath, {
    safetyBackupDir: path.join(config.dataDir, "backups"),
    logger,
  });
  if (db.journalMode !== "wal") {
    logger.warn("SQLite no quedó en modo WAL", { journal: db.journalMode });
  }
  if (db.migration.report.ambiguousTransfers.length) {
    logger.warn("Hay transferencias históricas sin vínculo seguro", {
      ids: db.migration.report.ambiguousTransfers.map((item) => item.id),
    });
  } else if (db.migration.applied.includes("005_link_legacy_transfers")) {
    logger.info("Transferencias históricas vinculadas", {
      cantidad: db.migration.report.linkedTransfers,
    });
  }

  const orphanKeys = db.prepare("PRAGMA foreign_key_check").all();
  if (orphanKeys.length) logger.warn("Hay referencias inválidas en la base", { cantidad: orphanKeys.length });

  const ctx = { db, config, credentials, logger, maintenance: false };
  const app = createApp(ctx);
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(config.port, config.host, () => resolve(listener));
    listener.on("error", reject);
  });

  logger.info("Aplicación lista", {
    port: config.port,
    journal: db.journalMode,
    migrations: db.migration.applied,
  });

  let closing = false;
  function shutdown(signal) {
    if (closing) return;
    closing = true;
    logger.info("Cierre solicitado", { signal });
    server.close(() => {
      try { ctx.db.close(); } catch (err) { logger.error("No se pudo cerrar la base"); }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  return server;
}

module.exports = { start };
