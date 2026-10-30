"use strict";

const { escapeHtml } = require("./escape");
const { layout, csrfField } = require("./layout");
const { bankName } = require("../domain/constants");
const { formatAmount, formatDate } = require("./format");

function renderAdmin({ username, sessionHours, dbName, unlinked, currencies, flash, csrf }) {
  const legacy = unlinked.length
    ? `<div class="warning"><p>Estas transferencias antiguas no se pudieron vincular de forma segura. No se inventó una relación y no se puede borrar una sola parte.</p><ul>${unlinked.map((row) => `<li>${escapeHtml(formatDate(row.date))} · ${escapeHtml(row.direction)} · ${escapeHtml(bankName(row.bank))} · ${escapeHtml(formatAmount(row.amount_local, row.currency))} · registro ${row.id}</li>`).join("")}</ul></div>`
    : `<p>Todas las transferencias históricas tienen un vínculo verificable entre salida y entrada.</p>`;
  const currency = currencies.warnings.length
    ? `<div class="warning"><p>Hay cuentas con monedas que no se pueden sumar.</p><ul>${currencies.warnings.map((bank) => `<li>${escapeHtml(bankName(bank.bank))}: ${escapeHtml(bank.currencies.map((part) => `${part.currency} (${part.count})`).join(", "))}</li>`).join("")}</ul></div>`
    : `<p>Todos los movimientos con cuenta están en pesos (ARS).</p>`;
  const body = `<h1>Administración</h1>
    <p class="lede">Respaldo, restauración y controles. El resto de la familia usa las otras secciones.</p>
    <section class="card stack">
      <h2>Acceso</h2>
      <p>Usuario: <strong>${escapeHtml(username)}</strong></p>
      <p class="muted">La sesión dura ${escapeHtml(String(sessionHours))} horas desde el último uso y, como máximo, 7 días. La contraseña se define con AUTH_PASSWORD o en un archivo local, nunca dentro de la página.</p>
      <p class="muted">Base SQLite: ${escapeHtml(dbName)}</p>
    </section>
    <section class="card stack">
      <h2>Respaldo</h2>
      <p>Se descarga una copia consistente, compatible con el modo WAL. No es una copia suelta del archivo abierto.</p>
      <p><a class="button" href="/administracion/respaldo">Descargar respaldo</a></p>
    </section>
    <section class="card stack">
      <h2>Restaurar</h2>
      <p class="warning">Esto reemplaza la base actual. Antes se guarda una copia de seguridad en el servidor. Si algo falla, se vuelve a la base anterior.</p>
      <form method="post" action="/administracion/restaurar" enctype="multipart/form-data" data-once>
        ${csrfField(csrf)}
        <div class="field"><label for="dbfile">Archivo .sqlite o .db</label><input id="dbfile" name="dbfile" type="file" accept=".sqlite,.db,.sqlite3" required></div>
        <label class="check"><input type="checkbox" name="confirmo" value="si" required> Entiendo que la base actual se reemplaza por este archivo.</label>
        <button class="button button-danger" type="submit">Restaurar y reemplazar la base</button>
      </form>
    </section>
    <section class="card stack"><h2>Transferencias antiguas</h2>${legacy}</section>
    <section class="card stack"><h2>Monedas</h2>${currency}<p class="muted">Los movimientos nuevos de cuentas solo aceptan pesos.</p></section>`;
  return layout({ title: "Administración", active: "admin", body, flash, csrf });
}

module.exports = { renderAdmin };
