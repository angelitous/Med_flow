import { readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const migrationDirectory = resolve(here, "../db/migrations");

export function inspectMigrationNames(names) {
  const sqlFiles = names.filter(name => name.toLowerCase().endsWith(".sql"));
  const errors = [];
  const byPrefix = new Map();
  const migrations = [];

  for (const name of sqlFiles) {
    const match = /^(\d{4})_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/.exec(name);
    if (!match) {
      errors.push("Invalid migration filename (expected NNNN_lowercase_description.sql): " + name);
      continue;
    }

    const prefix = Number(match[1]);
    if (prefix === 0) {
      errors.push("Migration prefix 0000 is reserved: " + name);
      continue;
    }

    const files = byPrefix.get(match[1]) ?? [];
    files.push(name);
    byPrefix.set(match[1], files);
    migrations.push({ prefix, name });
  }

  for (const [prefix, files] of byPrefix) {
    if (files.length > 1) {
      errors.push("Duplicate migration prefix " + prefix + ": " + files.sort().join(", "));
    }
  }

  migrations.sort((a, b) => a.prefix - b.prefix || a.name.localeCompare(b.name));
  return { valid: errors.length === 0, errors, migrations };
}

async function main() {
  const names = await readdir(migrationDirectory);
  const result = inspectMigrationNames(names);

  if (!result.valid) {
    process.stderr.write("Migration registry validation failed:\n");
    for (const error of result.errors) process.stderr.write("- " + error + "\n");
    process.exitCode = 1;
    return;
  }

  process.stdout.write(
    "Migration registry validation passed: " +
    result.migrations.length +
    " SQL migrations have valid, unique four-digit prefixes.\n"
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
