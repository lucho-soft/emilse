"use strict";

const { escapeHtml } = require("./escape");
const { layout, csrfField } = require("./layout");
const { BANKS, bankName, OPERATION_LABELS } = require("../domain/constants");
const { formatAmount, formatDate, formatPrecise, formatSigned, meaningful, withQuery } = require("./format");
const { renderMovementBlocks, accountLabel, pill } = require("./movementList");

const TYPES = [
  { id: "aporte", title: "Aporte", text: "Dinero que entra al fondo familiar." },
  { id: "gasto-emilse", title: "Gasto de Emilse", text: "Un gasto que se imputa primero al saldo de Emilse." },
  { id: "gasto-depto", title: "Gasto del departamento", text: "Se descuenta del saldo disponible de Gerardo." },
  { id: "transferencia", title: "Transferencia", text: "Mueve dinero de una cuenta a otra. El fondo no cambia." },
  { id: "ajuste", title: "Ajuste bancario", text: "Corrige el saldo de una cuenta. El fondo no cambia." },
];

function bankOptions(selected) {
  return [`<option value="">Elegí una cuenta</option>`].concat(BANKS.map((bank) => (
    `<option value="${bank.id}"${bank.id === selected ? " selected" : ""}>${escapeHtml(bank.name)}</option>`
  ))).join("");
}

function personOptions(people, selected) {
  return [`<option value="">Elegí una persona</option>`].concat(people.map((person) => (
    `<option value="${person.id}"${String(person.id) === String(selected) ? " selected" : ""}>${escapeHtml(person.name)}</option>`
  ))).join("");
}

function invalid(fields, name) {
  return fields && fields[name] ? ` aria-invalid="true"` : "";
}

function renderMovementList({ result, people, raw, errors, flash, csrf }) {
  const query = {
    q: raw.q, desde: raw.desde, hasta: raw.hasta, persona: raw.persona,
    tipo: raw.tipo, categoria: raw.categoria, banco: raw.banco,
  };
  const pages = [];
  const start = Math.max(1, result.page - 2);
  const end = Math.min(result.pages, result.page + 2);
  for (let page = start; page <= end; page += 1) {
    const href = withQuery("/movimientos", { ...query, pagina: page === 1 ? "" : page });
    pages.push(`<a href="${escapeHtml(href)}"${page === result.page ? ` aria-current="page"` : ""}>${page}</a>`);
  }
  const body = `<div class="section-head">
      <div><h1>Movimientos</h1><p class="muted">${result.total} operaciones. Una transferencia se muestra una sola vez.</p></div>
      <a class="button" href="/movimientos/nuevo">Nuevo movimiento</a>
    </div>
    ${errors.length ? `<div class="flash flash-error" role="alert"><ul>${errors.map((error) => `<li>${escapeHtml(error)}</li>`).join("")}</ul></div>` : ""}
    <form class="filters" method="get" action="/movimientos">
      <div class="field"><label for="q">Buscar en la descripción</label><input id="q" name="q" value="${escapeHtml(raw.q)}" maxlength="200"></div>
      <div class="field"><label for="desde">Desde</label><input id="desde" name="desde" type="date" value="${escapeHtml(raw.desde)}"></div>
      <div class="field"><label for="hasta">Hasta</label><input id="hasta" name="hasta" type="date" value="${escapeHtml(raw.hasta)}"></div>
      <div class="field"><label for="persona">Registrado a nombre de</label><select id="persona" name="persona">${personOptions(people, raw.persona)}</select></div>
      <div class="field"><label for="tipo">Tipo</label><select id="tipo" name="tipo">
        <option value="">Todos</option>
        ${TYPES.map((type) => `<option value="${type.id}"${raw.tipo === type.id ? " selected" : ""}>${escapeHtml(type.title)}</option>`).join("")}
        <option value="gasto"${raw.tipo === "gasto" ? " selected" : ""}>Cualquier gasto</option>
      </select></div>
      <div class="field"><label for="categoria">Categoría interna</label><select id="categoria" name="categoria">
        <option value="">Todas</option>
        <option value="EMILSE"${raw.categoria === "EMILSE" ? " selected" : ""}>Emilse</option>
        <option value="DEPTO"${raw.categoria === "DEPTO" ? " selected" : ""}>Departamento</option>
      </select></div>
      <div class="field"><label for="banco">Cuenta</label><select id="banco" name="banco">${bankOptions(raw.banco)}</select></div>
      <button class="button" type="submit">Filtrar</button>
      <a class="button button-quiet" href="/movimientos">Limpiar</a>
    </form>
    ${renderMovementBlocks(result.items)}
    <nav class="pager" aria-label="Páginas">
      ${result.page > 1 ? `<a href="${escapeHtml(withQuery("/movimientos", { ...query, pagina: result.page - 1 }))}">Anterior</a>` : `<span>Anterior</span>`}
      ${pages.join("")}
      ${result.page < result.pages ? `<a href="${escapeHtml(withQuery("/movimientos", { ...query, pagina: result.page + 1 }))}">Siguiente</a>` : `<span>Siguiente</span>`}
    </nav>
    <p class="muted">Página ${result.page} de ${result.pages}. El orden muestra primero lo más reciente. El cálculo del fondo, en cambio, recorre desde el movimiento más antiguo.</p>`;
  return layout({ title: "Movimientos", active: "movimientos", body, flash, csrf });
}

