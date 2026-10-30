"use strict";

const { transferBase } = require("../domain/transfers");

const PAGE_SIZE = 20;

const SELECT = `
  SELECT m.*, c.name AS contributor_name
  FROM movements m
  JOIN contributors c ON c.id = m.contributor_id
`;

function tipoOf(row) {
  const kind = row.movement_kind || "NORMAL";
  if (kind === "TRANSFER") return "transferencia";
  if (kind === "ADJUST") return "ajuste";
  if (row.direction === "IN") return "aporte";
  if (row.category === "DEPTO") return "gasto-depto";
  return "gasto-emilse";
}

function personLabel(tipo, registeredName) {
  if (tipo === "transferencia" || tipo === "ajuste") return null;
  if (tipo === "gasto-emilse") return "Emilse";
  if (tipo === "gasto-depto") return "Gerardo";
  return registeredName || null;
}

function toLogical(rows) {
  if (!rows.length) return null;
  const kind = rows[0].movement_kind || "NORMAL";
  if (kind === "TRANSFER") {
    const outgoing = rows.find((row) => row.direction === "OUT") || null;
    const incoming = rows.find((row) => row.direction === "IN") || null;
    const primary = outgoing || incoming || rows[0];
    return {
      id: primary.id,
      ids: rows.map((row) => row.id).sort((a, b) => a - b),
      date: primary.date,
      movementKind: "TRANSFER",
      tipo: "transferencia",
      direction: null,
      category: null,
      registeredName: primary.contributor_name || null,
      personLabel: null,
      contributorId: primary.contributor_id,
      bank: null,
      bankFrom: outgoing ? outgoing.bank : null,
      bankTo: incoming ? incoming.bank : null,
      amountLocal: primary.amount_local,
      currency: primary.currency,
      amountUsd: null,
      storedUsd: primary.amount_usd,
      fx: primary.fx_to_usd,
      description: transferBase(primary.description),
      transferGroupId: primary.transfer_group_id || null,
      incomplete: !outgoing || !incoming,
      rows,
    };
  }

  const row = rows[0];
  const tipo = tipoOf(row);
  return {
    id: row.id,
    ids: [row.id],
    date: row.date,
    movementKind: kind,
    tipo,
    direction: row.direction,
    category: row.category,
    registeredName: row.contributor_name || null,
    personLabel: personLabel(tipo, row.contributor_name),
    contributorId: row.contributor_id,
    bank: row.bank,
    bankFrom: null,
    bankTo: null,
    amountLocal: row.amount_local,
    currency: row.currency,
    amountUsd: tipo === "aporte" || tipo.startsWith("gasto") ? row.amount_usd : null,
    storedUsd: row.amount_usd,
    fx: row.fx_to_usd,
    description: row.description || "",
    transferGroupId: row.transfer_group_id || null,
    incomplete: false,
    rows,
  };
}

function likeContains(value) {
  return `%${String(value).replace(/[!%_]/g, (char) => `!${char}`)}%`;
}

function buildWhere(filters) {
  const where = [];
  const params = {};
  if (filters.q) {
    where.push("IFNULL(m.description, '') LIKE @q ESCAPE '!'");
    params.q = likeContains(filters.q);
  }
  if (filters.desde) {
    where.push("m.date >= @desde");
    params.desde = filters.desde;
  }
  if (filters.hasta) {
    where.push("m.date <= @hasta");
    params.hasta = filters.hasta;
  }
  if (filters.persona) {
    where.push("m.contributor_id = @persona");
    params.persona = filters.persona;
  }
  if (filters.banco) {
    where.push("UPPER(IFNULL(m.bank, '')) = @banco");
    params.banco = filters.banco;
  }
  if (filters.categoria) {
    where.push("m.category = @categoria");
    params.categoria = filters.categoria;
  }
  if (filters.tipo === "aporte") where.push("IFNULL(m.movement_kind, 'NORMAL') = 'NORMAL' AND m.direction = 'IN'");
  if (filters.tipo === "gasto") where.push("IFNULL(m.movement_kind, 'NORMAL') = 'NORMAL' AND m.direction = 'OUT'");
  if (filters.tipo === "gasto-emilse") where.push("IFNULL(m.movement_kind, 'NORMAL') = 'NORMAL' AND m.direction = 'OUT' AND m.category = 'EMILSE'");
  if (filters.tipo === "gasto-depto") where.push("IFNULL(m.movement_kind, 'NORMAL') = 'NORMAL' AND m.direction = 'OUT' AND m.category = 'DEPTO'");
  if (filters.tipo === "transferencia") where.push("m.movement_kind = 'TRANSFER'");
  if (filters.tipo === "ajuste") where.push("m.movement_kind = 'ADJUST'");
  return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", params };
}

