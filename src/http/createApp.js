"use strict";

const path = require("path");
const express = require("express");
const { createRateLimiter } = require("../auth/rateLimit");
const { createSilentLogger } = require("../logger");
const {
  readCookie, readSession, createSession, saveSession, setSessionCookie,
} = require("../auth/sessions");
const { renderStatus } = require("../views/layout");
const { assertCsrf, sendHtml } = require("./helpers");
const { registerAuth } = require("./routes/auth");
const { registerPages } = require("./routes/pages");
const { registerMovements } = require("./routes/movements");
const { registerAdmin } = require("./routes/admin");

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'; object-src 'none'",
};

function isStatic(req) {
  return req.path.startsWith("/css/") || req.path.startsWith("/js/") || req.path === "/favicon.svg" || req.path === "/favicon.ico";
}

function createApp(ctx) {
  if (!ctx.logger) ctx.logger = createSilentLogger();
  if (!ctx.limiter) {
    ctx.limiter = createRateLimiter({
      max: ctx.config.loginMaxAttempts,
      lockMs: ctx.config.loginLockMs,
    });
  }
  if (ctx.maintenance === undefined) ctx.maintenance = false;

  const app = express();
  app.disable("x-powered-by");
  if (ctx.config.trustProxy) app.set("trust proxy", 1);
  app.locals.ctx = ctx;

  app.use((req, res, next) => {
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) res.set(key, value);
    if (!isStatic(req)) res.set("Cache-Control", "no-store");
    next();
  });

  const publicDir = path.join(ctx.config.root, "public");
  app.get(["/favicon.svg", "/favicon.ico"], (req, res) => {
    res.type("image/svg+xml");
    res.sendFile(path.join(publicDir, "favicon.svg"));
  });
  app.use("/css", express.static(path.join(publicDir, "css"), { maxAge: "1h" }));
  app.use("/js", express.static(path.join(publicDir, "js"), { maxAge: "1h" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));

  app.use((req, res, next) => {
    if (!ctx.maintenance || isStatic(req)) return next();
    return sendHtml(res, 503, renderStatus({
      title: "Un momento",
      message: "Estamos restaurando la base. Esperá unos segundos y volvé a entrar.",
      action: `<p><a class="button" href="/">Reintentar</a></p>`,
    }));
  });

  app.use((req, res, next) => {
    if (isStatic(req)) return next();
    try {
      let session = readSession(ctx.db, readCookie(req, "sid"));
      if (!session) session = createSession(ctx.db, ctx.config);
      req.session = session;
      if (req.method === "GET" && session.data.flash) {
        req.flash = session.data.flash;
        session.data.flash = null;
        saveSession(ctx.db, session, ctx.config);
      }
      setSessionCookie(res, session, ctx.config);
      res.on("finish", () => {
        if (!req.session || req.session.skipSave || ctx.db.closed) return;
        try { saveSession(ctx.db, req.session, ctx.config); } catch (err) {
          ctx.logger.error("No se pudo guardar la sesión");
        }
      });
      next();
    } catch (err) {
      next(err);
    }
  });

  app.use((req, res, next) => {
    if (isStatic(req) || ["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const type = req.headers["content-type"] || "";
    if (type.startsWith("multipart/form-data")) return next();
    try {
      assertCsrf(req);
      next();
    } catch (err) {
      if (err.status === 403) {
        ctx.logger.warn("Formulario rechazado", {
          path: req.path,
          origin: req.headers.origin || "",
          host: req.headers.host || "",
          sessionHeader: Boolean(req.headers.cookie),
        });
      }
      next(err);
    }
  });

  app.use((req, res, next) => {
    if (isStatic(req) || req.path === "/ingresar") return next();
    if (req.session && req.session.data.user) return next();
    const nextUrl = encodeURIComponent(req.originalUrl.startsWith("/") && !req.originalUrl.startsWith("//") ? req.originalUrl : "/");
    res.redirect(303, `/ingresar?siguiente=${nextUrl}`);
  });

  registerAuth(app, ctx);
  registerPages(app, ctx);
  registerMovements(app, ctx);
  registerAdmin(app, ctx);

  app.use((req, res) => {
    sendHtml(res, 404, renderStatus({
      title: "No encontramos esa página",
      message: "El enlace no corresponde a una sección de la aplicación.",
      action: `<p><a class="button" href="/">Ir al resumen</a></p>`,
    }));
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status || 500;
    if (status >= 500) ctx.logger.error("Error interno", { error: err.message });
    const message = err.publicMessage || (status >= 500
      ? "Ocurrió un error. Si estabas guardando algo, revisá en Movimientos si llegó a registrarse."
      : err.message);
    sendHtml(res, status, renderStatus({
      title: status === 404 ? "No encontrado" : "No se pudo completar",
      message,
      action: `<p><a class="button" href="/">Volver al resumen</a></p>`,
    }));
  });

  return app;
}

module.exports = { createApp };
