"use strict";

const { BROTHER_NAMES } = require("../domain/constants");

/**
 * Motor contable histórico. Hay que mantener estas reglas:
 * - Se recorre en orden cronológico: fecha ascendente y, si empatan, id ascendente.
 * - El fondo usa amount_usd guardado. No se vuelve a calcular con el tipo de cambio.
 * - El saldo ARS acumula amount_local y las partes ARS del reparto decidido en USD.
 * - TRANSFER y ADJUST solo mueven bancos. El fondo no cambia.
 * - Un gasto EMILSE consume primero el saldo positivo de Emilse.
 *   El resto se divide en partes iguales entre Gerardo, Néstor y Leandro.
 * - Un gasto DEPTO resta solo el saldo disponible de Gerardo.
 *   No modifica su aporte histórico.
 * - La división no se redondea a centavos. Se conserva la aritmética en punto flotante
 *   que ya usaba la aplicación, con la precisión de IEEE-754.
 */
function computeSummary(contributors, movements) {
  const aporteUsd = {};
  const aportePesos = {};
  const balanceUsd = {};
  const balanceArs = {};

  contributors.forEach((contributor) => {
    aporteUsd[contributor.id] = 0;
    aportePesos[contributor.id] = 0;
    balanceUsd[contributor.id] = 0;
    balanceArs[contributor.id] = 0;
  });

  const emilse = contributors.find((contributor) => contributor.name === "Emilse");
  const emilseId = emilse?.id ?? null;
  const gerardo = contributors.find((contributor) => contributor.name === "Gerardo");
  const gerardoId = gerardo?.id ?? null;
  const hermanos = contributors.filter((contributor) => BROTHER_NAMES.includes(contributor.name));

  const bankBalances = {
    GALICIA: 0,
    FRANCES: 0,
    EFECTIVO: 0,
  };

  let totalGastosEmilse = 0;
  let totalGastosDeptoUsd = 0;
  let totalGastosDeptoArs = 0;

  const usoEmilse = {
    fromEmilse: 0,
    fromBrothers: 0,
    fromEmilseArs: 0,
    fromBrothersArs: 0,
    perBrother: {},
  };

  const imputaciones = [];

  const sortedMovs = [...movements].sort((a, b) => {
    if (a.date === b.date) return a.id - b.id;
    return a.date.localeCompare(b.date);
  });

  for (const movement of sortedMovs) {
    const kind = movement.movement_kind || "NORMAL";

    if (movement.bank) {
      const bankKey = movement.bank.toUpperCase();
      if (!bankBalances[bankKey]) bankBalances[bankKey] = 0;
      const sign = movement.direction === "IN" ? 1 : -1;
      bankBalances[bankKey] += sign * movement.amount_local;
    }

    if (kind !== "NORMAL") continue;

    const usd = movement.amount_usd;
    const ars = movement.amount_local;

    if (movement.direction === "IN") {
      aporteUsd[movement.contributor_id] += usd;
      aportePesos[movement.contributor_id] += ars;
      balanceUsd[movement.contributor_id] += usd;
      balanceArs[movement.contributor_id] += ars;
      imputaciones.push({
        movementId: movement.id,
        tipo: "aporte",
        parts: [{ contributorId: movement.contributor_id, usd, ars }],
      });
      continue;
    }

    if (movement.direction === "OUT" && movement.category === "EMILSE") {
      totalGastosEmilse += usd;

      let restanteUsd = usd;
      let restanteArs = ars;
      let usaEmilseUsd = 0;
      let usaEmilseArs = 0;

      if (emilseId) {
        const disponibleEmilseUsd = Math.max(balanceUsd[emilseId], 0);
        usaEmilseUsd = Math.min(disponibleEmilseUsd, restanteUsd);
        const proporEmilse = usd > 0 ? usaEmilseUsd / usd : 0;
        usaEmilseArs = ars * proporEmilse;

        balanceUsd[emilseId] -= usaEmilseUsd;
        balanceArs[emilseId] -= usaEmilseArs;
        restanteUsd -= usaEmilseUsd;
        restanteArs -= usaEmilseArs;

        usoEmilse.fromEmilse += usaEmilseUsd;
        usoEmilse.fromEmilseArs += usaEmilseArs;
      }

      const parts = [];
      if (emilseId && usaEmilseUsd !== 0) {
        parts.push({ contributorId: emilseId, usd: usaEmilseUsd, ars: usaEmilseArs });
      }

      if (restanteUsd > 0 && hermanos.length > 0) {
        const parteUsd = restanteUsd / hermanos.length;
        const parteArs = restanteArs / hermanos.length;

        hermanos.forEach((hermano) => {
          balanceUsd[hermano.id] -= parteUsd;
          balanceArs[hermano.id] -= parteArs;
          usoEmilse.fromBrothers += parteUsd;
          usoEmilse.fromBrothersArs += parteArs;
          usoEmilse.perBrother[hermano.id] = (usoEmilse.perBrother[hermano.id] || 0) + parteUsd;
          parts.push({ contributorId: hermano.id, usd: parteUsd, ars: parteArs });
        });
      }

      imputaciones.push({ movementId: movement.id, tipo: "gasto-emilse", parts });
      continue;
    }

    if (movement.direction === "OUT" && movement.category === "DEPTO" && gerardoId) {
      totalGastosDeptoUsd += usd;
      totalGastosDeptoArs += ars;
      balanceUsd[gerardoId] -= usd;
      balanceArs[gerardoId] -= ars;
      imputaciones.push({
        movementId: movement.id,
        tipo: "gasto-depto",
        parts: [{ contributorId: gerardoId, usd, ars }],
      });
    }
  }

  const resumenHermanos = hermanos.map((hermano) => {
    const apUsd = aporteUsd[hermano.id] || 0;
    const apArs = aportePesos[hermano.id] || 0;
    const balUsd = balanceUsd[hermano.id] || 0;
    return {
      id: hermano.id,
      name: hermano.name,
      aport: apUsd,
      aportPesos: apArs,
      saldoPozo: balUsd,
      saldoPozoPesos: balanceArs[hermano.id] ?? 0,
    };
  });

  const emilseBalanceUsd = emilseId ? balanceUsd[emilseId] : 0;
  const hermanosBalanceUsd = hermanos.reduce((acc, hermano) => acc + (balanceUsd[hermano.id] || 0), 0);

  return {
    contributors,
    movements,
    aportNet: aporteUsd,
    aportePesos,
    resumenHermanos,
    balanceUsd,
    balanceArs,
    emilseBalanceUsd,
    hermanosBalanceUsd,
    totalPozoUsd: emilseBalanceUsd + hermanosBalanceUsd,
    totalPozoArs: (emilseId ? balanceArs[emilseId] : 0)
      + hermanos.reduce((acc, hermano) => acc + (balanceArs[hermano.id] ?? 0), 0),
    totalGastosEmilse,
    totalGastosDeptoUsd,
    totalGastosDeptoArs,
    usoEmilse,
    imputaciones,
    movsEmilse: movements.filter((movement) => movement.category === "EMILSE"),
    movsDepto: movements.filter((movement) => movement.category === "DEPTO"),
    bankBalances,
  };
}

function snapshotSummary(summary) {
  return {
    aportNet: summary.aportNet,
    aportePesos: summary.aportePesos,
    balanceUsd: summary.balanceUsd,
    balanceArs: summary.balanceArs,
    emilseBalanceUsd: summary.emilseBalanceUsd,
    hermanosBalanceUsd: summary.hermanosBalanceUsd,
    totalPozoUsd: summary.totalPozoUsd,
    totalPozoArs: summary.totalPozoArs,
    totalGastosEmilse: summary.totalGastosEmilse,
    totalGastosDeptoUsd: summary.totalGastosDeptoUsd,
    totalGastosDeptoArs: summary.totalGastosDeptoArs,
    usoEmilse: summary.usoEmilse,
    bankBalances: summary.bankBalances,
    resumenHermanos: summary.resumenHermanos,
  };
}

module.exports = { computeSummary, snapshotSummary };
