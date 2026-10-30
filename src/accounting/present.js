"use strict";

const { currencyReport } = require("./banks");

function monthlyTrend(movements) {
  const buckets = new Map();
  for (const movement of movements) {
    if ((movement.movement_kind || "NORMAL") !== "NORMAL") continue;
    if (typeof movement.date !== "string" || movement.date.length < 7) continue;
    const month = movement.date.slice(0, 7);
    if (!buckets.has(month)) buckets.set(month, { month, aportes: 0, gastos: 0 });
    const bucket = buckets.get(month);
    if (movement.direction === "IN") bucket.aportes += movement.amount_usd;
    if (movement.direction === "OUT") bucket.gastos += movement.amount_usd;
  }
  const months = [...buckets.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-6);
  return months.length >= 2 ? months : [];
}

function buildDashboard(summary) {
  const normalOut = (movement, category) => (movement.movement_kind || "NORMAL") === "NORMAL"
    && movement.direction === "OUT"
    && movement.category === category;
  const gastosEmilseArs = summary.movements
    .filter((movement) => normalOut(movement, "EMILSE"))
    .reduce((total, movement) => total + movement.amount_local, 0);
  const people = summary.contributors.map((person) => ({
    id: person.id,
    name: person.name,
    saldo: summary.balanceUsd[person.id] ?? 0,
    saldoArs: summary.balanceArs[person.id] ?? 0,
    aporteUsd: summary.aportNet[person.id] || 0,
    aporteArs: summary.aportePesos[person.id] || 0,
    imputadoEmilse: summary.usoEmilse.perBrother[person.id] || 0,
    imputadoEmilseArs: summary.imputaciones.filter((item) => item.tipo === "gasto-emilse")
      .reduce((total, item) => total + (item.parts.find((part) => part.contributorId === person.id)?.ars ?? 0), 0),
    cubiertoPropioArs: person.name === "Emilse" ? summary.usoEmilse.fromEmilseArs : 0,
    cubiertoPropio: person.name === "Emilse" ? summary.usoEmilse.fromEmilse : 0,
    deptoUsd: person.name === "Gerardo" ? summary.totalGastosDeptoUsd : 0,
    deptoArs: person.name === "Gerardo" ? summary.totalGastosDeptoArs : 0,
  }));

  return {
    fondo: summary.totalPozoUsd,
    fondoArs: summary.totalPozoArs,
    aportesUsd: Object.values(summary.aportNet).reduce((total, value) => total + value, 0),
    aportesArs: Object.values(summary.aportePesos).reduce((total, value) => total + value, 0),
    gastosEmilseUsd: summary.totalGastosEmilse,
    gastosEmilseArs,
    gastosDeptoUsd: summary.totalGastosDeptoUsd,
    gastosDeptoArs: summary.totalGastosDeptoArs,
    gastosFondoUsd: summary.totalGastosEmilse + summary.totalGastosDeptoUsd,
    usoEmilse: summary.usoEmilse,
    people,
    currencies: currencyReport(summary.movements),
    bankBalances: summary.bankBalances,
    trend: monthlyTrend(summary.movements),
  };
}

function buildPerson(summary, person) {
  const byId = new Map(summary.movements.map((movement) => [movement.id, movement]));
  const items = summary.imputaciones.map((item) => {
    const part = item.parts.find((entry) => entry.contributorId === person.id);
    if (!part || (Math.abs(part.usd) < 1e-9 && Math.abs(part.ars) < 1e-9)) return null;
    const movement = byId.get(item.movementId);
    if (!movement) return null;
    return { ...item, part, movement };
  }).filter(Boolean).sort((a, b) => {
    if (a.movement.date === b.movement.date) return b.movement.id - a.movement.id;
    return b.movement.date.localeCompare(a.movement.date);
  });

  return {
    person,
    saldo: summary.balanceUsd[person.id] ?? 0,
    saldoArs: summary.balanceArs[person.id] ?? 0,
    aporteUsd: summary.aportNet[person.id] || 0,
    aporteArs: summary.aportePesos[person.id] || 0,
    imputadoEmilse: summary.usoEmilse.perBrother[person.id] || 0,
    imputadoEmilseArs: summary.imputaciones.filter((item) => item.tipo === "gasto-emilse")
      .reduce((total, item) => total + (item.parts.find((part) => part.contributorId === person.id)?.ars ?? 0), 0),
    cubiertoPropioArs: person.name === "Emilse" ? summary.usoEmilse.fromEmilseArs : 0,
    cubiertoPropio: person.name === "Emilse" ? summary.usoEmilse.fromEmilse : 0,
    deptoUsd: person.name === "Gerardo" ? summary.totalGastosDeptoUsd : 0,
    deptoArs: person.name === "Gerardo" ? summary.totalGastosDeptoArs : 0,
    aportes: items.filter((item) => item.tipo === "aporte"),
    gastos: items.filter((item) => item.tipo !== "aporte"),
  };
}

module.exports = { buildDashboard, buildPerson, monthlyTrend };
