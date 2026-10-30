"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { openDatabase } = require("../src/db/connection");
const { createApp } = require("../src/http/createApp");
const { hashPassword } = require("../src/auth/passwords");
const { createSilentLogger } = require("../src/logger");
const { createRateLimiter } = require("../src/auth/rateLimit");

function csrfOf(html) {
  const match = String(html).match(/name="csrf" value="([^"]+)"/);
  if (!match) throw new Error("La página no tiene token CSRF.");
  return match[1];
}

function createClient(base) {
  let cookie = "";

  function absorb(response) {
    const list = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
    const jar = new Map();
    for (const part of cookie.split(/; */).filter(Boolean)) {
      const index = part.indexOf("=");
      if (index > 0) jar.set(part.slice(0, index), part.slice(index + 1));
    }
    for (const header of list) {
      const pair = header.split(";")[0];
      const index = pair.indexOf("=");
      if (index > 0) jar.set(pair.slice(0, index).trim(), pair.slice(index + 1));
    }
    cookie = [...jar.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
  }

  return {
    cookie: () => cookie,
    async request(pathname, options = {}) {
      const headers = { ...(options.headers || {}) };
      if (cookie) headers.cookie = cookie;
      const response = await fetch(base + pathname, { ...options, headers, redirect: "manual" });
      absorb(response);
      return {
        status: response.status,
        headers: response.headers,
        text: await response.text(),
        response,
      };
    },
    get(pathname) {
      return this.request(pathname);
    },
    post(pathname, fields, extraHeaders = {}) {
      return this.request(pathname, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", ...extraHeaders },
        body: new URLSearchParams(fields),
      });
    },
    async login() {
      const page = await this.get("/ingresar");
      return this.post("/ingresar", {
        csrf: csrfOf(page.text),
        username: "familia",
        password: "secreto-test",
        siguiente: "/",
      });
    },
  };
}

async function startApp(t, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "familia-"));
  fs.mkdirSync(path.join(dir, "uploads"), { recursive: true });
  fs.mkdirSync(path.join(dir, "backups"), { recursive: true });
  const dbPath = path.join(dir, "test.db");
  const db = await openDatabase(dbPath, { safetyBackupDir: null });
  const config = {
    root: path.join(__dirname, ".."),
    port: 0,
    host: "127.0.0.1",
    dbPath,
    dataDir: dir,
    username: "familia",
    password: "",
    cookieSecure: false,
    trustProxy: false,
    sessionTtlHours: 12,
    absoluteSessionDays: 7,
    timeZone: "America/Argentina/Buenos_Aires",
    maxUploadBytes: 1024 * 1024,
    fxBaseUrl: "https://example.invalid",
    loginMaxAttempts: 5,
    loginLockMs: 15 * 60 * 1000,
    ...(overrides.config || {}),
  };
  const ctx = {
    db,
    config,
    credentials: { username: "familia", hash: hashPassword("secreto-test") },
    logger: createSilentLogger(),
    fetch: overrides.fetch,
    limiter: createRateLimiter({ max: config.loginMaxAttempts, lockMs: config.loginLockMs }),
    maintenance: false,
  };
  const app = createApp(ctx);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (ctx.db && !ctx.db.closed) ctx.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    ctx,
    dir,
    dbPath,
    client: createClient(`http://127.0.0.1:${server.address().port}`),
  };
}

function personId(db, name) {
  return db.prepare("SELECT id FROM contributors WHERE name = ?").get(name).id;
}

module.exports = { startApp, createClient, csrfOf, personId };
