"use strict";

const { BANK_IDS } = require("../domain/constants");
const { isIsoDate } = require("../util/dates");

const TIPOS = new Set(["aporte", "gasto", "gasto-emilse", "gasto-depto", "transferencia", "ajuste"]);

function parseFilters(query) {
  const source = query || {};
  const filters = {};
  const errors = [];
  const raw = {
    q: typeof source.q === "string" ? source.q.trim().slice(0, 200) : "",
    desde: typeof source.desde === "string" ? source.desde : "",
    hasta: typeof source.hasta === "string" ? source.hasta : "",
    persona: typeof source.persona === "string" ? source.persona : "",
    tipo: typeof source.tipo === "string" ? source.tipo : "",
    categoria: typeof source.categoria === "string" ? source.categoria : "",
    banco: typeof source.banco === "string" ? source.banco.toUpperCase() : "",
  };

  if (raw.q) filters.q = raw.q;
  if (raw.desde) {
    if (isIsoDate(raw.desde)) filters.desde = raw.desde;
    else errors.push("La fecha desde no es válida.");
  }
  if (raw.hasta) {
    if (isIsoDate(raw.hasta)) filters.hasta = raw.hasta;
    else errors.push("La fecha hasta no es válida.");
  }
  if (raw.persona) {
    if (/^\d+$/.test(raw.persona)) filters.persona = Number(raw.persona);
    else errors.push("La persona elegida no es válida.");
  }
  if (raw.tipo) {
    if (TIPOS.has(raw.tipo)) filters.tipo = raw.tipo;
    else errors.push("El tipo de movimiento no es válido.");
  }
  if (raw.categoria) {
    if (raw.categoria === "EMILSE" || raw.categoria === "DEPTO") filters.categoria = raw.categoria;
    else errors.push("La categoría no es válida.");
  }
  if (raw.banco) {
    if (BANK_IDS.has(raw.banco)) filters.banco = raw.banco;
    else errors.push("La cuenta elegida no es válida.");
  }

  let page = Number(source.pagina || 1);
  if (!Number.isInteger(page) || page < 1) page = 1;
  if (page > 100000) page = 100000;
  return { filters, errors, page, raw };
}

module.exports = { parseFilters };
