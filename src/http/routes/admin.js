"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const { AppError } = require("../../errors");
const { saveSession, clearSessionCookie } = require("../../auth/sessions");
const { loadSummary } = require("../../services/ledger");
const { listUnlinkedTransfers } = require("../../repositories/movements");
const { currencyReport } = require("../../accounting/banks");
const { createConsistentBackup, restoreDatabase } = require("../../services/backup");
const { renderAdmin } = require("../../views/adminView");
const { renderStatus } = require("../../views/layout");
const { asyncRoute, sendHtml, assertCsrf } = require("../helpers");

function registerAdmin(app, ctx) {
  const uploadDir = path.join(ctx.config.dataDir, "uploads");
  fs.mkdirSync(uploadDir, { recursive: true });
  const upload = multer({
    dest: uploadDir,
    limits: { fileSize: ctx.config.maxUploadBytes, files: 1, fields: 8 },
  });

  app.get("/administracion", (req, res) => {
    const summary = loadSummary(ctx.db);
    sendHtml(res, 200, renderAdmin({
      username: ctx.credentials.username,
      sessionHours: ctx.config.sessionTtlHours,
      dbName: path.basename(ctx.config.dbPath),
      unlinked: listUnlinkedTransfers(ctx.db),
      currencies: currencyReport(summary.movements),
      flash: req.flash,
      csrf: req.session.data.csrf,
    }));
  });

  app.get("/administracion/respaldo", asyncRoute(async (req, res, next) => {
    const dest = path.join(os.tmpdir(), `respaldo-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.sqlite`);
    await createConsistentBackup(ctx.db, dest);
    const stamp = new Date().toISOString().slice(0, 10);
    res.download(dest, `cuentas-familia-${stamp}.sqlite`, (err) => {
      fs.rmSync(dest, { force: true });
      if (err && !res.headersSent) next(err);
    });
  }));

  app.post("/administracion/restaurar", (req, res, next) => {
    upload.single("dbfile")(req, res, (err) => {
      if (!err) return next();
      err.status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      err.publicMessage = err.code === "LIMIT_FILE_SIZE"
        ? "El archivo supera el tamaño permitido."
        : "No se pudo recibir el archivo.";
      return next(err);
    });
  }, asyncRoute(async (req, res) => {
    ctx.maintenance = true;
    try {
      assertCsrf(req);
      if (req.body.confirmo !== "si") {
        throw new AppError(400, "Tenés que confirmar que querés reemplazar la base.");
      }
      if (!req.file) throw new AppError(400, "Elegí un archivo de base SQLite.");
      const result = await restoreDatabase({
        current: ctx.db,
        dbPath: ctx.config.dbPath,
        uploadedPath: req.file.path,
        safetyDir: path.join(ctx.config.dataDir, "backups"),
      });
      ctx.db = result.db;
      req.session.skipSave = true;
      clearSessionCookie(res, ctx.config);
      sendHtml(res, 200, renderStatus({
        title: "Base restaurada",
        message: "La base se reemplazó y pasó el control de integridad.",
        detail: "Volvé a ingresar para continuar.",
      }));
    } catch (err) {
      if (err.db) {
        ctx.db = err.db;
        if (req.session && req.session.data) {
          req.session.data.flash = { type: "error", text: err.message };
          saveSession(ctx.db, req.session, ctx.config);
        }
        res.redirect(303, "/administracion");
        return;
      }
      throw err;
    } finally {
      ctx.maintenance = false;
      if (req.file && req.file.path) fs.rmSync(req.file.path, { force: true });
    }
  }));
}

module.exports = { registerAdmin };
