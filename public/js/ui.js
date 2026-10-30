(function () {
  document.querySelectorAll("form[data-once]").forEach(function (form) {
    form.addEventListener("submit", function (event) {
      var button = form.querySelector("[type=submit]");
      if (!button) return;
      if (button.dataset.locked === "1") {
        event.preventDefault();
        return;
      }
      button.dataset.locked = "1";
      window.setTimeout(function () {
        button.disabled = true;
      }, 0);
    });
  });
})();
