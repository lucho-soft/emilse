"use strict";

class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "AppError";
    this.status = status;
  }
}

class RestoreError extends AppError {
  constructor(message, options = {}) {
    super(options.status || 400, message);
    this.name = "RestoreError";
    this.recovered = Boolean(options.recovered);
    this.db = options.db || null;
  }
}

module.exports = { AppError, RestoreError };
