"use strict";

const BANKS = [
  { id: "GALICIA", slug: "galicia", name: "Banco Galicia" },
  { id: "FRANCES", slug: "frances", name: "Banco Francés" },
  { id: "EFECTIVO", slug: "efectivo", name: "Efectivo" },
];

const BANK_IDS = new Set(BANKS.map((bank) => bank.id));
const CONTRIBUTOR_NAMES = ["Gerardo", "Néstor", "Leandro", "Emilse"];
const BROTHER_NAMES = ["Gerardo", "Néstor", "Leandro"];

const OPERATION_LABELS = {
  aporte: "Aporte",
  "gasto-emilse": "Gasto de Emilse",
  "gasto-depto": "Gasto del departamento",
  transferencia: "Transferencia",
  ajuste: "Ajuste bancario",
};

function bankById(id) {
  const key = String(id || "").toUpperCase();
  return BANKS.find((bank) => bank.id === key) || null;
}

function bankBySlug(slug) {
  return BANKS.find((bank) => bank.slug === String(slug || "").toLowerCase()) || null;
}

function bankName(id) {
  const known = bankById(id);
  return known ? known.name : (id ? String(id) : "Sin banco");
}

module.exports = {
  BANKS,
  BANK_IDS,
  CONTRIBUTOR_NAMES,
  BROTHER_NAMES,
  OPERATION_LABELS,
  bankById,
  bankBySlug,
  bankName,
};
