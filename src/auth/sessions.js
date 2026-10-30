"use strict";

const crypto = require("crypto");

function ttlMs(config) {
  return config.sessionTtlHours * 60 * 60 * 1000;
}

function absoluteMs(config) {
  return config.absoluteSessionDays * 24 * 60 * 60 * 1000;
}

function isSessionId(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(/; */)) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(index + 1));
    } catch (err) {
      return "";
    }
  }
  return "";
}

function setSessionCookie(res, session, config) {
  const remaining = Math.max(1, session.expiresAt - Date.now());
  res.cookie("sid", session.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: Boolean(config.cookieSecure),
    path: "/",
    maxAge: remaining,
  });
}

function clearSessionCookie(res, config) {
  res.clearCookie("sid", {
    httpOnly: true,
    sameSite: "lax",
    secure: Boolean(config.cookieSecure),
    path: "/",
  });
}

function saveSession(db, session, config) {
  const expiresAt = Math.min(Date.now() + ttlMs(config), session.data.createdAt + absoluteMs(config));
  session.expiresAt = expiresAt;
  if (expiresAt <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(session.id);
    return;
  }
  db.prepare(`
    INSERT INTO sessions (id, data, expires_at) VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at
  `).run(session.id, JSON.stringify(session.data), expiresAt);
}

function deleteSession(db, id) {
  if (!isSessionId(id)) return;
  db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
}

function purgeExpiredSessions(db) {
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
}

function readSession(db, id) {
  if (!isSessionId(id)) return null;
  const row = db.prepare("SELECT data, expires_at FROM sessions WHERE id = ?").get(id);
  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    deleteSession(db, id);
    return null;
  }
  try {
    const data = JSON.parse(row.data);
    if (!data || typeof data !== "object" || typeof data.csrf !== "string") {
      deleteSession(db, id);
      return null;
    }
    return { id, data, expiresAt: row.expires_at };
  } catch (err) {
    deleteSession(db, id);
    return null;
  }
}

function createSession(db, config, extra = {}) {
  purgeExpiredSessions(db);
  const now = Date.now();
  const session = {
    id: crypto.randomBytes(32).toString("hex"),
    expiresAt: now + ttlMs(config),
    data: {
      csrf: crypto.randomBytes(32).toString("hex"),
      user: null,
      createdAt: now,
      flash: null,
      pending: null,
      ...extra,
    },
  };
  saveSession(db, session, config);
  return session;
}

module.exports = {
  readCookie,
  setSessionCookie,
  clearSessionCookie,
  saveSession,
  deleteSession,
  readSession,
  createSession,
  ttlMs,
};