function renderMovementForm({ tipo, values, errors, fields, people, fxHint, flash, csrf }) {
  const chosen = TYPES.find((type) => type.id === tipo);
  if (!chosen) {
    const body = `<h1>Nuevo movimiento</h1>
      <p class="lede">Elegí qué querés registrar. Después vas a ver solo los datos de esa operación.</p>
      ${errors && errors.length ? `<div class="flash flash-error" role="alert"><ul>${errors.map((error) => `<li>${escapeHtml(error)}</li>`).join("")}</ul></div>` : ""}
      <div class="choices">${TYPES.map((type) => `<a class="choice" href="/movimientos/nuevo?tipo=${type.id}"><strong>${escapeHtml(type.title)}</strong><span>${escapeHtml(type.text)}</span></a>`).join("")}</div>`;
    return layout({ title: "Nuevo movimiento", active: "nuevo", body, flash, csrf });
  }

  const value = values || {};
  const needsFx = tipo === "aporte" || tipo === "gasto-emilse" || tipo === "gasto-depto";
  const help = {
    aporte: "El aporte suma al historial de esa persona y también a su saldo disponible. Entra en la cuenta que elijas.",
    "gasto-emilse": "Se descuenta primero el saldo disponible de Emilse. Si no alcanza, el resto se reparte en partes iguales entre Gerardo, Néstor y Leandro.",
    "gasto-depto": "Se descuenta solo del saldo disponible de Gerardo. Sus aportes históricos no cambian.",
    transferencia: "Pasa el dinero de una cuenta a otra. No modifica aportes, gastos ni el saldo del fondo.",
    ajuste: "Corrige lo que figura en una cuenta. No modifica el fondo familiar.",
  }[tipo];

  const personField = tipo === "aporte" ? `<div class="field">
    <label for="contributor_id">¿Quién aporta?</label>
    <select id="contributor_id" name="contributor_id" required${invalid(fields, "contributor_id")}>${personOptions(people, value.contributor_id)}</select>
  </div>` : "";
  const singleBank = tipo !== "transferencia" ? `<div class="field">
    <label for="bank">${tipo === "aporte" ? "¿En qué cuenta entra?" : tipo === "ajuste" ? "¿Qué cuenta corregís?" : "¿De qué cuenta sale?"}</label>
    <select id="bank" name="bank" required${invalid(fields, "bank")}>${bankOptions(value.bank)}</select>
  </div>` : "";
  const transferBanks = tipo === "transferencia" ? `<div class="field">
      <label for="bank_from">Sale de</label>
      <select id="bank_from" name="bank_from" required${invalid(fields, "bank_from")}>${bankOptions(value.bank_from)}</select>
    </div>
    <div class="field">
      <label for="bank_to">Entra en</label>
      <select id="bank_to" name="bank_to" required${invalid(fields, "bank_to")}>${bankOptions(value.bank_to)}</select>
    </div>` : "";
  const sentido = tipo === "ajuste" ? `<fieldset class="field">
    <legend>¿Qué pasa con el saldo?</legend>
    <label class="check"><input type="radio" name="sentido" value="subir"${value.sentido !== "bajar" ? " checked" : ""}> El banco tiene más dinero</label>
    <label class="check"><input type="radio" name="sentido" value="bajar"${value.sentido === "bajar" ? " checked" : ""}> El banco tiene menos dinero</label>
  </fieldset>` : "";
  const fxField = needsFx ? `<div class="field">
    <label for="fx_to_usd">Tipo de cambio a dólares</label>
    <input id="fx_to_usd" name="fx_to_usd" inputmode="decimal" required value="${escapeHtml(value.fx_to_usd || "")}"${invalid(fields, "fx_to_usd")}>
    <p class="field-hint" data-fx-msg>${fxHint ? `Último tipo de cambio guardado: ${escapeHtml(formatPrecise(fxHint.fx))} del ${escapeHtml(formatDate(fxHint.date))}. Podés corregirlo.` : "Si la cotización no está disponible, escribila a mano."}</p>
  </div>
  <p class="usd-preview" data-usd-preview>Completá el monto y el tipo de cambio para ver los dólares.</p>` : "";

  const body = `<p><a href="/movimientos/nuevo">Cambiar tipo</a></p>
    <h1>${escapeHtml(chosen.title)}</h1>
    <p class="lede">${escapeHtml(help)}</p>
    ${errors && errors.length ? `<div id="errores-form" class="flash flash-error" role="alert"><ul>${errors.map((error) => `<li>${escapeHtml(error)}</li>`).join("")}</ul></div>` : ""}
    <form class="card form-grid" method="post" action="/movimientos/revisar" data-movement-form data-once>
      ${csrfField(csrf)}
      <input type="hidden" name="tipo" value="${escapeHtml(tipo)}">
      <input type="hidden" name="currency" value="ARS">
      <div class="field"><label for="date">Fecha</label><input id="date" name="date" type="date" required value="${escapeHtml(value.date || "")}"${invalid(fields, "date")}></div>
      ${personField}
      ${singleBank}
      ${transferBanks}
      ${sentido}
      <div class="field">
        <label for="amount_local">Monto en pesos</label>
        <input id="amount_local" name="amount_local" inputmode="decimal" required value="${escapeHtml(value.amount_local || "")}"${invalid(fields, "amount_local")}>
        <p class="field-hint">Ejemplo: 1500,50. Para miles: 1.500,50.</p>
      </div>
      ${fxField}
      <div class="field field-wide">
        <label for="description">Descripción <span class="muted">(opcional)</span></label>
        <textarea id="description" name="description" maxlength="500">${escapeHtml(value.description || "")}</textarea>
      </div>
      ${needsFx ? `<p class="muted field-wide">Si la fecha es anterior a otros movimientos, el fondo se vuelve a calcular en orden. Puede cambiar el reparto de los gastos posteriores.</p>` : `<p class="muted field-wide">La fecha queda registrada, pero esta operación no cambia el fondo familiar.</p>`}
      <button class="button" type="submit">Revisar antes de guardar</button>
    </form>`;
  return layout({
    title: chosen.title,
    active: "nuevo",
    body,
    flash,
    csrf,
    scripts: needsFx ? ["/js/form.js"] : [],
  });
}

