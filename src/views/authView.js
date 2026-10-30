"use strict";

const { escapeHtml } = require("./escape");
const { simplePage, csrfField } = require("./layout");

function renderLogin({ error, csrf, username, locked, siguiente }) {
  return simplePage({
    title: "Ingresar",
    body: `<section class="login card stack">
      <p class="eyebrow">Cuentas de la familia</p>
      <h1>Ingresar</h1>
      <p>Esta página es privada. Hace falta la contraseña de la familia.</p>
      ${error ? `<div class="flash flash-error" role="alert">${escapeHtml(error)}</div>` : ""}
      <form method="post" action="/ingresar" data-once>
        ${csrfField(csrf)}
        <input type="hidden" name="siguiente" value="${escapeHtml(siguiente || "/")}">
        <div class="field"><label for="username">Usuario</label><input id="username" name="username" autocomplete="username" required value="${escapeHtml(username || "familia")}"></div>
        <div class="field"><label for="password">Contraseña</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
        <button class="button" type="submit"${locked ? " disabled" : ""}>Entrar</button>
      </form>
    </section>`,
  });
}

module.exports = { renderLogin };
