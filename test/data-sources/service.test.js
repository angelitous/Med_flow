import test from "node:test";
import assert from "node:assert/strict";
import { runDataSourceCommand } from "../../scripts/data-source-connect.js";

test("data-source CLI exports a testable command entry point", async () => {
  await assert.doesNotReject(runDataSourceCommand(["help"]));
});