function impactLists(diff) {
  const people = diff.people.filter((person) => meaningful(person.saldoArsDelta) || meaningful(person.saldoDelta) || meaningful(person.aporteDelta));
  const banks = diff.banks.filter((bank) => meaningful(bank.delta));
  const peopleHtml = people.length ? `<ul class="impact-list">${people.map((person) => `<li>
      <strong>${escapeHtml(person.name)}</strong>
      <span>Saldo ${escapeHtml(formatSigned(person.saldoArsDelta, "ARS"))}</span>
      <span class="muted">${escapeHtml(formatSigned(person.saldoDelta, "USD"))}</span>
      ${meaningful(person.aporteDelta) ? `<span>Aporte histórico ${escapeHtml(formatSigned(person.aporteDelta, "USD"))}</span>` : `<span class="muted">El aporte histórico no cambia</span>`}
    </li>`).join("")}</ul>` : `<p>Ningún saldo del fondo cambia.</p>`;
  const banksHtml = banks.length ? `<ul class="impact-list">${banks.map((bank) => `<li>
      <strong>${escapeHtml(bankName(bank.id))}</strong>
      <span>${escapeHtml(formatSigned(bank.delta, "ARS"))}</span>
    </li>`).join("")}</ul>` : `<p>Ningún saldo bancario cambia.</p>`;
  return { peopleHtml, banksHtml };
}

