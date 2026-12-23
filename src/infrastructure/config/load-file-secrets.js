import { lstat, readFile } from "node:fs/promises";
import { isAbsolute } from "node:path";

export const FILE_SECRET_VARIABLES = Object.freeze([
  "MEDFLOW_DATABASE_URL",
  "MEDFLOW_MIGRATION_DATABASE_URL",
  "MEDFLOW_RELAY_DATABASE_URL",
  "MEDFLOW_CONSUMER_DATABASE_URL",
  "MEDFLOW_IDENTITY_HMAC_KEYS_JSON",
  "MEDFLOW_SCIM_CONNECTORS_JSON"
]);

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
    let info;
    try { info = await lstat(filePath); } catch {
      throw new Error(fileVariable + " does not reference a readable secret file");
    }
    if (!info.isFile() || info.isSymbolicLink() || info.size < 1 || info.size > 65536) {
      throw new Error(fileVariable + " must reference a non-empty regular file no larger than 64 KiB");
    }
    let value;
    try { value = await readFile(filePath, "utf8"); } catch {
      throw new Error(fileVariable + " could not be read");
    }
    if (value.endsWith("\r\n")) value = value.slice(0, -2);
    else if (value.endsWith("\n")) value = value.slice(0, -1);
    if (!value.trim() || value.includes("\0")) throw new Error(fileVariable + " contains an empty or invalid secret");
    env[name] = value;
    delete env[fileVariable];
  }
  return env;
}
