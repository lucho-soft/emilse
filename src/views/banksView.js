"use strict";

const { escapeHtml } = require("./escape");
const { layout } = require("./layout");
const { BANKS, bankById, bankName } = require("../domain/constants");
const { formatAmount, moneyClass } = require("./format");
const { renderMovementBlocks } = require("./movementList");

function bankArticle(id, balance, report) {
  const info = report.banks.find((bank) => bank.bank === id);
  const known = bankById(id);
  const mixed = info && !info.consistent;
  const currency = !info || info.arsOnly ? "ARS" : info.currencies[0].currency;
  const inner = `<h3>${escapeHtml(known ? known.name : bankName(id))}</h3>
    ${mixed ? `<p class="warning">Movimientos en más de una moneda. No se muestra un total.</p>` : `<p class="${moneyClass(balance)}">${escapeHtml(formatAmount(balance, currency))}</p>`}
    ${!mixed && balance < -1e-8 ? `<p class="tag tag-negative">Saldo negativo</p>` : ""}
    <p class="muted">${escapeHtml(currency)}</p>`;
  return known
    ? `<a class="bank-card" href="/bancos/${known.slug}">${inner}</a>`
    : `<article class="bank-card">${inner}</article>`;
}

function renderBanks({ model, flash, csrf }) {
  const order = [...BANKS.map((bank) => bank.id), ...Object.keys(model.bankBalances).filter((id) => !bankById(id)).sort()];
  const total = Object.values(model.bankBalances).reduce((sum, value) => sum + value, 0);
  const body = `<h1>Cuentas</h1>
    <p class="lede">Los saldos de los bancos y del efectivo se calculan aparte del fondo familiar. No se suman pesos con dólares.</p>
    ${model.currencies.canSumArs
      ? `<p class="hero-amount ${moneyClass(total)}">${escapeHtml(formatAmount(total, "ARS"))}</p><p class="muted">Total de las cuentas, solo porque todas están en pesos.</p>`
      : `<p class="warning">Hay monedas incompatibles. No se muestra un total único.</p>`}
    <div class="bank-grid">${order.map((id) => bankArticle(id, model.bankBalances[id] || 0, model.currencies)).join("")}</div>`;
  return layout({ title: "Bancos", active: "bancos", body, flash, csrf });
}

function countOf(counts, kind, direction) {
  return counts.filter((row) => row.movement_kind === kind && (!direction || row.direction === direction))
    .reduce((sum, row) => sum + row.count, 0);
}

function renderBankDetail({ bank, balance, report, counts, recent, flash, csrf }) {
  const info = report.banks.find((item) => item.bank === bank.id);
  const mixed = info && !info.consistent;
  const currency = !info || info.arsOnly ? "ARS" : info.currencies[0].currency;
  const body = `<p><a href="/bancos">Todas las cuentas</a></p>
    <h1>${escapeHtml(bank.name)}</h1>
    ${mixed
      ? `<p class="warning">Esta cuenta tiene movimientos en ${escapeHtml(info.currencies.map((part) => part.currency).join(" y "))}. No se combinan en un solo saldo.</p>`
      : `<p class="${moneyClass(balance)} hero-amount">${escapeHtml(formatAmount(balance, currency))}</p>`}
    ${!mixed && balance < -1e-8 ? `<p class="tag tag-negative">Saldo negativo</p>` : ""}
    <div class="stat-grid">
      <article class="stat"><h2>Transferencias que entran</h2><p>${countOf(counts, "TRANSFER", "IN")}</p></article>
      <article class="stat"><h2>Transferencias que salen</h2><p>${countOf(counts, "TRANSFER", "OUT")}</p></article>
      <article class="stat"><h2>Ajustes</h2><p>${countOf(counts, "ADJUST")}</p></article>
    </div>
    <h2>Movimientos de la cuenta</h2>
    ${renderMovementBlocks(recent)}
    <p><a href="/movimientos?banco=${bank.id}">Ver el historial filtrado</a></p>`;
  return layout({ title: bank.name, active: "bancos", body, flash, csrf });
}

module.exports = { renderBanks, renderBankDetail };