function renderConfirm({ draft, diff, notes, people, token, flash, csrf }) {
  const person = people.find((item) => item.id === draft.contributorId);
  const fecha = formatDate(draft.date);
  const monto = formatAmount(draft.amountLocal, "ARS");
  let sentence = "";
  if (draft.tipo === "aporte") sentence = `Aporte de ${person ? person.name : "una persona"} por ${monto} en ${bankName(draft.bank)}, con fecha ${fecha}.`;
  if (draft.tipo === "gasto-emilse") sentence = `Gasto de Emilse por ${monto} desde ${bankName(draft.bank)}, con fecha ${fecha}. Equivale a ${formatAmount(draft.amountUsd, "USD")}.`;
  if (draft.tipo === "gasto-depto") sentence = `Gasto del departamento por ${monto} desde ${bankName(draft.bank)}, con fecha ${fecha}. Equivale a ${formatAmount(draft.amountUsd, "USD")}.`;
  if (draft.tipo === "transferencia") sentence = `Transferencia de ${monto} desde ${bankName(draft.bankFrom)} hacia ${bankName(draft.bankTo)}, con fecha ${fecha}.`;
  if (draft.tipo === "ajuste") sentence = `Ajuste para ${draft.direction === "OUT" ? "bajar" : "subir"} ${monto} en ${bankName(draft.bank)}, con fecha ${fecha}.`;
  const { peopleHtml, banksHtml } = impactLists(diff);
  const body = `<h1>Revisá antes de guardar</h1>
    <p class="lede">${escapeHtml(sentence)}</p>
    ${draft.userDescription ? `<p>Descripción: ${escapeHtml(draft.userDescription)}</p>` : ""}
    ${draft.movementKind === "NORMAL" ? `<p>Dólares que se guardan: <strong>${escapeHtml(formatAmount(draft.amountUsd, "USD"))}</strong>. Se calculan como pesos ÷ tipo de cambio (${escapeHtml(formatPrecise(draft.fx))}) y no se vuelven a calcular después.</p>` : ""}
    <ul class="notes">${notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul>
    <section class="card"><h2>Fondo familiar</h2><p>Antes: ${escapeHtml(formatAmount(diff.fondoArsAntes, "ARS"))}. Después: <strong>${escapeHtml(formatAmount(diff.fondoArsDespues, "ARS"))}</strong>.</p><p class="muted">USD: ${escapeHtml(formatAmount(diff.fondoAntes, "USD"))} → ${escapeHtml(formatAmount(diff.fondoDespues, "USD"))}</p>${peopleHtml}</section>
    <section class="card"><h2>Cuentas</h2>${banksHtml}</section>
    <form method="post" action="/movimientos/confirmar" data-once>
      ${csrfField(csrf)}
      <input type="hidden" name="token" value="${escapeHtml(token)}">
      <button class="button" type="submit">Confirmar y guardar</button>
      <a class="button button-quiet" href="/movimientos/nuevo?tipo=${escapeHtml(draft.tipo)}&amp;editar=1">Volver a editar</a>
    </form>`;
  return layout({ title: "Confirmar movimiento", active: "nuevo", body, flash, csrf });
}

