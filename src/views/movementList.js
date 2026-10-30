"use strict";

const { escapeHtml } = require("./escape");
const { bankName } = require("../domain/constants");
const { formatAmount, formatDate } = require("./format");

const LABELS = {
  aporte: "Aporte",
  "gasto-emilse": "Gasto de Emilse",
  "gasto-depto": "Gasto del departamento",
  transferencia: "Transferencia",
  ajuste: "Ajuste bancario",
};

function pill(tipo) {
  const tone = Object.prototype.hasOwnProperty.call(LABELS, tipo) ? tipo : "ajuste";
  return `<span class="pill pill-${tone}">${LABELS[tone]}</span>`;
}

function accountLabel(item) {
  if (item.tipo === "transferencia") {
    const from = item.bankFrom ? bankName(item.bankFrom) : "Sin origen";
    const to = item.bankTo ? bankName(item.bankTo) : "Sin destino";
    return `${from} → ${to}`;
  }
  return item.bank ? bankName(item.bank) : "Sin cuenta";
}

function amountHtml(item) {
  const outgoing = item.tipo.startsWith("gasto") || (item.tipo === "ajuste" && item.direction === "OUT");
  const incoming = item.tipo === "aporte" || (item.tipo === "ajuste" && item.direction === "IN");
  const sign = incoming ? "+" : outgoing ? "−" : "";
  const css = incoming ? "money positive" : outgoing ? "money negative" : "money";
  const local = `${sign}${formatAmount(Math.abs(item.amountLocal), item.currency || "ARS")}`;
  const usd = item.amountUsd == null
    ? ""
    : `<span class="money-sub">${escapeHtml(formatAmount(item.amountUsd, "USD"))}</span>`;
  return `<span class="${css}">${escapeHtml(local)}</span>${usd}`;
}

function renderMovementBlocks(items) {
  if (!items.length) {
    return `<p class="empty">No hay movimientos para mostrar.</p>`;
  }
  const rows = items.map((item) => `<tr>
    <td><a href="/movimientos/${item.id}">${escapeHtml(formatDate(item.date))}</a></td>
    <td>${pill(item.tipo)}</td>
    <td>${escapeHtml(item.personLabel || "—")}</td>
    <td>${escapeHtml(accountLabel(item))}</td>
    <td>${amountHtml(item)}</td>
    <td>${item.description ? escapeHtml(item.description) : `<span class="muted">Sin descripción</span>`}</td>
  </tr>`).join("");
  const cards = items.map((item) => `<a class="mov-card" href="/movimientos/${item.id}">
    <div class="mov-top">${pill(item.tipo)}<time datetime="${escapeHtml(item.date)}">${escapeHtml(formatDate(item.date))}</time></div>
    <strong>${escapeHtml(item.personLabel || accountLabel(item))}</strong>
    <p>${item.description ? escapeHtml(item.description) : "Sin descripción"}</p>
    <div class="mov-amount">${amountHtml(item)}</div>
    <span class="muted">${escapeHtml(accountLabel(item))}</span>
  </a>`).join("");

  return `<div class="table-scroll">
    <table class="movs">
      <caption class="sr-only">Movimientos</caption>
      <thead>
        <tr><th>Fecha</th><th>Operación</th><th>Persona</th><th>Cuenta</th><th>Monto</th><th>Descripción</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
  <div class="mov-cards">${cards}</div>`;
}

module.exports = { renderMovementBlocks, accountLabel, pill, amountHtml };
