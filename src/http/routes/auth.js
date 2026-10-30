"use strict";

const { checkLogin, hashPassword } = require("../../auth/passwords");
const { createSession, deleteSession, setSessionCookie, clearSessionCookie } = require("../../auth/sessions");
const { renderLogin } = require("../../views/authView");
const { asyncRoute, sendHtml, safeNext, assertCsrf } = require("../helpers");

let dummyHash;
function getDummyHash() {
  if (!dummyHash) dummyHash = hashPassword("dummy-password-not-used");
  return dummyHash;
}

function registerAuth(app, ctx) {
  app.get("/ingresar", (req, res) => {
    if (req.session.data.user) return res.redirect(303, "/");
    sendHtml(res, 200, renderLogin({
      csrf: req.session.data.csrf,
      username: ctx.credentials.username,
      siguiente: safeNext(req.query.siguiente),
    }));
  });

  app.post("/ingresar", asyncRoute(async (req, res) => {
    assertCsrf(req);
    const gate = ctx.limiter.check(req.ip);
    if (!gate.ok) {
      return sendHtml(res, 429, renderLogin({
        error: "Demasiados intentos. Probá de nuevo más tarde.",
        csrf: req.session.data.csrf,
        username: ctx.credentials.username,
        locked: true,
        siguiente: safeNext(req.body.siguiente),
      }));
    }
    const username = typeof req.body.username === "string" ? req.body.username : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";
    if (!checkLogin(ctx.credentials, username, password, getDummyHash())) {
      ctx.limiter.fail(req.ip);
      const locked = !ctx.limiter.check(req.ip).ok;
      return sendHtml(res, locked ? 429 : 401, renderLogin({
        error: locked
          ? "Demasiados intentos. Probá de nuevo más tarde."
          : "Usuario o contraseña incorrectos.",
        csrf: req.session.data.csrf,
        username: ctx.credentials.username,
        locked,
        siguiente: safeNext(req.body.siguiente),
      }));
    }
    ctx.limiter.clear(req.ip);
    const nextSession = createSession(ctx.db, ctx.config, { user: { username: ctx.credentials.username } });
    deleteSession(ctx.db, req.session.id);
    req.session = nextSession;
    setSessionCookie(res, nextSession, ctx.config);
    res.redirect(303, safeNext(req.body.siguiente));
  }));

  app.post("/salir", (req, res) => {
    assertCsrf(req);
    deleteSession(ctx.db, req.session.id);
    req.session.skipSave = true;
    clearSessionCookie(res, ctx.config);
    res.redirect(303, "/ingresar");
  });
}

module.exports = { registerAuth };
