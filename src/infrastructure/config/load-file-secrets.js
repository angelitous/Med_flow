import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute } from "node:path";

export const FILE_SECRET_VARIABLES = Object.freeze([
  "MEDFLOW_DATABASE_URL",
  "MEDFLOW_MIGRATION_DATABASE_URL",
  "MEDFLOW_RELAY_DATABASE_URL",
  "MEDFLOW_CONSUMER_DATABASE_URL",
  "MEDFLOW_IDENTITY_HMAC_KEYS_JSON"
]);

const MAX_SECRET_BYTES = 65536;
const READ_CHUNK_BYTES = 8192;

async function readSecretFile(filePath, variableName) {
  let handle;
  try {
    // O_NOFOLLOW closes the lstat/readFile symlink-swap window.
    handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    if (error?.code === "ELOOP") {
      throw new Error(variableName + " must reference a non-empty regular file, not a symbolic link");
    }
    throw new Error(variableName + " does not reference a readable secret file");
  }

  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size < 1 || info.size > MAX_SECRET_BYTES) {
      throw new Error(variableName + " must reference a non-empty regular file no larger than 64 KiB");
    }
    const chunks = [];
    let totalBytes = 0;
    while (true) {
      const remaining = MAX_SECRET_BYTES + 1 - totalBytes;
      const buffer = Buffer.allocUnsafe(Math.min(READ_CHUNK_BYTES, remaining));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      totalBytes += bytesRead;
      if (totalBytes > MAX_SECRET_BYTES) {
        throw new Error(variableName + " must reference a non-empty regular file no larger than 64 KiB");
      }
      chunks.push(buffer.subarray(0, bytesRead));
    }
    if (totalBytes < 1) {
      throw new Error(variableName + " must reference a non-empty regular file no larger than 64 KiB");
    }
    return Buffer.concat(chunks, totalBytes).toString("utf8");
  } finally {
    await handle.close();
  }
}

export async function loadFileSecrets(env = process.env) {
  for (const name of FILE_SECRET_VARIABLES) {
    const fileVariable = name + "_FILE";
    const filePath = env[fileVariable];
    if (filePath === undefined || filePath === "") continue;
    if (typeof env[name] === "string" && env[name].length > 0) {
      throw new Error(name + " and " + fileVariable + " cannot both be configured");
    }
    if (typeof filePath !== "string" || !isAbsolute(filePath)) {
      throw new Error(fileVariable + " must contain an absolute file path");
    }
    let value = await readSecretFile(filePath, fileVariable);
    if (value.endsWith("\r\n")) value = value.slice(0, -2);
    else if (value.endsWith("\n")) value = value.slice(0, -1);
    if (!value.trim() || value.includes("\0")) throw new Error(fileVariable + " contains an empty or invalid secret");
    env[name] = value;
    delete env[fileVariable];
  }
  return env;
}
