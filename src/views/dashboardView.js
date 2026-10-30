"use strict";

const { escapeHtml } = require("./escape");
const { layout } = require("./layout");
const { BANKS, bankById, bankName } = require("../domain/constants");
const { formatAmount, formatMonth, moneyClass, pctClass } = require("./format");
const { renderMovementBlocks } = require("./movementList");

function personCard(person) {
  const extra = [];
  if (person.name === "Emilse") {
    extra.push(`<p>Gastos cubiertos con su saldo: <strong>${escapeHtml(formatAmount(person.cubiertoPropioArs, "ARS"))}</strong> <span class="muted">${escapeHtml(formatAmount(person.cubiertoPropio, "USD"))}</span></p>`);
  } else if (person.imputadoEmilse) {
    extra.push(`<p>Parte de gastos de Emilse imputada a su saldo: <strong>${escapeHtml(formatAmount(person.imputadoEmilseArs, "ARS"))}</strong> <span class="muted">${escapeHtml(formatAmount(person.imputadoEmilse, "USD"))}</span></p>`);
  }
  if (person.name === "Gerardo") {
    extra.push(`<p>Gastos del departamento descontados: <strong>${escapeHtml(formatAmount(person.deptoArs, "ARS"))}</strong> <span class="muted">${escapeHtml(formatAmount(person.deptoUsd, "USD"))}</span></p>`);
  }
  return `<a class="person-card" href="/personas/${person.id}">
    <h3>${escapeHtml(person.name)}</h3>
    <p class="eyebrow">Saldo disponible</p>
    <p class="${moneyClass(person.saldoArs)}">${escapeHtml(formatAmount(person.saldoArs, "ARS"))}</p>
    <p class="muted">${escapeHtml(formatAmount(person.saldo, "USD"))}</p>
    <p class="eyebrow">Aportes históricos</p>
    <p>${escapeHtml(formatAmount(person.aporteUsd, "USD"))}</p>
    <p class="muted">${escapeHtml(formatAmount(person.aporteArs, "ARS"))} sumados de los aportes originales</p>
    ${extra.join("")}
  </a>`;
}

function bankCard(id, balance, report) {
  const info = report.banks.find((bank) => bank.bank === id);
  const known = bankById(id);
  const name = known ? known.name : bankName(id);
  const href = known ? `/bancos/${known.slug}` : "";
  let body;
  if (info && !info.consistent) {
    body = `<p class="warning">Esta cuenta tiene movimientos en más de una moneda. No se suman.</p>
      <ul>${info.currencies.map((part) => `<li>${part.count} en ${escapeHtml(part.currency)}</li>`).join("")}</ul>`;
  } else {
    const currency = info && !info.arsOnly ? info.currencies[0].currency : "ARS";
    body = `<p class="${moneyClass(balance)}">${escapeHtml(formatAmount(balance, currency))}</p>
      ${balance < -1e-8 ? `<p class="tag tag-negative">Saldo negativo</p>` : ""}
      ${info && !info.arsOnly ? `<p class="warning">Moneda distinta de pesos. No entra en el total en ARS.</p>` : ""}`;
  }
  const inner = `<h3>${escapeHtml(name)}</h3>${body}<p class="muted">Saldo de la cuenta, separado del fondo familiar.</p>`;
  return href ? `<a class="bank-card" href="${href}">${inner}</a>` : `<article class="bank-card">${inner}</article>`;
}

function trendBlock(trend) {
  if (!trend.length) return "";
  const max = Math.max(...trend.flatMap((month) => [month.aportes, month.gastos, 0]));
  const rows = trend.map((month) => `<div class="trend-row">
    <span>${escapeHtml(formatMonth(month.month))}</span>
    <div>
      <div class="bar-line"><span class="bar bar-in ${pctClass(month.aportes, max)}"></span><span>${escapeHtml(formatAmount(month.aportes, "USD"))}</span></div>
      <div class="bar-line"><span class="bar bar-out ${pctClass(month.gastos, max)}"></span><span>${escapeHtml(formatAmount(month.gastos, "USD"))}</span></div>
    </div>
  </div>`).join("");
  return `<section class="card">
    <h2>Últimos meses</h2>
    <p class="muted">Aportes y gastos del fondo, en dólares guardados en cada movimiento. Verde: aportes. Terracota: gastos.</p>
    <div class="trend">${rows}</div>
  </section>`;
}

