import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { downloadResumableArtifact } from "../src/data-sources/acquisition-resilience.js";

function parseArgs(argv) {
  const args = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const split = token.indexOf("=");
    if (split > 0) args.set(token.slice(2, split), token.slice(split + 1));
    else if (argv[index + 1] && !argv[index + 1].startsWith("--")) args.set(token.slice(2), argv[++index]);
    else args.set(token.slice(2), true);
  }
  return args;
}

export async function runResumableDownloadCommand(argv) {
  const args = parseArgs(argv);
  if (args.has("help") || (!args.has("url") && !args.has("destination"))) {
    process.stdout.write([
      "MEDFLOW resumable local artifact acquisition",
      "",
      "node scripts/data-source-download-resumable.js --url=https://host/file.zip --destination=C:/MEDFLOW/data/raw/file.zip",
      "Optional: --expected-sha256=<published SHA-256> --max-retries=4 --max-bytes=<bytes> --force",
      "A locally computed digest is not an independent provider checksum when --expected-sha256 is omitted."
    ].join("\n") + "\n");
    return { status: "HELP" };
  }
  const result = await downloadResumableArtifact({
    url: args.get("url"),
    destination: args.get("destination"),
    expectedSha256: args.get("expected-sha256") || null,
    maxRetries: Number(args.get("max-retries") ?? 4),
    maxBytes: Number(args.get("max-bytes") ?? 120 * 1024 ** 3),
    force: args.has("force")
  });
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runResumableDownloadCommand(process.argv.slice(2)).catch(error => {
    process.stderr.write(JSON.stringify({ error: { code: error.code || "DOWNLOAD_FAILED", message: error.message || String(error) } }, null, 2) + "\n");
    process.exitCode = 1;
  });
}
