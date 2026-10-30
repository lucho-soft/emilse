"use strict";

const SECRET = /password|clave|cookie|authorization|secret|hash|csrf|token/i;

function write(level, msg, meta) {
  const safe = {};
  if (meta && typeof meta === "object") {
    for (const [key, value] of Object.entries(meta)) {
      if (SECRET.test(key)) continue;
      safe[key] = value;
    }
  }
  console.log(JSON.stringify({
    time: new Date().toISOString(),
    level,
    msg,
    ...safe,
  }));
}

function createLogger() {
  return {
    info(msg, meta) { write("info", msg, meta); },
    warn(msg, meta) { write("warn", msg, meta); },
    error(msg, meta) { write("error", msg, meta); },
  };
}

function createSilentLogger() {
  return { info() {}, warn() {}, error() {} };
}

module.exports = { createLogger, createSilentLogger };