function renderDashboard({ model, recent, flash, csrf }) {
  const order = [...BANKS.map((bank) => bank.id), ...Object.keys(model.bankBalances).filter((id) => !bankById(id)).sort()];
  const bankTotal = Object.values(model.bankBalances).reduce((total, value) => total + value, 0);
  const totalBlock = model.currencies.canSumArs
    ? `<article class="stat">
        <p class="eyebrow">Total en cuentas</p>
        <p class="${moneyClass(bankTotal)}">${escapeHtml(formatAmount(bankTotal, "ARS"))}</p>
        <p class="muted">Suma de los saldos en pesos. Se calcula aparte del fondo familiar.</p>
      </article>`
    : `<article class="stat"><p class="warning">Hay monedas distintas entre las cuentas. No se muestra un total combinado.</p></article>`;

  const body = `<section class="hero">
      <div>
        <p class="eyebrow">Fondo familiar</p>
        <h1>Saldo disponible</h1>
        <p class="${moneyClass(model.fondoArs)} hero-amount">${escapeHtml(formatAmount(model.fondoArs, "ARS"))}</p>
        <p class="muted">${escapeHtml(formatAmount(model.fondo, "USD"))}</p>
        <p class="lede">Es la plata que queda en el fondo, en pesos originales menos los gastos imputados. Los dólares se conservan como referencia independiente. Este número no incluye los saldos de los bancos.</p>
        <p><a class="button" href="/movimientos/nuevo">Registrar movimiento</a></p>
      </div>
      <div class="hero-side">
        <p><span>Aportes históricos</span><strong>${escapeHtml(formatAmount(model.aportesUsd, "USD"))}</strong></p>
        <p class="muted">También suman ${escapeHtml(formatAmount(model.aportesArs, "ARS"))} en los montos originales. No es el saldo disponible.</p>
        <p><span>Gastos del fondo</span><strong>${escapeHtml(formatAmount(model.gastosFondoUsd, "USD"))}</strong></p>
        <p class="muted">Emilse ${escapeHtml(formatAmount(model.gastosEmilseUsd, "USD"))} · Departamento ${escapeHtml(formatAmount(model.gastosDeptoUsd, "USD"))}</p>
      </div>
    </section>

    <section>
      <h2>Personas</h2>
      <p class="muted">El saldo disponible ya tiene descontados los gastos imputados. El aporte histórico es la suma de lo que entró y no baja cuando hay un gasto.</p>
      <div class="person-grid">${model.people.map(personCard).join("")}</div>
    </section>

    <section>
      <h2>Gastos</h2>
      <div class="stat-grid">
        <article class="stat">
          <h3>Gastos de Emilse</h3>
          <p class="money">${escapeHtml(formatAmount(model.gastosEmilseUsd, "USD"))}</p>
          <p class="muted">${escapeHtml(formatAmount(model.gastosEmilseArs, "ARS"))} en los montos originales.</p>
          <p>Cubiertos con su saldo: ${escapeHtml(formatAmount(model.usoEmilse.fromEmilseArs, "ARS"))}. Imputados a Gerardo, Néstor y Leandro: ${escapeHtml(formatAmount(model.usoEmilse.fromBrothersArs, "ARS"))}.</p>
        </article>
        <article class="stat">
          <h3>Departamento</h3>
          <p class="money">${escapeHtml(formatAmount(model.gastosDeptoUsd, "USD"))}</p>
          <p class="muted">${escapeHtml(formatAmount(model.gastosDeptoArs, "ARS"))} en los montos originales.</p>
          <p>Estos gastos bajan el saldo disponible de Gerardo. No modifican sus aportes históricos.</p>
        </article>
      </div>
    </section>

    <section class="banks-panel">
      <h2>Cuentas bancarias</h2>
      <p class="muted">Estos saldos están en pesos y se calculan aparte del fondo. Una transferencia entre cuentas no cambia el fondo.</p>
      <div class="bank-grid">
        ${totalBlock}
        ${order.map((id) => bankCard(id, model.bankBalances[id] || 0, model.currencies)).join("")}
      </div>
    </section>

    ${trendBlock(model.trend)}

    <section>
      <div class="section-head">
        <h2>Actividad reciente</h2>
        <a href="/movimientos">Ver todos</a>
      </div>
      ${recent.length ? renderMovementBlocks(recent) : `<p class="empty">Todavía no hay movimientos. <a href="/movimientos/nuevo">Cargá el primero</a>.</p>`}
    </section>`;

  return layout({ title: "Resumen", active: "resumen", body, flash, csrf });
}

module.exports = { renderDashboard };