function listAllMovements(db) {
  return db.prepare(`${SELECT} ORDER BY m.date ASC, m.id ASC`).all();
}

function loadKey(db, key) {
  if (key.startsWith("row-")) {
    return db.prepare(`${SELECT} WHERE m.id = ?`).all(Number(key.slice(4)));
  }
  return db.prepare(`${SELECT} WHERE m.transfer_group_id = ? ORDER BY m.id`).all(key);
}

function listMovements(db, filters, page = 1, pageSize = PAGE_SIZE) {
  const { sql, params } = buildWhere(filters);
  const keyExpr = "COALESCE(NULLIF(m.transfer_group_id, ''), 'row-' || m.id)";
  const total = db.prepare(`
    SELECT COUNT(*) AS total FROM (
      SELECT ${keyExpr} AS logical_key
      FROM movements m
      ${sql}
      GROUP BY logical_key
    )
  `).get(params).total;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(page, 1), pages);
  const keys = db.prepare(`
    SELECT ${keyExpr} AS logical_key,
           MIN(m.date) AS date,
           MIN(m.id) AS sort_id
    FROM movements m
    ${sql}
    GROUP BY logical_key
    ORDER BY date DESC, sort_id DESC
    LIMIT @limit OFFSET @offset
  `).all({ ...params, limit: pageSize, offset: (safePage - 1) * pageSize });

  return {
    items: keys.map((key) => toLogical(loadKey(db, key.logical_key))).filter(Boolean),
    total,
    page: safePage,
    pages,
    pageSize,
  };
}

function findLogicalById(db, id) {
  const row = db.prepare("SELECT id, transfer_group_id, movement_kind FROM movements WHERE id = ?").get(id);
  if (!row) return null;
  if (row.movement_kind === "TRANSFER" && row.transfer_group_id) {
    return toLogical(loadKey(db, row.transfer_group_id));
  }
  return toLogical(loadKey(db, `row-${row.id}`));
}

function listUnlinkedTransfers(db) {
  return db.prepare(`
    ${SELECT}
    WHERE m.movement_kind = 'TRANSFER'
      AND (m.transfer_group_id IS NULL OR m.transfer_group_id = '')
    ORDER BY m.date, m.id
  `).all();
}

function latestFx(db, date) {
  return db.prepare(`
    SELECT fx_to_usd AS fx, date
    FROM movements
    WHERE IFNULL(movement_kind, 'NORMAL') = 'NORMAL' AND fx_to_usd > 0 AND date <= ?
    ORDER BY date DESC, id DESC
    LIMIT 1
  `).get(date || "9999-12-31") || null;
}

function nextMovementId(db) {
  const maxRow = db.prepare("SELECT COALESCE(MAX(id), 0) AS n FROM movements").get();
  const seqRow = db.prepare("SELECT seq AS n FROM sqlite_sequence WHERE name = 'movements'").get();
  return Math.max(maxRow.n || 0, seqRow?.n || 0) + 1;
}

function bankCounts(db, bank) {
  return db.prepare(`
    SELECT movement_kind, direction, COUNT(*) AS count
    FROM movements
    WHERE UPPER(IFNULL(bank, '')) = ?
    GROUP BY movement_kind, direction
  `).all(bank);
}

module.exports = {
  PAGE_SIZE,
  listAllMovements,
  listMovements,
  findLogicalById,
  listUnlinkedTransfers,
  latestFx,
  nextMovementId,
  bankCounts,
  toLogical,
};
