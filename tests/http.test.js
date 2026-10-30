"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const { startApp, csrfOf, personId } = require("./helpers");

test("pide ingreso y protege la sesión", async (t) => {
  const app = await startApp(t);
  const home = await app.client.get("/");
  assert.equal(home.status, 303);
  assert.match(home.headers.get("location"), /\/ingresar/);
  assert.doesNotMatch(home.text, /Gerardo/);

  const login = await app.client.get("/ingresar");
  const anonymous = app.client.cookie();
  const entered = await app.client.login();
  assert.equal(entered.status, 303);
  assert.notEqual(app.client.cookie(), anonymous);
  const cookie = entered.headers.getSetCookie().join("\n");
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.doesNotMatch(cookie, /Secure/i);

  const page = await app.client.get("/");
  assert.equal(page.status, 200);
  assert.match(page.text, /Saldo disponible/);
  assert.match(page.text, /Cuentas bancarias/);
  assert.match(page.text, /no incluye los saldos de los bancos/i);
});

test("la cookie puede marcarse Secure", async (t) => {
  const app = await startApp(t, { config: { cookieSecure: true } });
  const login = await app.client.get("/ingresar");
  const cookie = login.headers.getSetCookie().join("\n");
  assert.match(cookie, /Secure/i);
});

test("bloquea fuerza bruta, CSRF, origen ajeno y refleja texto escapado", async (t) => {
  const locked = await startApp(t, { config: { loginMaxAttempts: 2, loginLockMs: 40 } });
  const first = await locked.client.get("/ingresar");
  const csrf = csrfOf(first.text);
  const bad = await locked.client.post("/ingresar", { csrf, username: "<script>", password: "no-es-la-clave", siguiente: "/" });
  assert.equal(bad.status, 401);
  assert.doesNotMatch(bad.text, /<script>/);
  assert.doesNotMatch(bad.text, /no-es-la-clave/);
  await locked.client.post("/ingresar", { csrf: csrfOf(bad.text), username: "familia", password: "otra", siguiente: "/" });
  const blocked = await locked.client.post("/ingresar", {
    csrf: csrfOf((await locked.client.get("/ingresar")).text),
    username: "familia",
    password: "secreto-test",
    siguiente: "/",
  });
  assert.equal(blocked.status, 429);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const allowed = await locked.client.login();
  assert.equal(allowed.status, 303);

  const app = await startApp(t);
  await app.client.login();
  const form = await app.client.get("/movimientos/nuevo?tipo=aporte");
  const missing = await app.client.post("/movimientos/revisar", {
    tipo: "aporte",
    date: "2026-10-28",
    contributor_id: String(personId(app.ctx.db, "Gerardo")),
    bank: "GALICIA",
    amount_local: "10",
    currency: "ARS",
    fx_to_usd: "10",
  });
  assert.equal(missing.status, 403);
  assert.equal(app.ctx.db.prepare("SELECT COUNT(*) AS n FROM movements").get().n, 0);

  const nullOrigin = await app.client.post("/movimientos/revisar", {
    csrf: csrfOf(form.text),
    tipo: "aporte",
    date: "2026-10-28",
    contributor_id: String(personId(app.ctx.db, "Gerardo")),
    bank: "GALICIA",
    amount_local: "10",
    currency: "ARS",
    fx_to_usd: "10",
    description: "origen opaco",
  }, { origin: "null" });
  assert.equal(nullOrigin.status, 303);

  const forged = await app.client.post("/movimientos/revisar", {
    csrf: csrfOf(form.text),
    tipo: "aporte",
    date: "2026-10-28",
    contributor_id: String(personId(app.ctx.db, "Gerardo")),
    bank: "GALICIA",
    amount_local: "10",
    currency: "ARS",
    fx_to_usd: "10",
  }, { origin: "https://evil.example" });
  assert.equal(forged.status, 403);

  const review = await app.client.post("/movimientos/revisar", {
    csrf: csrfOf(form.text),
    tipo: "aporte",
    date: "2026-10-28",
    contributor_id: String(personId(app.ctx.db, "Gerardo")),
    bank: "GALICIA",
    amount_local: "1000",
    currency: "ARS",
    fx_to_usd: "1000",
    description: `<script>alert(1)</script>`,
  });
  assert.equal(review.status, 303);
  const confirm = await app.client.get("/movimientos/confirmar");
  assert.match(confirm.text, /&lt;script&gt;/);
  assert.doesNotMatch(confirm.text, /<script>alert\(1\)<\/script>/);
  const saved = await app.client.post("/movimientos/confirmar", {
    csrf: csrfOf(confirm.text),
    token: confirm.text.match(/name="token" value="([^"]+)"/)[1],
  });
  assert.equal(saved.status, 303);
  const repeated = await app.client.post("/movimientos/confirmar", {
    csrf: csrfOf((await app.client.get("/")).text),
    token: confirm.text.match(/name="token" value="([^"]+)"/)[1],
  });
  assert.equal(repeated.status, 409);
  assert.equal(app.ctx.db.prepare("SELECT COUNT(*) AS n FROM movements").get().n, 1);
  const list = await app.client.get("/movimientos");
  assert.match(list.text, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test("filtra, pagina y exige autorización para el respaldo", async (t) => {
  const app = await startApp(t);
  const hidden = await app.client.get("/administracion/respaldo");
  assert.equal(hidden.status, 303);
  await app.client.login();
  const gerardo = personId(app.ctx.db, "Gerardo");
  for (let index = 1; index <= 3; index += 1) {
    const form = await app.client.get("/movimientos/nuevo?tipo=aporte");
    const review = await app.client.post("/movimientos/revisar", {
      csrf: csrfOf(form.text),
      tipo: "aporte",
      date: `2026-05-0${index}`,
      contributor_id: String(gerardo),
      bank: "EFECTIVO",
      amount_local: "50",
      currency: "ARS",
      fx_to_usd: "10",
      description: `visible-${index}`,
    });
    const confirm = await app.client.get(review.headers.get("location"));
    await app.client.post("/movimientos/confirmar", {
      csrf: csrfOf(confirm.text),
      token: confirm.text.match(/name="token" value="([^"]+)"/)[1],
    });
  }
  const filtered = await app.client.get("/movimientos?q=visible-2&tipo=aporte");
  assert.match(filtered.text, /visible-2/);
  assert.doesNotMatch(filtered.text, /visible-1/);
  const backup = await app.client.get("/administracion/respaldo");
  assert.equal(backup.status, 200);
  assert.match(backup.text, /^SQLite format 3/);
});

