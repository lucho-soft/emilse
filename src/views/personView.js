"use strict";

const { escapeHtml } = require("./escape");
const { layout } = require("./layout");
const { formatAmount, formatDate, moneyClass } = require("./format");

function expenseText(item, name) {
  if (item.tipo === "gasto-depto") {
    return `Se descontaron ${formatAmount(item.part.ars, "ARS")} del saldo disponible. Los aportes históricos no cambian.`;
  }
  if (item.tipo === "gasto-emilse" && name === "Emilse") {
    return `Su saldo cubrió ${formatAmount(item.part.ars, "ARS")} de este gasto.`;
  }
  if (item.tipo === "gasto-emilse") {
    return `De este gasto se imputaron ${formatAmount(item.part.ars, "ARS")} a su saldo. No significa que lo haya pagado directamente.`;
  }
  return `Aporte de ${formatAmount(item.part.ars, "ARS")}.`;
}

function listItems(items, name) {
  if (!items.length) return `<p class="empty">No hay movimientos en este grupo.</p>`;
  return `<ul class="plain-list">${items.slice(0, 50).map((item) => `<li>
    <a href="/movimientos/${item.movement.id}"><strong>${escapeHtml(formatDate(item.movement.date))}</strong> ${escapeHtml(item.movement.description || "Sin descripción")}</a>
    <span>${escapeHtml(expenseText(item, name))}</span>
    <span class="muted">${escapeHtml(formatAmount(item.part.usd, "USD"))}</span>
  </li>`).join("")}</ul>${items.length > 50 ? `<p class="muted">Se muestran los 50 más recientes.</p>` : ""}`;
}

function renderPerson({ model, flash, csrf }) {
  const { person } = model;
  const notes = [];
  if (person.name === "Emilse") {
    notes.push(`Gastos cubiertos con su propio saldo: ${formatAmount(model.cubiertoPropioArs, "ARS")} (${formatAmount(model.cubiertoPropio, "USD")}).`);
  }
  if (person.name !== "Emilse" && model.imputadoEmilse) {
    notes.push(`Parte de los gastos de Emilse imputada a su saldo: ${formatAmount(model.imputadoEmilseArs, "ARS")} (${formatAmount(model.imputadoEmilse, "USD")}).`);
  }
  if (person.name === "Gerardo") {
    notes.push(`Gastos del departamento descontados de su saldo: ${formatAmount(model.deptoArs, "ARS")} (${formatAmount(model.deptoUsd, "USD")}).`);
  }
  const body = `<p><a href="/">Volver al resumen</a></p>
    <h1>${escapeHtml(person.name)}</h1>
    <div class="stat-grid">
      <article class="stat"><h2>Saldo disponible</h2><p class="${moneyClass(model.saldoArs)}">${escapeHtml(formatAmount(model.saldoArs, "ARS"))}</p><p class="muted">${escapeHtml(formatAmount(model.saldo, "USD"))}</p></article>
      <article class="stat"><h2>Aportes históricos</h2><p>${escapeHtml(formatAmount(model.aporteUsd, "USD"))}</p><p class="muted">${escapeHtml(formatAmount(model.aporteArs, "ARS"))} sumados de los aportes originales. No es el dinero que queda.</p></article>
    </div>
    ${notes.map((note) => `<p>${escapeHtml(note)}</p>`).join("")}
    <p class="muted">Los gastos imputados son la parte que las reglas del fondo asignan a esta persona. No son necesariamente pagos que haya hecho ella.</p>
    <section><h2>Aportes</h2>${listItems(model.aportes, person.name)}</section>
    <section><h2>Gastos imputados a su saldo</h2>${listItems(model.gastos, person.name)}</section>
    <p><a href="/movimientos?persona=${person.id}">Ver movimientos registrados a su nombre</a></p>`;
  return layout({ title: person.name, active: "resumen", body, flash, csrf });
}

module.exports = { renderPerson };
