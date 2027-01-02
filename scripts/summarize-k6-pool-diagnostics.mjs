import { readFile, writeFile } from "node:fs/promises";
import { summarizePoolDiagnostics } from "../security/k6/pool-diagnostics-contract.js";

const [inputPath,outputPath]=process.argv.slice(2);
if(!inputPath||!outputPath) {
  process.stderr.write("Usage: node scripts/summarize-k6-pool-diagnostics.mjs <pool.jsonl> <output.json>\n");
  process.exit(2);
}
try {
  const source=await readFile(inputPath,"utf8");
  const report=summarizePoolDiagnostics(source);
  await writeFile(outputPath,JSON.stringify(report,null,2)+"\n","utf8");
  process.stdout.write(
    "PostgreSQL pool diagnostics: "+report.sample_count+" samples; peak "+
    report.pool.peak_total_count+"/"+report.pool.configured_max+
    " clients; peak waitingCount="+report.pool.peak_waiting_count+"\n"
  );
  process.stdout.write(report.diagnosis.interpretation+"\n");
} catch(error) {
  process.stderr.write("PostgreSQL pool diagnostics failed: "+error.message+"\n");
  process.exit(1);
}
