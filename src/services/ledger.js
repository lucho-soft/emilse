"use strict";

const { computeSummary } = require("../accounting/summary");
const { listContributors } = require("../repositories/contributors");
const { listAllMovements } = require("../repositories/movements");

function loadSummary(db) {
  return computeSummary(listContributors(db), listAllMovements(db));
}

module.exports = { loadSummary };
