"use strict";

const { AppError } = require("../errors");
const { safeEqual } = require("../auth/passwords");

function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function sendHtml(res, status, html) {
  res.status(status).type("html").send(html);
}

function safeNext(value) {
  if (typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.startsWith("/ingresar")) {
    return "/";
  }
  return value;
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  // Algunos navegadores embebidos envían Origin: null en un envío same-site.
  // El token CSRF y SameSite=Lax cubren ese caso. Un origen concreto distinto se rechaza.
  if (!origin || origin === "null") return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch (err) {
    return false;
  }
}

function assertCsrf(req) {
  const sent = String((req.body && req.body.csrf) || req.headers["x-csrf-token"] || "");
  const expected = req.session && req.session.data ? req.session.data.csrf : "";
  if (!expected || !safeEqual(sent, expected) || !sameOrigin(req)) {
    throw new AppError(403, "No se pudo validar el formulario. Actualizá la página e intentá de nuevo.");
  }
}

function parseId(value) {
  if (!/^\d+$/.test(String(value || ""))) return null;
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return id;
}

module.exports = { asyncRoute, sendHtml, safeNext, assertCsrf, parseId };
