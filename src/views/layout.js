"use strict";

const { escapeHtml } = require("./escape");

const NAV = [
  { href: "/", id: "resumen", label: "Resumen", short: "Inicio" },
  { href: "/movimientos", id: "movimientos", label: "Movimientos", short: "Movim." },
  { href: "/movimientos/nuevo", id: "nuevo", label: "Nuevo movimiento", short: "Nuevo" },
  { href: "/bancos", id: "bancos", label: "Bancos", short: "Bancos" },
  { href: "/administracion", id: "admin", label: "Administración", short: "Admin" },
];

function csrfField(token) {
  return `<input type="hidden" name="csrf" value="${escapeHtml(token)}">`;
}

function renderNav(active, variant) {
  return NAV.map((item) => {
    const current = item.id === active ? ` aria-current="page"` : "";
    const label = variant === "short" ? item.short : item.label;
    return `<a href="${item.href}"${current}>${label}</a>`;
  }).join("");
}

function layout({ title, active, body, flash, csrf, scripts = [] }) {
  const flashHtml = flash
    ? `<div class="flash flash-${escapeHtml(flash.type || "ok")}" role="status">${escapeHtml(flash.text)}</div>`
    : "";
  const scriptTags = ["/js/ui.js", ...scripts]
    .map((src) => `<script src="${escapeHtml(src)}" defer></script>`)
    .join("");
  return `<!DOCTYPE html>
<html lang="es-AR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${escapeHtml(title)} · Cuentas de la familia</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/css/app.css">
</head>
<body>
  <a class="skip" href="#contenido">Ir al contenido</a>
  <header class="topbar">
    <a class="brand" href="/">Cuentas de la familia</a>
    <nav class="top-links" aria-label="Secciones">${renderNav(active, "full")}</nav>
    <form method="post" action="/salir" class="logout-form">${csrfField(csrf)}<button type="submit" class="button button-quiet">Salir</button></form>
  </header>
  <main id="contenido" class="wrap">
    ${flashHtml}
    ${body}
  </main>
  <nav class="bottom-nav" aria-label="Secciones">${renderNav(active, "short")}</nav>
  ${scriptTags}
</body>
</html>`;
}

function simplePage({ title, body }) {
  return `<!DOCTYPE html>
<html lang="es-AR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${escapeHtml(title)}</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/css/app.css">
</head>
<body>
  <main id="contenido" class="wrap narrow">
    ${body}
  </main>
</body>
</html>`;
}

function renderStatus({ title, message, detail, action }) {
  return simplePage({
    title,
    body: `<section class="card stack">
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(message)}</p>
      ${detail ? `<p class="muted">${escapeHtml(detail)}</p>` : ""}
      ${action || `<p><a class="button" href="/ingresar">Ingresar</a></p>`}
    </section>`,
  });
}

module.exports = { layout, simplePage, renderStatus, csrfField };
