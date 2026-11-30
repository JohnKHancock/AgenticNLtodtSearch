import assert from "node:assert/strict";
import test from "node:test";
import { canManageSession, canRead, canRunAgent } from "../src/permissions.js";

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
