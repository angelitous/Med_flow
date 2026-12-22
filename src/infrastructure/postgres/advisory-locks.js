const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const LOCK_FUNCTIONS = Object.freeze({
  shared: "pg_advisory_xact_lock_shared",
  exclusive: "pg_advisory_xact_lock"
});

/**
 * Coordinate readers that attach Capture media as workflow evidence with all
 * application commands that can change its availability or disposition.
 *
 * The lock is transaction-scoped and deliberately lives outside the media
 * table's RLS/update policy. Callers must use the same namespace and UUID.
 */
export async function lockCaptureMediaObject(client, mediaId, { mode = "exclusive" } = {}) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("A PostgreSQL transaction client is required");
  }
  if (!UUID_PATTERN.test(mediaId || "")) {
    throw new TypeError("mediaId must be a UUID");
  }
  const lockFunction = Object.hasOwn(LOCK_FUNCTIONS, mode) ? LOCK_FUNCTIONS[mode] : null;
  if (!lockFunction) {
    throw new TypeError("Lock mode must be shared or exclusive");
  }
  const key = "medflow:capture-media:" + mediaId.toLowerCase();
  await client.query(`SELECT ${lockFunction}(hashtextextended($1, 0))`, [key]);
}
