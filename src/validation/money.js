"use strict";

function parseDecimal(raw, { maxDecimals, allowNegative = false } = {}) {
  if (typeof raw !== "string") return { ok: false };
  let source = raw.trim().replace(/\s+/g, "");
  if (!source || /e/i.test(source)) return { ok: false };

  let sign = 1;
  if (source.startsWith("-")) {
    if (!allowNegative) return { ok: false };
    sign = -1;
    source = source.slice(1);
  }
  if (!source || source.startsWith("+")) return { ok: false };

  if (source.includes(",") && source.includes(".")) {
    if (source.lastIndexOf(",") < source.lastIndexOf(".")) return { ok: false };
    source = source.replace(/\./g, "").replace(",", ".");
  } else if (source.includes(",")) {
    const pieces = source.split(",");
    if (pieces.length !== 2) return { ok: false };
    source = `${pieces[0].replace(/\./g, "")}.${pieces[1]}`;
  }

  if ((source.match(/\./g) || []).length > 1) return { ok: false };
  if (!/^\d+(\.\d+)?$/.test(source)) return { ok: false };
  const decimals = source.split(".")[1];
  if (decimals && decimals.length > maxDecimals) return { ok: false };

  const value = sign * Number(source);
  if (!Number.isFinite(value)) return { ok: false };
  return { ok: true, value };
}

function parseAmount(raw) {
  const parsed = parseDecimal(raw, { maxDecimals: 2 });
  if (!parsed.ok || parsed.value <= 0 || parsed.value > 1e12) return { ok: false };
  return parsed;
}

function parseFx(raw) {
  const parsed = parseDecimal(raw, { maxDecimals: 6 });
  if (!parsed.ok || parsed.value <= 0 || parsed.value > 1e7) return { ok: false };
  return parsed;
}

module.exports = { parseDecimal, parseAmount, parseFx };
