(function () {
  var form = document.querySelector("[data-movement-form]");
  if (!form) return;
  var amount = form.querySelector("[name=amount_local]");
  var fx = form.querySelector("[name=fx_to_usd]");
  var date = form.querySelector("[name=date]");
  var preview = document.querySelector("[data-usd-preview]");
  var message = document.querySelector("[data-fx-msg]");
  if (!fx) return;

  function parseNum(value) {
    if (!value) return NaN;
    var source = String(value).trim().replace(/\s/g, "");
    if (source.indexOf(",") >= 0 && source.indexOf(".") >= 0) source = source.replace(/\./g, "").replace(",", ".");
    else if (source.indexOf(",") >= 0) source = source.replace(",", ".");
    var number = Number(source);
    return number;
  }

  function renderUsd() {
    if (!preview || !amount) return;
    var pesos = parseNum(amount.value);
    var rate = parseNum(fx.value);
    if (!(pesos > 0) || !(rate > 0)) {
      preview.textContent = "Completá el monto y el tipo de cambio para ver los dólares.";
      return;
    }
    preview.textContent = new Intl.NumberFormat("es-AR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(pesos / rate) + " USD";
  }

  function applyRate(value, text) {
    if (!fx.value || fx.dataset.touched !== "1") fx.value = String(value);
    if (message) message.textContent = text;
    renderUsd();
  }

  async function loadFx(force) {
    if (!date || !date.value) return;
    if (!force && fx.dataset.touched === "1") return;
    if (message) message.textContent = "Consultando la cotización…";
    try {
      var response = await fetch("/cotizacion?fecha=" + encodeURIComponent(date.value), {
        headers: { accept: "application/json" },
      });
      var data = await response.json();
      if (data.ok && typeof data.venta === "number") {
        var when = data.fecha ? " del " + data.fecha : "";
        applyRate(data.venta, data.aproximada
          ? "No había cotización para ese día. Se sugiere la última disponible" + when + ". Podés corregirla."
          : "Cotización oficial sugerida" + when + ". Podés corregirla.");
        return;
      }
      if (data.guardado && typeof data.guardado.fx === "number") {
        applyRate(data.guardado.fx, "No se pudo consultar la cotización. Se sugiere el último tipo de cambio guardado"
          + (data.guardado.fecha ? " (" + data.guardado.fecha + ")" : "") + ". Podés corregirlo.");
        return;
      }
      if (message) message.textContent = data.message || "No se pudo consultar la cotización. Podés ingresarla a mano.";
    } catch (err) {
      if (message) message.textContent = "No se pudo consultar la cotización. Podés ingresarla a mano.";
    }
  }

  fx.addEventListener("input", function () {
    fx.dataset.touched = "1";
    renderUsd();
  });
  if (amount) amount.addEventListener("input", renderUsd);
  if (date) date.addEventListener("change", function () { loadFx(true); });
  renderUsd();
  loadFx(false);
})();
