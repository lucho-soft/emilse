"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { computeSummary } = require("../src/accounting/summary");
const { diffBalances, explainImpact } = require("../src/accounting/banks");
const { parseAmount, parseFx } = require("../src/validation/money");
const { isIsoDate } = require("../src/util/dates");

const people = [
  { id: 1, name: "Gerardo" },
  { id: 2, name: "Néstor" },
  { id: 3, name: "Leandro" },
  { id: 4, name: "Emilse" },
];

function mov(partial) {
  return {
    category: "EMILSE",
    description: "",
    currency: "ARS",
    movement_kind: "NORMAL",
    bank: "GALICIA",
    ...partial,
  };
}

test("un aporte suma al historial y al saldo disponible", () => {
  const summary = computeSummary(people, [
    mov({ id: 1, date: "2026-01-01", contributor_id: 1, direction: "IN", amount_local: 1400, fx_to_usd: 1400, amount_usd: 1, bank: "FRANCES" }),
  ]);
  assert.equal(summary.aportNet[1], 1);
  assert.equal(summary.aportePesos[1], 1400);
  assert.equal(summary.balanceUsd[1], 1);
  assert.equal(summary.balanceArs[1], 1400);
  assert.equal(summary.bankBalances.FRANCES, 1400);
  assert.equal(summary.totalPozoUsd, 1);
});

test("un gasto de Emilse cubierto por su saldo no toca a los demás", () => {
  const summary = computeSummary(people, [
    mov({ id: 1, date: "2026-01-01", contributor_id: 4, direction: "IN", amount_local: 100, fx_to_usd: 1, amount_usd: 100 }),
    mov({ id: 2, date: "2026-01-02", contributor_id: 1, direction: "OUT", amount_local: 40, fx_to_usd: 1, amount_usd: 40 }),
  ]);
  assert.equal(summary.balanceUsd[4], 60);
  assert.equal(summary.balanceArs[4], 60);
  assert.equal(summary.balanceUsd[1], 0);
  assert.equal(summary.usoEmilse.fromEmilse, 40);
  assert.equal(summary.usoEmilse.fromBrothers, 0);
  assert.equal(summary.totalGastosEmilse, 40);
});

test("si el gasto de Emilse supera su saldo, se reparte en partes iguales", () => {
  const summary = computeSummary(people, [
    mov({ id: 1, date: "2026-01-01", contributor_id: 4, direction: "IN", amount_local: 30, fx_to_usd: 1, amount_usd: 30 }),
    mov({ id: 2, date: "2026-01-01", contributor_id: 1, direction: "IN", amount_local: 100, fx_to_usd: 1, amount_usd: 100 }),
    mov({ id: 3, date: "2026-01-01", contributor_id: 2, direction: "IN", amount_local: 100, fx_to_usd: 1, amount_usd: 100 }),
    mov({ id: 4, date: "2026-01-01", contributor_id: 3, direction: "IN", amount_local: 100, fx_to_usd: 1, amount_usd: 100 }),
    mov({ id: 5, date: "2026-01-02", contributor_id: 4, direction: "OUT", amount_local: 90, fx_to_usd: 1, amount_usd: 90 }),
  ]);
  assert.equal(summary.balanceUsd[4], 0);
  assert.equal(summary.balanceUsd[1], 80);
  assert.equal(summary.balanceUsd[2], 80);
  assert.equal(summary.balanceUsd[3], 80);
  assert.equal(summary.usoEmilse.fromEmilse, 30);
  assert.equal(summary.usoEmilse.fromBrothers, 60);
  assert.equal(summary.usoEmilse.perBrother[1], 20);
  assert.equal(summary.aportNet[1], 100);
});

test("sin saldo de Emilse el gasto se divide por tres y puede dejar saldos negativos", () => {
  const summary = computeSummary(people, [
    mov({ id: 1, date: "2026-01-02", contributor_id: 4, direction: "OUT", amount_local: 10, fx_to_usd: 1, amount_usd: 10 }),
  ]);
  assert.equal(summary.balanceUsd[4], 0);
  assert.equal(summary.balanceUsd[1], -10 / 3);
  assert.equal(summary.balanceArs[1], -10 / 3);
  assert.ok(Math.abs(summary.imputaciones[0].parts.reduce((sum, part) => sum + part.ars, 0) - 10) < 1e-12);
  assert.equal(summary.balanceUsd[2], -10 / 3);
  assert.equal(summary.balanceUsd[3], -10 / 3);
});

