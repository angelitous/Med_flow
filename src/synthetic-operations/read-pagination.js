const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const MAX_CURSOR_LENGTH = 2048;

function pageError(code, message) {
  const error = new Error(message);
  error.status = 400;
  error.code = code;
  return error;
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseReadPage(searchParams) {
  if (!searchParams || typeof searchParams.getAll !== "function") {
    throw new TypeError("URLSearchParams are required to parse read pagination.");
  }
  if (!searchParams.has("limit") && !searchParams.has("cursor")) return null;
  if (searchParams.getAll("limit").length > 1 || searchParams.getAll("cursor").length > 1) {
    throw pageError("INVALID_PAGE_PARAMETERS", "Los parámetros de paginación no pueden repetirse.");
  }

  const rawLimit = searchParams.get("limit");
  let limit = DEFAULT_PAGE_SIZE;
  if (rawLimit !== null) {
    if (!/^(?:[1-9]\d*)$/.test(rawLimit)) {
      throw pageError("INVALID_PAGE_LIMIT", "limit debe ser un entero entre 1 y " + MAX_PAGE_SIZE + ".");
    }
    limit = Number(rawLimit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
      throw pageError("INVALID_PAGE_LIMIT", "limit debe ser un entero entre 1 y " + MAX_PAGE_SIZE + ".");
    }
  }

  const cursor = searchParams.get("cursor");
  if (cursor !== null && (cursor.length === 0 || cursor.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(cursor))) {
    throw pageError("INVALID_PAGE_CURSOR", "El cursor de paginación no tiene un formato válido.");
  }
  return Object.freeze({ limit, cursor });
}

export function encodeReadCursor(value) {
  if (!isRecord(value)) throw new TypeError("A cursor object is required.");
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function decodeReadCursor(token, requiredFields) {
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_CURSOR_LENGTH ||
      !/^[A-Za-z0-9_-]+$/.test(token) || !Array.isArray(requiredFields)) {
    throw pageError("INVALID_PAGE_CURSOR", "El cursor de paginación no tiene un formato válido.");
  }
  let value;
  try {
    value = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  } catch {
    throw pageError("INVALID_PAGE_CURSOR", "El cursor de paginación no contiene datos válidos.");
  }
  if (!isRecord(value)) {
    throw pageError("INVALID_PAGE_CURSOR", "El cursor de paginación no contiene un objeto válido.");
  }
  const actual = Object.keys(value).sort();
  const expected = requiredFields.slice().sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw pageError("INVALID_PAGE_CURSOR", "El cursor de paginación no corresponde a esta colección.");
  }
  return value;
}

export function paginateReadRows(rows, limit, cursorFor) {
  if (!Array.isArray(rows) || !Number.isSafeInteger(limit) || limit < 1 ||
      typeof cursorFor !== "function") {
    throw new TypeError("A row array, positive page size and cursor factory are required.");
  }
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return {
    items,
    pagination: {
      limit,
      hasMore,
      nextCursor: hasMore && items.length ? encodeReadCursor(cursorFor(items[items.length - 1])) : null
    }
  };
}
