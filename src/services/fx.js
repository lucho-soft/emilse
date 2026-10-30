"use strict";

async function readJson(fetchImpl, url) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(4000) });
  if (!response.ok) return null;
  return response.json();
}

function asQuote(data, { latest = false } = {}) {
  const quote = Array.isArray(data) ? data[latest ? data.length - 1 : 0] : data;
  if (!quote || typeof quote.venta !== "number" || !Number.isFinite(quote.venta) || quote.venta <= 0) {
    return null;
  }
  return {
    venta: quote.venta,
    fecha: typeof quote.fecha === "string" ? quote.fecha : null,
  };
}

async function suggestOfficialRate(date, fetchImpl, baseUrl) {
  const base = baseUrl || "https://api.argentinadatos.com/v1/cotizaciones/dolares/oficial";
  const [year, month, day] = date.split("-");
  try {
    const exact = asQuote(await readJson(fetchImpl, `${base}/${year}/${month}/${day}`));
    if (exact) return { ok: true, venta: exact.venta, fecha: exact.fecha || date, aproximada: false };
    const last = asQuote(await readJson(fetchImpl, base), { latest: true });
    if (!last) throw new Error("sin cotización");
    return { ok: true, venta: last.venta, fecha: last.fecha, aproximada: true };
  } catch (err) {
    return {
      ok: false,
      message: "No se pudo consultar la cotización. Podés ingresarla a mano.",
    };
  }
}

module.exports = { suggestOfficialRate };
