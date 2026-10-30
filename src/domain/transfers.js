"use strict";

function transferBase(description) {
  return String(description || "").replace(/\s*\((origen|destino)\)\s*$/i, "").trim();
}

module.exports = { transferBase };
