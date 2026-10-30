"use strict";

const { start } = require("./src/main");

if (require.main === module) {
  start().catch((err) => {
    console.error(JSON.stringify({
      time: new Date().toISOString(),
      level: "error",
      msg: "No se pudo iniciar la aplicación",
      error: err && err.message ? err.message : String(err),
    }));
    process.exit(1);
  });
}

module.exports = { start };
