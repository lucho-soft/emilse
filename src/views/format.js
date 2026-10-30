"use strict";

const amountFormatter = new Intl.NumberFormat("es-AR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatAmount(value, currency) {
  const number = Object.is(value, -0) ? 0 : Number(value);
  if (!Number.isFinite(number)) return `— ${currency}`;
  return `${amountFormatter.format(number)} ${currency}`;
}

function formatSigned(value, currency) {
  if (!Number.isFinite(value) || Math.abs(value) < 1e-8) return formatAmount(0, currency);
  const sign = value > 0 ? "+" : "−";
  return `${sign}${formatAmount(Math.abs(value), currency)}`;
}

function formatPrecise(value) {
  if (!Number.isFinite(value)) return "";
  return new Intl.NumberFormat("es-AR", { maximumFractionDigits: 8 }).format(value);
}

function formatDate(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso ? String(iso) : "";
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function formatMonth(ym) {
  if (!/^\d{4}-\d{2}$/.test(ym)) return String(ym || "");
  const [year, month] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("es-AR", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1))).replace(".", "");
}

function moneyClass(value) {
  if (value > 1e-8) return "money positive";
  if (value < -1e-8) return "money negative";
  return "money";
}

function pctClass(value, max) {
  if (!(max > 0) || !(value > 0)) return "pct-0";
  const step = Math.round((value / max) * 20) * 5;
  return `pct-${Math.max(0, Math.min(100, step))}`;
}

function meaningful(value) {
  return Number.isFinite(value) && Math.abs(value) >= 1e-8;
}

function withQuery(pathname, query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `${pathname}?${text}` : pathname;
}

module.exports = {
  formatAmount,
  formatSigned,
  formatPrecise,
  formatDate,
  formatMonth,
  moneyClass,
  pctClass,
  meaningful,
  withQuery,
};
