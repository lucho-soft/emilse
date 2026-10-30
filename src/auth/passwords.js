"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32, SCRYPT);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

function verifyPassword(password, stored) {
  if (typeof password !== "string" || typeof stored !== "string") return false;
  const [algo, saltHex, hashHex] = stored.split("$");
  if (algo !== "scrypt" || !saltHex || !hashHex) return false;
  let salt;
  let expected;
  try {
    salt = Buffer.from(saltHex, "hex");
    expected = Buffer.from(hashHex, "hex");
  } catch (err) {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;
  const actual = crypto.scryptSync(password, salt, expected.length, SCRYPT);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  if (a.length !== b.length) {
    crypto.timingSafeEqual(a, a);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function resolveCredentials({ username, password, dataDir }) {
  const name = (username || "familia").trim() || "familia";
  if (password) {
    if (typeof password !== "string" || password.length < 8) {
      throw new Error("AUTH_PASSWORD tiene que tener al menos 8 caracteres.");
    }
    return { username: name, hash: hashPassword(password), source: "env" };
  }

  const file = path.join(dataDir, "auth.json");
  if (fs.existsSync(file)) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (err) {
      throw new Error("data/auth.json no se puede leer. Definí AUTH_PASSWORD para recuperar el acceso.");
    }
    if (!parsed || typeof parsed.hash !== "string" || !parsed.hash.startsWith("scrypt$")) {
      throw new Error("data/auth.json no tiene una contraseña válida. Definí AUTH_PASSWORD para recuperar el acceso.");
    }
    return {
      username: typeof parsed.username === "string" && parsed.username.trim() ? parsed.username.trim() : name,
      hash: parsed.hash,
      source: "file",
    };
  }

  const generatedPassword = crypto.randomBytes(12).toString("base64url");
  const hash = hashPassword(generatedPassword);
  fs.mkdirSync(dataDir, { recursive: true });
  const payload = JSON.stringify({
    username: name,
    hash,
    createdAt: new Date().toISOString(),
  }, null, 2);
  fs.writeFileSync(file, payload, { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch (err) { /* el modo puede depender del sistema */ }
  const note = path.join(dataDir, "clave-inicial.txt");
  fs.writeFileSync(note, `Usuario: ${name}\nContraseña: ${generatedPassword}\n`, { mode: 0o600 });
  try { fs.chmodSync(note, 0o600); } catch (err) { /* igual que arriba */ }
  return { username: name, hash, source: "generated", generatedPassword };
}

function checkLogin(credentials, username, password, dummyHash) {
  const matchesUser = credentials.username === username;
  const ok = verifyPassword(password, matchesUser ? credentials.hash : dummyHash);
  return ok && matchesUser;
}

module.exports = {
  hashPassword,
  verifyPassword,
  safeEqual,
  resolveCredentials,
  checkLogin,
};
