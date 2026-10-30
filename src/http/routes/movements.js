"use strict";

const crypto = require("crypto");
const { AppError } = require("../../errors");
const { safeEqual } = require("../../auth/passwords");
const { saveSession, readSession } = require("../../auth/sessions");
const { validateMovement } = require("../../validation/movement");
const { parseFilters } = require("../../validation/filters");
const { todayISO, isIsoDate } = require("../../util/dates");
const { listContributors } = require("../../repositories/contributors");
const { listMovements, findLogicalById, latestFx } = require("../../repositories/movements");
const { previewMovement, deleteMovement, insertRows, withContributor } = require("../../services/movements");
const { loadSummary } = require("../../services/ledger");
const { computeSummary } = require("../../accounting/summary");
const { diffBalances, explainImpact } = require("../../accounting/banks");
const { suggestOfficialRate } = require("../../services/fx");
const {
  renderMovementList, renderMovementForm, renderConfirm, renderDetail, renderDelete, renderNoPending,
} = require("../../views/movementsView");
const { asyncRoute, sendHtml, assertCsrf, parseId } = require("../helpers");

const SAVED = {
  aporte: "El aporte quedó guardado.",
  "gasto-emilse": "El gasto quedó guardado.",
  "gasto-depto": "El gasto del departamento quedó guardado.",
  transferencia: "La transferencia quedó guardada.",
  ajuste: "El ajuste quedó guardado.",
};

function formValuesFromDraft(draft) {
  return {
    date: draft.date,
    contributor_id: draft.contributorId ? String(draft.contributorId) : "",
    bank: draft.bank || "",
    bank_from: draft.bankFrom || "",
    bank_to: draft.bankTo || "",
    amount_local: String(draft.amountLocal),
    fx_to_usd: draft.movementKind === "NORMAL" ? String(draft.fx) : "",
    description: draft.userDescription || "",
    sentido: draft.sentido || (draft.direction === "OUT" ? "bajar" : "subir"),
  };
}

