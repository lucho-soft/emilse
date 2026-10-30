"use strict";

const { BANK_IDS } = require("../domain/constants");
const { isIsoDate } = require("../util/dates");
const { parseAmount, parseFx } = require("./money");

const TYPES = new Set(["aporte", "gasto-emilse", "gasto-depto", "transferencia", "ajuste"]);

function text(value) {
  return typeof value === "string" ? value : "";
}

function validateMovement(body) {
  const values = {
    tipo: text(body.tipo),
    date: text(body.date).trim(),
    contributor_id: text(body.contributor_id).trim(),
    bank: text(body.bank).trim().toUpperCase(),
    bank_from: text(body.bank_from).trim().toUpperCase(),
    bank_to: text(body.bank_to).trim().toUpperCase(),
    amount_local: text(body.amount_local).trim(),
    currency: text(body.currency).trim().toUpperCase() || "ARS",
    fx_to_usd: text(body.fx_to_usd).trim(),
    description: text(body.description).trim(),
    sentido: text(body.sentido).trim(),
  };
  const errors = [];
  const fields = {};

  if (!TYPES.has(values.tipo)) {
    errors.push("Elegí qué tipo de movimiento querés cargar.");
    fields.tipo = true;
  }
  if (!isIsoDate(values.date)) {
    errors.push("La fecha no es válida.");
    fields.date = true;
  }
  if (values.currency !== "ARS") {
    errors.push("Los movimientos nuevos se cargan en pesos (ARS).");
    fields.currency = true;
  }
  if (values.description.length > 500) {
    errors.push("La descripción puede tener hasta 500 caracteres.");
    fields.description = true;
  }

  const amount = parseAmount(values.amount_local);
  if (!amount.ok) {
    errors.push("El monto tiene que ser mayor a cero. Usá hasta dos decimales.");
    fields.amount_local = true;
  }

  const needsFx = values.tipo === "aporte" || values.tipo === "gasto-emilse" || values.tipo === "gasto-depto";
  let fx = null;
  if (needsFx) {
    fx = parseFx(values.fx_to_usd);
    if (!fx.ok) {
      errors.push("El tipo de cambio tiene que ser mayor a cero.");
      fields.fx_to_usd = true;
    }
  }

  let contributorId = null;
  if (values.tipo === "aporte") {
    if (!/^\d+$/.test(values.contributor_id)) {
      errors.push("Elegí quién hace el aporte.");
      fields.contributor_id = true;
    } else {
      contributorId = Number(values.contributor_id);
    }
    if (!BANK_IDS.has(values.bank)) {
      errors.push("Elegí en qué cuenta entra el aporte.");
      fields.bank = true;
    }
  }

  if (values.tipo === "gasto-emilse" || values.tipo === "gasto-depto") {
    if (!BANK_IDS.has(values.bank)) {
      errors.push("Elegí de qué cuenta sale el gasto.");
      fields.bank = true;
    }
  }

  if (values.tipo === "transferencia") {
    if (!BANK_IDS.has(values.bank_from) || !BANK_IDS.has(values.bank_to)) {
      errors.push("Elegí la cuenta de origen y la cuenta de destino.");
      fields.bank_from = true;
      fields.bank_to = true;
    } else if (values.bank_from === values.bank_to) {
      errors.push("La cuenta de origen y la de destino tienen que ser distintas.");
      fields.bank_to = true;
    }
  }

  if (values.tipo === "ajuste") {
    if (!BANK_IDS.has(values.bank)) {
      errors.push("Elegí la cuenta que querés corregir.");
      fields.bank = true;
    }
    if (values.sentido !== "subir" && values.sentido !== "bajar") {
      errors.push("Indicá si el saldo del banco sube o baja.");
      fields.sentido = true;
    }
  }

  if (errors.length || !TYPES.has(values.tipo) || !amount.ok) {
    return { ok: false, errors, fields, values };
  }
  if (needsFx && !fx.ok) return { ok: false, errors, fields, values };

  const kindByType = {
    aporte: "NORMAL",
    "gasto-emilse": "NORMAL",
    "gasto-depto": "NORMAL",
    transferencia: "TRANSFER",
    ajuste: "ADJUST",
  };
  const category = values.tipo === "gasto-depto" ? "DEPTO" : "EMILSE";
  let direction = "IN";
  if (values.tipo === "gasto-emilse" || values.tipo === "gasto-depto") direction = "OUT";
  if (values.tipo === "ajuste") direction = values.sentido === "bajar" ? "OUT" : "IN";
  if (values.tipo === "transferencia") direction = null;

  const movementKind = kindByType[values.tipo];
  const fxValue = needsFx ? fx.value : 1;
  const amountUsd = needsFx ? amount.value / fxValue : 0;

  return {
    ok: true,
    errors: [],
    fields: {},
    values,
    draft: {
      tipo: values.tipo,
      date: values.date,
      amountLocal: amount.value,
      currency: "ARS",
      fx: fxValue,
      amountUsd,
      userDescription: values.description,
      contributorId,
      category,
      direction,
      movementKind,
      bank: values.tipo === "transferencia" ? null : values.bank,
      bankFrom: values.tipo === "transferencia" ? values.bank_from : null,
      bankTo: values.tipo === "transferencia" ? values.bank_to : null,
      sentido: values.tipo === "ajuste" ? values.sentido : null,
    },
  };
}

module.exports = { validateMovement };
