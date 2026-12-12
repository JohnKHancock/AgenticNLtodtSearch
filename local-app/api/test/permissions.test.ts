import assert from "node:assert/strict";
import test from "node:test";
import { canManageSession, canRead, canRunAgent, isAdministrator } from "../src/permissions.js";

test("viewer can read but cannot invoke or manage", () => {
  assert.equal(canRead("viewer"), true);
  assert.equal(canRunAgent("viewer", true), false);
  assert.equal(canManageSession("viewer"), false);
});

test("collaborator invocation follows release flag", () => {
  assert.equal(canRunAgent("collaborator", false), false);
  assert.equal(canRunAgent("collaborator", true), true);
});

test("owner has full session permissions", () => {
  assert.equal(canRead("owner"), true);
  assert.equal(canRunAgent("owner", false), true);
  assert.equal(canManageSession("owner"), true);
});

test("only the admin role can access administration", () => {
  assert.equal(isAdministrator("admin"), true);
  assert.equal(isAdministrator("user"), false);
  assert.equal(isAdministrator("expert"), false);
  assert.equal(isAdministrator(undefined), false);
});