function renderDetail({ item, imputation, people, flash, csrf, today }) {
  const names = new Map(people.map((person) => [person.id, person.name]));
  const technical = item.rows.map((row) => `<li>Registro ${row.id}: ${escapeHtml(row.direction)} · ${escapeHtml(row.movement_kind || "NORMAL")} · ${escapeHtml(row.category)} · ${escapeHtml(bankName(row.bank))} · guardado ${escapeHtml(formatPrecise(row.amount_usd))} USD con tipo de cambio ${escapeHtml(formatPrecise(row.fx_to_usd))}</li>`).join("");
  let allocation = "";
  if (imputation) {
    allocation = `<section class="card"><h2>Cómo se imputó en el fondo</h2><ul>${imputation.parts.map((part) => `<li>${escapeHtml(names.get(part.contributorId) || "Persona")}: ${escapeHtml(formatAmount(part.ars, "ARS"))} <span class="muted">${escapeHtml(formatAmount(part.usd, "USD"))}</span></li>`).join("")}</ul>
      <p class="muted">${item.tipo === "gasto-depto" ? "Este gasto baja el saldo disponible de Gerardo. No resta sus aportes históricos." : item.tipo === "gasto-emilse" ? "Estos importes son el reparto del gasto, no pagos hechos directamente por cada persona." : "El aporte suma al historial y al saldo disponible."}</p></section>`;
  }
  const registered = (item.tipo === "gasto-emilse" || item.tipo === "gasto-depto") && item.registeredName
    ? `<p class="muted">Figura cargado a nombre de ${escapeHtml(item.registeredName)}. El reparto usa la regla del fondo, no ese nombre.</p>`
    : "";
  const body = `<p><a href="/movimientos">Volver a movimientos</a></p>
    <div class="section-head"><div><p class="eyebrow">${escapeHtml(formatDate(item.date))}</p><h1>${escapeHtml(OPERATION_LABELS[item.tipo] || "Movimiento")}</h1></div>${pill(item.tipo)}</div>
    <p class="hero-amount">${item.amountUsd == null ? escapeHtml(formatAmount(item.amountLocal, item.currency || "ARS")) : escapeHtml(formatAmount(item.amountUsd, "USD"))}</p>
    <p>${escapeHtml(accountLabel(item))}${item.personLabel ? ` · ${escapeHtml(item.personLabel)}` : ""}</p>
    ${item.amountUsd != null ? `<p class="muted">Monto original: ${escapeHtml(formatAmount(item.amountLocal, item.currency || "ARS"))}. Dólares guardados sin redondear: ${escapeHtml(formatPrecise(item.storedUsd))}.</p>` : `<p class="muted">Este movimiento no entra al fondo familiar.</p>`}
    ${item.description ? `<p>${escapeHtml(item.description)}</p>` : `<p class="muted">Sin descripción.</p>`}
    ${registered}
    ${allocation}
    <p class="muted">${item.tipo === "transferencia" || item.tipo === "ajuste" ? "Borrar esta operación no cambia el fondo." : "Los saldos del fondo se recalculan desde el movimiento más antiguo. Borrar este registro puede cambiar el reparto de los gastos posteriores."}${item.date < today ? " La fecha es anterior a hoy." : ""}</p>
    <p><a class="button button-danger" href="/movimientos/${item.id}/eliminar">Eliminar</a></p>
    <details><summary>Detalle técnico</summary><ul>${technical}</ul></details>`;
  return layout({ title: "Movimiento", active: "movimientos", body, flash, csrf });
}

function renderDelete({ item, diff, flash, csrf }) {
  const { peopleHtml, banksHtml } = impactLists(diff);
  const body = `<h1>Eliminar ${escapeHtml((OPERATION_LABELS[item.tipo] || "movimiento").toLowerCase())}</h1>
    <p class="lede">${escapeHtml(formatDate(item.date))} · ${escapeHtml(accountLabel(item))} · ${escapeHtml(formatAmount(item.amountLocal, item.currency || "ARS"))}</p>
    ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}
    <p>${item.tipo === "transferencia" ? "Se borran las dos partes de la transferencia. No se puede borrar una sola." : "Esta acción borra el movimiento y vuelve a calcular los saldos."}</p>
    ${item.movementKind === "NORMAL" ? `<p class="warning">Si hay gastos posteriores, su reparto puede cambiar.</p>` : `<p>El fondo familiar no cambia.</p>`}
    <section class="card"><h2>Fondo después de borrar</h2><p>Pasaría de ${escapeHtml(formatAmount(diff.fondoArsAntes, "ARS"))} a <strong>${escapeHtml(formatAmount(diff.fondoArsDespues, "ARS"))}</strong>.</p><p class="muted">USD: ${escapeHtml(formatAmount(diff.fondoAntes, "USD"))} → ${escapeHtml(formatAmount(diff.fondoDespues, "USD"))}</p>${peopleHtml}</section>
    <section class="card"><h2>Cuentas</h2>${banksHtml}</section>
    <form method="post" action="/movimientos/${item.id}/eliminar" data-once>
      ${csrfField(csrf)}
      <button class="button button-danger" type="submit">Sí, eliminar</button>
      <a class="button button-quiet" href="/movimientos/${item.id}">Cancelar</a>
    </form>`;
  return layout({ title: "Eliminar movimiento", active: "movimientos", body, flash, csrf });
}

function renderNoPending(flash, csrf) {
  const body = `<section class="card stack"><h1>No hay un movimiento para confirmar</h1><p>Volvé a cargarlo. No se guardó nada.</p><p><a class="button" href="/movimientos/nuevo">Nuevo movimiento</a></p></section>`;
  return layout({ title: "Confirmar", active: "nuevo", body, flash, csrf });
}

module.exports = {
  renderMovementList,
  renderMovementForm,
  renderConfirm,
  renderDetail,
  renderDelete,
  renderNoPending,
};
