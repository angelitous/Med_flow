import { spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { extname, join } from "node:path";

const ROOTS = ["src", "test", "public", "scripts", "simulation", "security"];
const EXTENSIONS = new Set([".js", ".mjs", ".cjs"]);
const SKIP_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  "coverage",
  "dist",
  "build",
  "output",
  ".cache"
]);

async function collectJavaScript(directory, files = []) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return files;
    throw error;
  }

  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) continue;

    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name)) {
        await collectJavaScript(path, files);
      }
      continue;
    }

    if (entry.isFile() && EXTENSIONS.has(extname(entry.name))) {
      files.push(path);
    }
  }

  return files;
}

const files = [];
for (const root of ROOTS) {
  await collectJavaScript(root, files);
}
files.sort();

if (files.length === 0) {
  process.stderr.write("No JavaScript source files were found.\n");
  process.exit(1);
}

const failures = [];
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], {
    encoding: "utf8",
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
    windowsHide: true
  });

  if (result.error || result.status !== 0) {
    failures.push({
      file,
      output: [result.error?.message, result.stdout, result.stderr]
        .filter(Boolean)
        .join("\n")
    });
  }
}

for (const failure of failures) {
  process.stderr.write(`\nFAIL ${failure.file}\n${failure.output}\n`);
}

if (failures.length > 0) {
  process.stderr.write(
    `\n${failures.length} of ${files.length} JavaScript files failed syntax validation.\n`
  );
  process.exit(1);
}

process.stdout.write(`PASS: ${files.length} JavaScript files parsed successfully.\n`);
