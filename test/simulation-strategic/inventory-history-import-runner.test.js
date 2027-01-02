import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const fixtureUrl = new URL("../../simulation/strategic/fixtures/synthetic-hospital.json", import.meta.url);
const runnerPath = fileURLToPath(new URL("../../simulation/strategic/import-inventory-history.js", import.meta.url));
const csv = (headers, rows) => [headers.join(","), ...rows.map(row => headers.map(key => row[key] ?? "").join(","))].join("\n") + "\n";

test("local import CLI writes private normalized output, report and SHA-256 manifest without overwriting", async () => {
  const root = await mkdtemp(join(tmpdir(), "medflow-inventory-import-"));
  const outputDir = join(root, "private-output");
  try {
    const config = JSON.parse(await readFile(fixtureUrl, "utf8"));
    const item = config.supplies[0];
    const profile = {
      metadata: {
        datasetId: "synthetic-cli-import-test",
        dataClassification: "synthetic_fixture",
        sourceIds: ["synthetic-cli-fixture"],
        demandBasis: "unconstrained_demand",
        periodStart: "2025-01",
        periodEnd: "2026-06",
        unitCostBasis: "per_source_unit"
      }
    };
    const skuHeaders = [
      "source_item_code","canonical_item_code","source_unit","simulation_unit",
      "units_per_source_unit","unit_conversion_basis","unit_mapping_reviewed"
    ];
    const demandHeaders = [
      "source_item_code","period","demand_units","stockout_observed","estimated_unmet_demand_units"
    ];
    const receiptHeaders = [
      "source_item_code","order_id","receipt_id","received_at","received_units","unit_cost_mxn"
    ];
    const poHeaders = [
      "source_item_code","order_id","ordered_at","promised_at","received_at","status",
      "ordered_units","received_units","unit_cost_mxn"
    ];
    const skuMap = csv(skuHeaders,[{
      source_item_code:"SOURCE-CLI",
      canonical_item_code:item.code,
      source_unit:"each",
      simulation_unit:"each",
      units_per_source_unit:"1",
      unit_conversion_basis:"1 each = 1 each",
      unit_mapping_reviewed:"true"
    }]);
    const demandRows=[];
    for(let i=0;i<18;i++){
      const year=2025+Math.floor(i/12);
      const month=String(i%12+1).padStart(2,"0");
      demandRows.push({
        source_item_code:"SOURCE-CLI",
        period:year+"-"+month,
        demand_units:"100",
        stockout_observed:"false",
        estimated_unmet_demand_units:""
      });
    }
    const poRows=[];
    for(let i=0;i<5;i++){
      const month=String(i+1).padStart(2,"0");
      poRows.push({
        source_item_code:"SOURCE-CLI",
        order_id:"CLI-PO-"+i,
        ordered_at:"2025-"+month+"-01",
        promised_at:"2025-"+month+"-28",
        received_at:"2025-"+month+"-20",
        status:"fulfilled",
        ordered_units:"100",
        received_units:"100",
        unit_cost_mxn:"10"
      });
    }
    const receiptRows=[];
    for(let i=0;i<5;i++){
      const month=String(i+1).padStart(2,"0");
      if(i===0){
        receiptRows.push(
          {source_item_code:"SOURCE-CLI",order_id:"CLI-PO-0",receipt_id:"CLI-R-0A",received_at:"2025-01-10",received_units:"40",unit_cost_mxn:"10"},
          {source_item_code:"SOURCE-CLI",order_id:"CLI-PO-0",receipt_id:"CLI-R-0B",received_at:"2025-01-20",received_units:"60",unit_cost_mxn:"10"}
        );
      }else{
        receiptRows.push({
          source_item_code:"SOURCE-CLI",
          order_id:"CLI-PO-"+i,
          receipt_id:"CLI-R-"+i,
          received_at:"2025-"+month+"-20",
          received_units:"100",
          unit_cost_mxn:"10"
        });
      }
    }
    const files = {
      "config.json":JSON.stringify(config),
      "profile.json":JSON.stringify(profile),
      "sku-map.csv":skuMap,
      "demand.csv":csv(demandHeaders,demandRows),
      "procurement.csv":csv(poHeaders,poRows),
      "receipts.csv":csv(receiptHeaders,receiptRows)
    };
    for(const [name,body] of Object.entries(files)) await writeFile(join(root,name),body,{mode:0o600});
    await execFileAsync(process.execPath,[
      runnerPath,
      "--config="+join(root,"config.json"),
      "--profile="+join(root,"profile.json"),
      "--sku-map="+join(root,"sku-map.csv"),
      "--demand="+join(root,"demand.csv"),
      "--procurement="+join(root,"procurement.csv"),
      "--receipts="+join(root,"receipts.csv"),
      "--out="+outputDir
    ],{timeout:30000});

    const [datasetText,reportText,manifestText]=await Promise.all([
      readFile(join(outputDir,"calibration-dataset.json"),"utf8"),
      readFile(join(outputDir,"import-report.json"),"utf8"),
      readFile(join(outputDir,"import-manifest.json"),"utf8")
    ]);
    const dataset=JSON.parse(datasetText);
    const report=JSON.parse(reportText);
    const manifest=JSON.parse(manifestText);
    assert.equal(dataset.metadata.sourceImportVersion,"0.2.0");
    assert.match(dataset.metadata.skuMappingSha256,/^[a-f0-9]{64}$/);
    assert.equal(dataset.receiptEvents.length,6);
    assert.equal(report.summary.receiptEventRows,6);
    assert.equal(report.summary.reconciledProcurementOrders,5);
    assert.equal(manifest.inputs.some(input=>input.logicalName==="receipts"),true);
    assert.match(dataset.metadata.receiptEventsSha256,/^[a-f0-9]{64}$/);
    assert.equal(report.summary.demandObservationRows,18);
    assert.equal(manifest.inputFilesUploaded,false);
    assert.equal(manifest.outputFilesUploaded,false);
    assert.equal(manifest.sourceRowsCopiedToLogs,false);
    assert.match(manifest.outputs["calibration-dataset.json"],/^[a-f0-9]{64}$/);
    if (process.platform !== "win32") {
      assert.equal((await stat(outputDir)).mode & 0o777,0o700);
      assert.equal((await stat(join(outputDir,"calibration-dataset.json"))).mode & 0o777,0o600);
    }

    await assert.rejects(
      execFileAsync(process.execPath,[
        runnerPath,
        "--config="+join(root,"config.json"),
        "--profile="+join(root,"profile.json"),
        "--sku-map="+join(root,"sku-map.csv"),
        "--demand="+join(root,"demand.csv"),
        "--procurement="+join(root,"procurement.csv"),
        "--receipts="+join(root,"receipts.csv"),
        "--out="+outputDir
      ],{timeout:30000}),
      /EEXIST/
    );
  } finally {
    await rm(root,{recursive:true,force:true});
  }
});
