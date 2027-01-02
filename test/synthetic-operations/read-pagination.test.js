import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeReadCursor,
  encodeReadCursor,
  paginateReadRows,
  parseReadPage
} from "../../src/synthetic-operations/read-pagination.js";

test("keeps legacy collection reads unpaginated when no pagination parameter is supplied", () => {
  assert.equal(parseReadPage(new URLSearchParams()), null);
});

test("uses a bounded default page size and accepts an opaque cursor", () => {
  const cursor = encodeReadCursor({ openedAt: "2027-01-02T10:00:00.000Z", encounterId: "00000000-0000-4000-8000-000000000001" });
  assert.deepEqual(parseReadPage(new URLSearchParams("cursor=" + cursor)), { limit: 50, cursor });
  assert.equal(parseReadPage(new URLSearchParams("limit=25")).limit, 25);
});

test("rejects malformed, repeated and out-of-range page parameters", () => {
  for (const query of ["limit=0", "limit=-1", "limit=1.5", "limit=101", "limit=abc", "cursor=", "cursor=not%20base64"]) {
    assert.throws(() => parseReadPage(new URLSearchParams(query)), error => error.status === 400);
  }
  assert.throws(() => parseReadPage(new URLSearchParams("limit=10&limit=20")), /no pueden repetirse/);
});

test("binds opaque cursors to the exact collection cursor schema", () => {
  const token = encodeReadCursor({ openedAt: "2027-01-02T10:00:00.000Z", encounterId: "00000000-0000-4000-8000-000000000001" });
  assert.equal(decodeReadCursor(token, ["openedAt", "encounterId"]).encounterId, "00000000-0000-4000-8000-000000000001");
  assert.throws(() => decodeReadCursor(token, ["bedId"]), error => error.code === "INVALID_PAGE_CURSOR");
});

test("returns only the requested page and emits a continuation cursor only when more rows exist", () => {
  const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const first = paginateReadRows(rows, 2, row => ({ id: row.id }));
  assert.deepEqual(first.items, [{ id: 1 }, { id: 2 }]);
  assert.equal(first.pagination.hasMore, true);
  assert.equal(decodeReadCursor(first.pagination.nextCursor, ["id"]).id, 2);
  const final = paginateReadRows(rows.slice(0, 2), 2, row => ({ id: row.id }));
  assert.equal(final.pagination.hasMore, false);
  assert.equal(final.pagination.nextCursor, null);
});
