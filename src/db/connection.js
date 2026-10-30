"use strict";

const fs = require("fs");
const path = require("path");
const { AppDatabase, integrityMessages } = require("./sqlite");
const { migrate, pendingMigrationIds, ensureContributors } = require("./migrate");

async function openDatabase(filePath, options = {}) {
  const db = new AppDatabase(filePath, options);
  try {
    const pending = pendingMigrationIds(db);
    if (pending.length && options.safetyBackupDir && filePath !== ":memory:") {
      await fs.promises.mkdir(options.safetyBackupDir, { recursive: true });
      const dest = path.join(options.safetyBackupDir, `antes-${pending[0]}-${Date.now()}.sqlite`);
      await db.backupTo(dest);
      if (options.logger) {
        options.logger.info("Respaldo creado antes de migrar", {
          file: path.basename(dest),
          pending,
        });
      }
    }

    const migration = migrate(db);
    ensureContributors(db);
    const integrity = integrityMessages(db);
    if (integrity.length !== 1 || integrity[0] !== "ok") {
      throw new Error("La base no pasó el control de integridad.");
    }
    db.migration = migration;
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

function openReadonly(filePath) {
  return new AppDatabase(filePath, { readonly: true });
}

module.exports = { openDatabase, openReadonly };