test("un gasto del departamento solo baja el saldo de Gerardo", () => {
  const summary = computeSummary(people, [
    mov({ id: 1, date: "2026-01-01", contributor_id: 1, direction: "IN", amount_local: 100, fx_to_usd: 1, amount_usd: 100 }),
    mov({ id: 2, date: "2026-01-02", contributor_id: 4, direction: "OUT", category: "DEPTO", amount_local: 40, fx_to_usd: 1, amount_usd: 40, bank: "FRANCES" }),
  ]);
  assert.equal(summary.aportNet[1], 100);
  assert.equal(summary.balanceUsd[1], 60);
  assert.equal(summary.balanceUsd[4], 0);
  assert.equal(summary.totalGastosDeptoUsd, 40);
  assert.equal(summary.totalGastosDeptoArs, 40);
  assert.equal(summary.bankBalances.FRANCES, -40);
});

test("transferencias y ajustes no cambian el fondo", () => {
  const summary = computeSummary(people, [
    mov({ id: 1, date: "2026-01-01", contributor_id: 4, direction: "IN", amount_local: 1000, fx_to_usd: 10, amount_usd: 100, bank: "GALICIA" }),
    mov({ id: 2, date: "2026-01-02", contributor_id: 4, direction: "OUT", amount_local: 300, fx_to_usd: 10, amount_usd: 30, movement_kind: "TRANSFER", bank: "GALICIA" }),
    mov({ id: 3, date: "2026-01-02", contributor_id: 4, direction: "IN", amount_local: 300, fx_to_usd: 10, amount_usd: 30, movement_kind: "TRANSFER", bank: "FRANCES" }),
    mov({ id: 4, date: "2026-01-03", contributor_id: 4, direction: "IN", amount_local: -20, fx_to_usd: 10, amount_usd: -2, movement_kind: "ADJUST", bank: "FRANCES" }),
  ]);
  assert.equal(summary.balanceUsd[4], 100);
  assert.equal(summary.totalGastosEmilse, 0);
  assert.equal(summary.bankBalances.GALICIA, 700);
  assert.equal(summary.bankBalances.FRANCES, 280);
});

test("usa el dólar guardado y no recalcula con el tipo de cambio", () => {
  const summary = computeSummary(people, [
    mov({ id: 1, date: "2026-01-01", contributor_id: 2, direction: "IN", amount_local: 1450, fx_to_usd: 1450, amount_usd: 2 }),
  ]);
  assert.equal(summary.balanceUsd[2], 2);
});

test("en el mismo día manda el id más bajo", () => {
  const summary = computeSummary(people, [
    mov({ id: 2, date: "2026-01-01", contributor_id: 4, direction: "IN", amount_local: 50, fx_to_usd: 1, amount_usd: 50 }),
    mov({ id: 1, date: "2026-01-01", contributor_id: 4, direction: "OUT", amount_local: 40, fx_to_usd: 1, amount_usd: 40 }),
  ]);
  assert.equal(summary.balanceUsd[4], 50);
  assert.equal(summary.usoEmilse.fromBrothers, 40);
});

test("un movimiento con fecha anterior cambia el reparto posterior", () => {
  const base = [
    mov({ id: 1, date: "2026-01-02", contributor_id: 4, direction: "IN", amount_local: 50, fx_to_usd: 1, amount_usd: 50 }),
    mov({ id: 2, date: "2026-01-02", contributor_id: 4, direction: "OUT", amount_local: 40, fx_to_usd: 1, amount_usd: 40 }),
  ];
  const before = computeSummary(people, base);
  const after = computeSummary(people, base.concat(
    mov({ id: 3, date: "2026-01-01", contributor_id: 4, direction: "OUT", amount_local: 30, fx_to_usd: 1, amount_usd: 30 })
  ));
  assert.equal(before.usoEmilse.fromBrothers, 0);
  assert.equal(before.balanceUsd[4], 10);
  assert.equal(after.usoEmilse.fromBrothers, 30);
  assert.equal(after.balanceUsd[4], 10);
  assert.equal(after.balanceUsd[1], -10);
});

test("un movement_kind vacío se trata como movimiento normal", () => {
  const summary = computeSummary(people, [
    mov({ id: 1, date: "2026-01-01", contributor_id: 3, direction: "IN", amount_local: 5, fx_to_usd: 1, amount_usd: 5, movement_kind: null }),
  ]);
  assert.equal(summary.balanceUsd[3], 5);
});

test("la explicación avisa cuando el gasto se reparte", () => {
  const before = computeSummary(people, [
    mov({ id: 1, date: "2026-01-01", contributor_id: 4, direction: "IN", amount_local: 10, fx_to_usd: 1, amount_usd: 10 }),
  ]);
  const added = mov({ id: 2, date: "2026-01-02", contributor_id: 4, direction: "OUT", amount_local: 40, fx_to_usd: 1, amount_usd: 40 });
  const after = computeSummary(people, before.movements.concat(added));
  const diff = diffBalances(before, after);
  const notes = explainImpact({
    tipo: "gasto-emilse",
    movementKind: "NORMAL",
    date: "2026-01-02",
  }, diff, "2026-01-03");
  assert.ok(notes.some((note) => note.includes("se reparte en partes iguales")));
  assert.ok(notes.some((note) => note.includes("anterior a hoy")));
});

