"use strict";

const path = require("path");

function requireInt(value, fallback, label, min, max) {
  const raw = value === undefined || value === "" ? fallback : value;
  const number = Number(raw);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${label} no es válido.`);
  }
  return number;
}

function flag(value) {
  return value === "true" || value === "1";
}

function loadConfig(env = process.env) {
  const root = path.join(__dirname, "..");
  const dbPath = path.resolve(env.DATABASE_PATH || path.join(root, "familia-emilse.db"));
  const dataDir = path.resolve(env.DATA_DIR || path.join(root, "data"));
  return {
    root,
    port: requireInt(env.PORT, 3000, "PORT", 1, 65535),
    host: env.HOST || "0.0.0.0",
    dbPath,
    dataDir,
    username: (env.AUTH_USERNAME || "familia").trim() || "familia",
    password: env.AUTH_PASSWORD || "",
    cookieSecure: flag(env.COOKIE_SECURE),
    trustProxy: flag(env.TRUST_PROXY),
    sessionTtlHours: requireInt(env.SESSION_TTL_HOURS, 12, "SESSION_TTL_HOURS", 1, 24 * 14),
    absoluteSessionDays: 7,
    timeZone: env.APP_TIMEZONE || "America/Argentina/Buenos_Aires",
    maxUploadBytes: requireInt(env.MAX_UPLOAD_MB, 32, "MAX_UPLOAD_MB", 1, 512) * 1024 * 1024,
    fxBaseUrl: (env.FX_BASE_URL || "https://api.argentinadatos.com/v1/cotizaciones/dolares/oficial").replace(/\/$/, ""),
    loginMaxAttempts: requireInt(env.LOGIN_MAX_ATTEMPTS, 5, "LOGIN_MAX_ATTEMPTS", 3, 20),
    loginLockMs: requireInt(env.LOGIN_LOCK_MINUTES, 15, "LOGIN_LOCK_MINUTES", 1, 24 * 60) * 60 * 1000,
  };
}

module.exports = { loadConfig };
