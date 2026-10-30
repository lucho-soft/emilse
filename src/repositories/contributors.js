"use strict";

function listContributors(db) {
  return db.prepare("SELECT id, name FROM contributors ORDER BY id").all();
}

function findContributor(db, id) {
  return db.prepare("SELECT id, name FROM contributors WHERE id = ?").get(id);
}

module.exports = { listContributors, findContributor };