test("la cotización ausente no impide informar que se puede cargar a mano", async (t) => {
  const app = await startApp(t, {
    fetch: async () => { throw new Error("sin red"); },
  });
  await app.client.login();
  const quote = await app.client.get("/cotizacion?fecha=2026-10-28");
  assert.equal(quote.status, 200);
  const body = JSON.parse(quote.text);
  assert.equal(body.ok, false);
  assert.match(body.message, /a mano/);
});

test("un respaldo inválido no reemplaza la base", async (t) => {
  const app = await startApp(t, { config: { maxUploadBytes: 1024 * 1024 } });
  await app.client.login();
  const gerardo = personId(app.ctx.db, "Leandro");
  const form = await app.client.get("/movimientos/nuevo?tipo=aporte");
  const review = await app.client.post("/movimientos/revisar", {
    csrf: csrfOf(form.text),
    tipo: "aporte",
    date: "2026-06-01",
    contributor_id: String(gerardo),
    bank: "FRANCES",
    amount_local: "20",
    currency: "ARS",
    fx_to_usd: "10",
    description: "conservar",
  });
  const confirm = await app.client.get("/movimientos/confirmar");
  await app.client.post("/movimientos/confirmar", {
    csrf: csrfOf(confirm.text),
    token: confirm.text.match(/name="token" value="([^"]+)"/)[1],
  });
  assert.equal(review.status, 303);

  const admin = await app.client.get("/administracion");
  const file = new FormData();
  file.set("csrf", csrfOf(admin.text));
  file.set("confirmo", "si");
  file.set("dbfile", new Blob(["no es una base"]), "malo.sqlite");
  const response = await fetch(`${app.base}/administracion/restaurar`, {
    method: "POST",
    headers: { cookie: app.client.cookie() },
    body: file,
    redirect: "manual",
  });
  assert.equal(response.status, 400);
  assert.equal(app.ctx.db.prepare("SELECT description FROM movements").get().description, "conservar");
});

test("muestra saldos ARS primarios y USD secundarios, positivos, cero y negativos", async (t) => {
  const { formatAmount } = require("../src/views/format");
  const app = await startApp(t);
  const emilse = personId(app.ctx.db, "Emilse");
  const gerardo = personId(app.ctx.db, "Gerardo");
  const insert = app.ctx.db.prepare(`INSERT INTO movements
    (date, contributor_id, direction, category, description, amount_local, currency, fx_to_usd, amount_usd, movement_kind, bank)
    VALUES (?, ?, ?, ?, 'prueba ARS', ?, 'ARS', 1000, ?, 'NORMAL', 'GALICIA')`);
  insert.run("2026-01-01", emilse, "IN", "EMILSE", 220000, 200);
  insert.run("2026-01-02", emilse, "OUT", "EMILSE", 180000, 300);
  insert.run("2026-01-03", gerardo, "OUT", "DEPTO", 1000, 1);
  const records = app.ctx.db.prepare("SELECT * FROM movements ORDER BY id").all();
  await app.client.login();
  function hasBalance(html, ars, usd) {
    assert.ok(html.includes(`${formatAmount(ars, "ARS")}</p>`));
    assert.ok(html.includes(`<p class="muted">${formatAmount(usd, "USD")}</p>`));
    assert.ok(html.indexOf(`${formatAmount(ars, "ARS")}</p>`) < html.indexOf(`<p class="muted">${formatAmount(usd, "USD")}</p>`));
  }
  const dashboard = await app.client.get("/");
  assert.equal(dashboard.status, 200);
  hasBalance(dashboard.text, 39000, 200 - 300 - 1);
  assert.doesNotMatch(dashboard.text, /queda en el fondo, en dólares|fondo en dólares/);
  for (const [name, ars, usd] of [["Emilse", 100000, 0], ["Gerardo", -21000, -100 / 3 - 1]]) {
    const page = await app.client.get(`/personas/${personId(app.ctx.db, name)}`);
    assert.equal(page.status, 200);
    hasBalance(page.text, ars, usd);
    assert.match(page.text, /20\.000,00 ARS|120\.000,00 ARS/);
  }
  // Un aportante sin movimientos muestra cero en ambas monedas.
  const empty = await startApp(t);
  await empty.client.login();
  const zero = await empty.client.get(`/personas/${personId(empty.ctx.db, "Leandro")}`);
  hasBalance(zero.text, 0, 0);
  assert.deepEqual(app.ctx.db.prepare("SELECT * FROM movements ORDER BY id").all(), records);
});
