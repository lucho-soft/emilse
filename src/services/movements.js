"use strict";

const crypto = require("crypto");
const { AppError } = require("../errors");
const { bankName } = require("../domain/constants");
const { listContributors } = require("../repositories/contributors");
const { nextMovementId } = require("../repositories/movements");
const { loadSummary } = require("./ledger");
const { computeSummary } = require("../accounting/summary");
const { diffBalances } = require("../accounting/banks");

function withContributor(db, draft) {
  const people = listContributors(db);
  const byName = (name) => {
    const person = people.find((item) => item.name === name);
    if (!person) throw new AppError(500, `Falta ${name} en la base. No se puede guardar el movimiento.`);
    return person.id;
  };
  const next = { ...draft };
  if (next.tipo === "aporte") {
    if (!people.some((person) => person.id === next.contributorId)) {
      throw new AppError(400, "La persona que aporta no existe.");
    }
  } else if (next.tipo === "gasto-depto") {
    next.contributorId = byName("Gerardo");
  } else {
    next.contributorId = byName("Emilse");
  }
  return next;
}

function buildPreviewRows(draft, startId) {
  if (draft.movementKind === "TRANSFER") {
    const base = draft.userDescription || `Transferencia de ${bankName(draft.bankFrom)} a ${bankName(draft.bankTo)}`;
    return [
      previewRow(draft, startId, "OUT", draft.bankFrom, `${base} (origen)`),
      previewRow(draft, startId + 1, "IN", draft.bankTo, `${base} (destino)`),
    ];
  }
  return [previewRow(draft, startId, draft.direction, draft.bank, draft.userDescription || "")];
}

function previewRow(draft, id, direction, bank, description) {
  return {
    id,
    date: draft.date,
    contributor_id: draft.contributorId,
    direction,
    category: draft.category,
    description,
    amount_local: draft.amountLocal,
    currency: draft.currency,
    fx_to_usd: draft.fx,
    amount_usd: draft.amountUsd,
    movement_kind: draft.movementKind,
    bank,
  };
}

function insertRows(db, draft) {
  const statement = db.prepare(`
    INSERT INTO movements (
      date, contributor_id, direction, category, description,
      amount_local, currency, fx_to_usd, amount_usd, movement_kind, bank, transfer_group_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const group = draft.movementKind === "TRANSFER" ? crypto.randomUUID() : null;
  const rows = buildPreviewRows(draft, 0).map((row) => ({ ...row, transfer_group_id: group }));
  const ids = [];
  for (const row of rows) {
    const info = statement.run(
      row.date,
      row.contributor_id,
      row.direction,
      row.category,
      row.description,
      row.amount_local,
      row.currency,
      row.fx_to_usd,
      row.amount_usd,
      row.movement_kind,
      row.bank,
      row.transfer_group_id
    );
    ids.push(info.lastInsertRowid);
  }
  return ids;
}

function createMovement(db, draft) {
  const ready = withContributor(db, draft);
  return db.transaction(() => insertRows(db, ready))();
}

function previewMovement(db, draft) {
  const ready = withContributor(db, draft);
  const before = loadSummary(db);
  const rows = buildPreviewRows(ready, nextMovementId(db));
  const after = computeSummary(before.contributors, before.movements.concat(rows));
  return { draft: ready, diff: diffBalances(before, after), rows };
}

function deleteMovement(db, id) {
  return db.transaction(() => {
    const row = db.prepare("SELECT * FROM movements WHERE id = ?").get(id);
    if (!row) throw new AppError(404, "Ese movimiento no existe.");
    if ((row.movement_kind || "NORMAL") === "TRANSFER") {
      if (!row.transfer_group_id) {
        throw new AppError(409, "Esta transferencia antigua no tiene un vínculo seguro. No se puede borrar una sola parte.");
      }
      const info = db.prepare("DELETE FROM movements WHERE transfer_group_id = ?").run(row.transfer_group_id);
      return { deleted: info.changes, transfer: true };
    }
    const info = db.prepare("DELETE FROM movements WHERE id = ?").run(id);
    return { deleted: info.changes, transfer: false };
  })();
}

module.exports = {
  withContributor,
  createMovement,
  previewMovement,
  deleteMovement,
  insertRows,
};