test("el parser acepta pesos argentinos y rechaza valores inválidos", () => {
  assert.equal(parseAmount("1.500,50").value, 1500.5);
  assert.equal(parseAmount("1500.50").value, 1500.5);
  assert.equal(parseAmount("1500,5").value, 1500.5);
  assert.equal(parseAmount("-10").ok, false);
  assert.equal(parseAmount("1e2").ok, false);
  assert.equal(parseAmount("10.999").ok, false);
  assert.equal(parseAmount("Infinity").ok, false);
  assert.equal(parseFx("1450,123456").value, 1450.123456);
  assert.equal(parseFx("0").ok, false);
  assert.equal(isIsoDate("2024-02-29"), true);
  assert.equal(isIsoDate("2025-02-29"), false);
  assert.equal(isIsoDate("2026-13-01"), false);
});

test("ARS acumula importes originales y conserva el residual al agotarse USD", () => {
  const { snapshotSummary } = require("../src/accounting/summary");
  const { buildDashboard, buildPerson } = require("../src/accounting/present");
  const movements = [
    mov({ id: 1, date: "2026-01-01", contributor_id: 4, direction: "IN", amount_local: 100000, amount_usd: 100 }),
    mov({ id: 2, date: "2026-01-02", contributor_id: 4, direction: "IN", amount_local: 120000, amount_usd: 100 }),
  ];
  const before = computeSummary(people, movements);
  assert.equal(before.balanceUsd[4], 200);
  assert.equal(before.balanceArs[4], 220000);
  movements.push(mov({ id: 3, date: "2026-01-03", contributor_id: 4, direction: "OUT", amount_local: 180000, amount_usd: 300 }));
  const original = structuredClone(movements);
  const after = computeSummary(people, movements);
  assert.equal(after.balanceUsd[4], 0);
  assert.equal(after.balanceArs[4], 100000);
  for (const id of [1, 2, 3]) {
    assert.equal(after.balanceUsd[id], -100 / 3);
    assert.equal(after.balanceArs[id], -20000);
  }
  const parts = after.imputaciones.at(-1).parts;
  assert.equal(parts.reduce((sum, part) => sum + part.ars, 0), 180000);
  assert.equal(after.totalPozoArs, 40000);
  assert.equal(buildDashboard(after).fondoArs, 40000);
  assert.equal(buildPerson(after, people[3]).saldoArs, 100000);
  assert.equal(after.resumenHermanos[0].saldoPozoPesos, -20000);
  assert.deepEqual(snapshotSummary(after).balanceArs, after.balanceArs);
  assert.equal(snapshotSummary(after).totalPozoArs, 40000);
  const diff = diffBalances(before, after);
  assert.equal(diff.people[3].saldoArsDelta, -120000);
  assert.equal(diff.fondoArsDelta, -180000);
  assert.deepEqual(movements, original);
});

test("ARS respeta identificación, DEPTO y exclusión de transferencias y ajustes", () => {
  const contributors = people.map((person) => ({ ...person, id: person.id + 10 })).concat({ id: 99, name: "Otra" });
  const movements = [
    mov({ id: 1, date: "2026-01-01", contributor_id: 11, direction: "IN", amount_local: 100000, amount_usd: 100 }),
    mov({ id: 2, date: "2026-01-02", contributor_id: 14, direction: "OUT", category: "DEPTO", amount_local: 120000, amount_usd: 100 }),
    mov({ id: 3, date: "2026-01-03", contributor_id: 99, direction: "IN", amount_local: 500, amount_usd: 1 }),
  ];
  const summary = computeSummary(contributors, movements);
  assert.equal(summary.balanceArs[11], -20000);
  assert.equal(summary.balanceUsd[11], 0);
  assert.equal(summary.aportePesos[11], 100000);
  assert.equal(summary.balanceArs[14], 0);
  assert.equal(summary.balanceArs[99], 500);
  assert.equal(summary.totalPozoArs, -20000);
  const after = computeSummary(contributors, movements.concat(
    mov({ id: 4, date: "2026-01-04", contributor_id: 11, direction: "OUT", amount_local: 900, amount_usd: 1, movement_kind: "TRANSFER" }),
    mov({ id: 5, date: "2026-01-04", contributor_id: 11, direction: "IN", amount_local: 800, amount_usd: 1, movement_kind: "ADJUST" })
  ));
  assert.deepEqual(after.balanceArs, summary.balanceArs);
});
