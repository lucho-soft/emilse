"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { openDatabase } = require("../src/db/connection");
const { createMovement, deleteMovement } = require("../src/services/movements");
const { loadSummary } = require("../src/services/ledger");
const { validateMovement } = require("../src/validation/movement");
const { listMovements } = require("../src/repositories/movements");

function transferDraft() {
  return {
    tipo: "transferencia",
    date: "2026-01-01",
    amountLocal: 100,
    currency: "ARS",
    fx: 1,
    amountUsd: 0,
    userDescription: "caja",
    contributorId: null,
    category: "EMILSE",
    direction: null,
    movementKind: "TRANSFER",
    bank: null,
    bankFrom: "GALICIA",
    bankTo: "FRANCES",
    sentido: null,
  };
}

async function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "familia-mov-"));
  const db = await openDatabase(path.join(dir, "test.db"), { safetyBackupDir: null });
  return {
    db,
    close() {
      if (!db.closed) db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("una transferencia se guarda entera o no se guarda", async () => {
  const fixture = await tempDb();
  fixture.db.exec(`
    CREATE TRIGGER boom BEFORE INSERT ON movements
    WHEN NEW.direction = 'IN' AND NEW.movement_kind = 'TRANSFER'
    BEGIN
      SELECT RAISE(ABORT, 'corte');
    END;
  `);
  assert.throws(() => createMovement(fixture.db, transferDraft()));
  assert.equal(fixture.db.prepare("SELECT COUNT(*) AS n FROM movements").get().n, 0);
  fixture.db.exec("DROP TRIGGER boom");

  const before = loadSummary(fixture.db).totalPozoUsd;
  const ids = createMovement(fixture.db, transferDraft());
  assert.equal(ids.length, 2);
  const rows = fixture.db.prepare("SELECT * FROM movements ORDER BY id").all();
  assert.equal(rows[0].transfer_group_id, rows[1].transfer_group_id);
  assert.ok(rows[0].transfer_group_id);
  assert.equal(loadSummary(fixture.db).totalPozoUsd, before);
  assert.equal(loadSummary(fixture.db).bankBalances.GALICIA, -100);
  assert.equal(loadSummary(fixture.db).bankBalances.FRANCES, 100);

  deleteMovement(fixture.db, ids[1]);
  assert.equal(fixture.db.prepare("SELECT COUNT(*) AS n FROM movements").get().n, 0);
  fixture.close();
});

test("no se puede borrar una pata suelta de una transferencia antigua", async () => {
  const fixture = await tempDb();
  const emilse = fixture.db.prepare("SELECT id FROM contributors WHERE name = 'Emilse'").get().id;
  const info = fixture.db.prepare(`
    INSERT INTO movements (
      date, contributor_id, direction, category, description,
      amount_local, currency, fx_to_usd, amount_usd, movement_kind, bank
    ) VALUES ('2026-01-01', ?, 'OUT', 'EMILSE', 'suelta', 10, 'ARS', 1, 0, 'TRANSFER', 'GALICIA')
  `).run(emilse);
  assert.throws(() => deleteMovement(fixture.db, info.lastInsertRowid), /vínculo seguro/);
  assert.equal(fixture.db.prepare("SELECT COUNT(*) AS n FROM movements").get().n, 1);
  fixture.close();
});

test("rechaza moneda, monto y tipo inválidos antes de escribir", async () => {
  const invalid = validateMovement({
    tipo: "aporte",
    date: "2026-02-31",
    contributor_id: "1",
    bank: "GALICIA",
    amount_local: "-5",
    currency: "USD",
    fx_to_usd: "0",
    description: "x",
  });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.length >= 3);
});

test("la búsqueda no interpreta el texto como SQL y la página es estable", async () => {
  const fixture = await tempDb();
  const gerardo = fixture.db.prepare("SELECT id FROM contributors WHERE name = 'Gerardo'").get().id;
  for (let index = 1; index <= 25; index += 1) {
    createMovement(fixture.db, {
      tipo: "aporte",
      date: "2026-03-01",
      amountLocal: 10,
      currency: "ARS",
      fx: 10,
      amountUsd: 1,
      userDescription: `marca-${index}`,
      contributorId: gerardo,
      category: "EMILSE",
      direction: "IN",
      movementKind: "NORMAL",
      bank: "EFECTIVO",
      bankFrom: null,
      bankTo: null,
      sentido: null,
    });
  }
  const page2 = listMovements(fixture.db, {}, 2, 20);
  assert.equal(page2.total, 25);
  assert.equal(page2.items.length, 5);
  assert.ok(page2.items.some((item) => item.description === "marca-1"));
  assert.equal(listMovements(fixture.db, { q: "%' OR 1=1 --" }, 1, 20).total, 0);
  assert.equal(listMovements(fixture.db, { q: "marca-7" }, 1, 20).total, 1);
  assert.equal(listMovements(fixture.db, { tipo: "transferencia" }, 1, 20).total, 0);
  fixture.close();
});
