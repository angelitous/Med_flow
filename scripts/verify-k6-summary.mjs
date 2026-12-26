import { readFile, writeFile } from "node:fs/promises";
import { verifyK6Summary } from "../security/k6/summary-contract.js";

const [summaryPath,consolePath,outputPath]=process.argv.slice(2);
if(!summaryPath||!consolePath||!outputPath) {
  process.stderr.write("Usage: node scripts/verify-k6-summary.mjs <summary.json> <console.log> <output.json>\n");
  process.exit(2);
}
try {
  const summary=JSON.parse(await readFile(summaryPath,"utf8"));
  const consoleOutput=await readFile(consolePath,"utf8");
  const report=verifyK6Summary(summary,consoleOutput);
  await writeFile(outputPath,JSON.stringify(report,null,2)+"\n","utf8");
  process.stdout.write("k6 threshold verification: "+report.result+" ("+report.verified_thresholds.length+" thresholds)\n");
} catch(error) {
  process.stderr.write("k6 threshold verification failed: "+error.message+"\n");
  process.exit(1);
}