function registerMovements(app, ctx) {
  app.get("/movimientos", (req, res) => {
    const parsed = parseFilters(req.query);
    const result = listMovements(ctx.db, parsed.filters, parsed.page);
    sendHtml(res, parsed.errors.length ? 400 : 200, renderMovementList({
      result,
      people: listContributors(ctx.db),
      raw: parsed.raw,
      errors: parsed.errors,
      flash: req.flash,
      csrf: req.session.data.csrf,
    }));
  });

  app.get("/movimientos/nuevo", (req, res) => {
    const tipo = typeof req.query.tipo === "string" ? req.query.tipo : "";
    const pending = req.session.data.pending;
    const values = req.query.editar === "1" && pending && pending.draft && pending.draft.tipo === tipo
      ? formValuesFromDraft(pending.draft)
      : { date: todayISO(ctx.config.timeZone) };
    sendHtml(res, 200, renderMovementForm({
      tipo,
      values,
      errors: [],
      fields: {},
      people: listContributors(ctx.db),
      fxHint: latestFx(ctx.db, values.date || todayISO(ctx.config.timeZone)),
      flash: req.flash,
      csrf: req.session.data.csrf,
    }));
  });

  app.post("/movimientos/revisar", (req, res) => {
    assertCsrf(req);
    const result = validateMovement(req.body);
    if (!result.ok) {
      return sendHtml(res, 400, renderMovementForm({
        tipo: result.values.tipo,
        values: result.values,
        errors: result.errors,
        fields: result.fields,
        people: listContributors(ctx.db),
        fxHint: latestFx(ctx.db, result.values.date || todayISO(ctx.config.timeZone)),
        flash: req.flash,
        csrf: req.session.data.csrf,
      }));
    }
    const preview = previewMovement(ctx.db, result.draft);
    req.session.data.pending = { token: crypto.randomBytes(32).toString("hex"), draft: preview.draft };
    saveSession(ctx.db, req.session, ctx.config);
    res.redirect(303, "/movimientos/confirmar");
  });

  app.get("/movimientos/confirmar", (req, res) => {
    const pending = req.session.data.pending;
    if (!pending || !pending.draft) {
      return sendHtml(res, 200, renderNoPending(req.flash, req.session.data.csrf));
    }
    const preview = previewMovement(ctx.db, pending.draft);
    sendHtml(res, 200, renderConfirm({
      draft: preview.draft,
      diff: preview.diff,
      notes: explainImpact(preview.draft, preview.diff, todayISO(ctx.config.timeZone)),
      people: listContributors(ctx.db),
      token: pending.token,
      flash: req.flash,
      csrf: req.session.data.csrf,
    }));
  });

  app.post("/movimientos/confirmar", (req, res) => {
    assertCsrf(req);
    const token = typeof req.body.token === "string" ? req.body.token : "";
    const ids = ctx.db.transaction(() => {
      const fresh = readSession(ctx.db, req.session.id);
      if (!fresh || !fresh.data.pending || !safeEqual(token, fresh.data.pending.token)) {
        throw new AppError(409, "Este movimiento ya fue confirmado o ya no está pendiente.");
      }
      const draft = fresh.data.pending.draft;
      const created = insertRows(ctx.db, withContributor(ctx.db, draft));
      fresh.data.pending = null;
      fresh.data.flash = { type: "ok", text: SAVED[draft.tipo] || "El movimiento quedó guardado." };
      saveSession(ctx.db, fresh, ctx.config);
      req.session = fresh;
      return created;
    })();
    res.redirect(303, `/movimientos/${ids[0]}`);
  });

  app.get("/cotizacion", asyncRoute(async (req, res) => {
    const fecha = typeof req.query.fecha === "string" ? req.query.fecha : "";
    if (!isIsoDate(fecha)) {
      return res.status(400).json({ ok: false, message: "La fecha no es válida." });
    }
    const guardadoRow = latestFx(ctx.db, fecha);
    const quote = await suggestOfficialRate(fecha, ctx.fetch || fetch, ctx.config.fxBaseUrl);
    res.set("Cache-Control", "no-store");
    res.json({
      ...quote,
      guardado: guardadoRow ? { fx: guardadoRow.fx, fecha: guardadoRow.date } : null,
    });
  }));

  app.get("/movimientos/:id", (req, res) => {
    const item = findLogicalById(ctx.db, parseId(req.params.id));
    if (!item) throw new AppError(404, "No encontramos ese movimiento.");
    const summary = loadSummary(ctx.db);
    sendHtml(res, 200, renderDetail({
      item,
      imputation: summary.imputaciones.find((entry) => entry.movementId === item.id) || null,
      people: summary.contributors,
      flash: req.flash,
      csrf: req.session.data.csrf,
      today: todayISO(ctx.config.timeZone),
    }));
  });

  app.get("/movimientos/:id/eliminar", (req, res) => {
    const item = findLogicalById(ctx.db, parseId(req.params.id));
    if (!item) throw new AppError(404, "No encontramos ese movimiento.");
    if (item.movementKind === "TRANSFER" && !item.transferGroupId) {
      throw new AppError(409, "Esta transferencia antigua no tiene un vínculo seguro. No se puede borrar una sola parte.");
    }
    const summary = loadSummary(ctx.db);
    const after = computeSummary(summary.contributors, summary.movements.filter((movement) => !item.ids.includes(movement.id)));
    sendHtml(res, 200, renderDelete({
      item,
      diff: diffBalances(summary, after),
      flash: req.flash,
      csrf: req.session.data.csrf,
    }));
  });

  app.post("/movimientos/:id/eliminar", (req, res) => {
    assertCsrf(req);
    const id = parseId(req.params.id);
    if (!id) throw new AppError(404, "No encontramos ese movimiento.");
    const result = deleteMovement(ctx.db, id);
    req.session.data.flash = {
      type: "ok",
      text: result.transfer ? "La transferencia quedó eliminada." : "El movimiento quedó eliminado.",
    };
    saveSession(ctx.db, req.session, ctx.config);
    res.redirect(303, "/movimientos");
  });
}

module.exports = { registerMovements };
