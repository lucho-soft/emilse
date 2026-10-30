"use strict";

function currencyReport(movements) {
  const byBank = new Map();
  for (const movement of movements) {
    if (!movement.bank) continue;
    const bank = String(movement.bank).toUpperCase();
    const currency = String(movement.currency || "").toUpperCase() || "SIN MONEDA";
    if (!byBank.has(bank)) byBank.set(bank, new Map());
    const counts = byBank.get(bank);
    counts.set(currency, (counts.get(currency) || 0) + 1);
  }

  const banks = [];
  for (const [bank, counts] of byBank) {
    const currencies = [...counts.entries()].map(([currency, count]) => ({ currency, count }));
    banks.push({
      bank,
      currencies,
      consistent: currencies.length === 1,
      arsOnly: currencies.length === 1 && currencies[0].currency === "ARS",
    });
  }

  return {
    banks,
    canSumArs: banks.every((bank) => bank.arsOnly),
    warnings: banks.filter((bank) => !bank.arsOnly),
  };
}

function diffBalances(before, after) {
  const people = before.contributors.map((person) => {
    const saldoAntes = before.balanceUsd[person.id] || 0;
    const saldoDespues = after.balanceUsd[person.id] || 0;
    const aporteAntes = before.aportNet[person.id] || 0;
    const aporteDespues = after.aportNet[person.id] || 0;
    return {
      id: person.id,
      name: person.name,
      saldoArsAntes: before.balanceArs[person.id] ?? 0,
      saldoArsDespues: after.balanceArs[person.id] ?? 0,
      saldoArsDelta: (after.balanceArs[person.id] ?? 0) - (before.balanceArs[person.id] ?? 0),
      saldoAntes,
      saldoDespues,
      saldoDelta: saldoDespues - saldoAntes,
      aporteAntes,
      aporteDespues,
      aporteDelta: aporteDespues - aporteAntes,
    };
  });

  const ids = new Set([
    ...Object.keys(before.bankBalances),
    ...Object.keys(after.bankBalances),
  ]);
  const banks = [...ids].map((id) => {
    const antes = before.bankBalances[id] || 0;
    const despues = after.bankBalances[id] || 0;
    return { id, antes, despues, delta: despues - antes };
  });

  return {
    people,
    banks,
    fondoArsAntes: before.totalPozoArs,
    fondoArsDespues: after.totalPozoArs,
    fondoArsDelta: after.totalPozoArs - before.totalPozoArs,
    fondoAntes: before.totalPozoUsd,
    fondoDespues: after.totalPozoUsd,
    fondoDelta: after.totalPozoUsd - before.totalPozoUsd,
  };
}

function explainImpact(draft, diff, today) {
  const notes = [];
  if (draft.movementKind === "TRANSFER" || draft.movementKind === "ADJUST") {
    notes.push("El fondo familiar no cambia.");
  }
  if (draft.tipo === "aporte") {
    notes.push("Aumenta el aporte histórico y el saldo disponible de esa persona.");
  }
  if (draft.tipo === "gasto-depto") {
    notes.push("Se descuenta del saldo disponible de Gerardo. Sus aportes históricos no cambian.");
  }
  if (draft.tipo === "gasto-emilse") {
    const brothersHit = diff.people.some((person) => (
      ["Gerardo", "Néstor", "Leandro"].includes(person.name) && person.saldoDelta < -1e-9
    ));
    notes.push(brothersHit
      ? "El saldo de Emilse no alcanza. El resto se reparte en partes iguales entre Gerardo, Néstor y Leandro."
      : "Este gasto queda cubierto con el saldo disponible de Emilse.");
  }
  if (today && draft.date < today) {
    notes.push("La fecha es anterior a hoy. Los movimientos se calculan del más antiguo al más nuevo, así que este registro puede cambiar el reparto de los gastos posteriores.");
  }
  if (today && draft.date > today) {
    notes.push("La fecha es posterior a hoy.");
  }
  return notes;
}

module.exports = { currencyReport, diffBalances, explainImpact };
