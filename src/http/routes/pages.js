"use strict";

const { loadSummary } = require("../../services/ledger");
const { buildDashboard, buildPerson } = require("../../accounting/present");
const { listMovements } = require("../../repositories/movements");
const { findContributor } = require("../../repositories/contributors");
const { bankBySlug } = require("../../domain/constants");
const { renderDashboard } = require("../../views/dashboardView");
const { renderPerson } = require("../../views/personView");
const { renderBanks, renderBankDetail } = require("../../views/banksView");
const { bankCounts } = require("../../repositories/movements");
const { sendHtml, parseId } = require("../helpers");
const { AppError } = require("../../errors");

function registerPages(app, ctx) {
  app.get("/", (req, res) => {
    const summary = loadSummary(ctx.db);
    const recent = listMovements(ctx.db, {}, 1, 8);
    sendHtml(res, 200, renderDashboard({
      model: buildDashboard(summary),
      recent: recent.items,
      flash: req.flash,
      csrf: req.session.data.csrf,
    }));
  });

  app.get("/personas/:id", (req, res) => {
    const id = parseId(req.params.id);
    const person = id ? findContributor(ctx.db, id) : null;
    if (!person) throw new AppError(404, "No encontramos a esa persona.");
    const summary = loadSummary(ctx.db);
    sendHtml(res, 200, renderPerson({
      model: buildPerson(summary, person),
      flash: req.flash,
      csrf: req.session.data.csrf,
    }));
  });

  app.get("/bancos", (req, res) => {
    const summary = loadSummary(ctx.db);
    sendHtml(res, 200, renderBanks({
      model: buildDashboard(summary),
      flash: req.flash,
      csrf: req.session.data.csrf,
    }));
  });

  app.get("/bancos/:slug", (req, res) => {
    const bank = bankBySlug(req.params.slug);
    if (!bank) throw new AppError(404, "No encontramos esa cuenta.");
    const summary = loadSummary(ctx.db);
    const model = buildDashboard(summary);
    const recent = listMovements(ctx.db, { banco: bank.id }, 1, 12);
    sendHtml(res, 200, renderBankDetail({
      bank,
      balance: summary.bankBalances[bank.id] || 0,
      report: model.currencies,
      counts: bankCounts(ctx.db, bank.id),
      recent: recent.items,
      flash: req.flash,
      csrf: req.session.data.csrf,
    }));
  });
}

module.exports = { registerPages };
