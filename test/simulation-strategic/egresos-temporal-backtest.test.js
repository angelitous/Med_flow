import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { inspectEgresosArchive, runEgresosTemporalBacktest } from "../../simulation/strategic/government/egresos-temporal-backtest.js";

const HASH = value => createHash("sha256").update(value).digest("hex");

async function withDirectory(callback) {
  const directory = await mkdtemp(join(tmpdir(),"medflow-egresos-backtest-"));
  try { await callback(directory); }
  finally { await rm(directory,{recursive:true,force:true}); }
}

function crc32(buffer) {
  let crc=0xFFFFFFFF;
  for (const byte of buffer) {
    crc^=byte;
    for (let bit=0;bit<8;bit+=1) crc=(crc&1)?(0xEDB88320^(crc>>>1)):(crc>>>1);
  }
  return (crc^0xFFFFFFFF)>>>0;
}

function createZip(entries) {
  const local=[];
  const central=[];
  let offset=0;
  for (const [name,value] of entries) {
    const nameBytes=Buffer.from(name,"utf8");
    const raw=Buffer.from(value,"utf8");
    const compressed=deflateRawSync(raw);
    const crc=crc32(raw);
    const localHeader=Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034B50,0);
    localHeader.writeUInt16LE(20,4);
    localHeader.writeUInt16LE(0x0800,6);
    localHeader.writeUInt16LE(8,8);
    localHeader.writeUInt32LE(crc,14);
    localHeader.writeUInt32LE(compressed.length,18);
    localHeader.writeUInt32LE(raw.length,22);
    localHeader.writeUInt16LE(nameBytes.length,26);
    local.push(localHeader,nameBytes,compressed);

    const centralHeader=Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014B50,0);
    centralHeader.writeUInt16LE((3<<8)|20,4);
    centralHeader.writeUInt16LE(20,6);
    centralHeader.writeUInt16LE(0x0800,8);
    centralHeader.writeUInt16LE(8,10);
    centralHeader.writeUInt32LE(crc,16);
    centralHeader.writeUInt32LE(compressed.length,20);
    centralHeader.writeUInt32LE(raw.length,24);
    centralHeader.writeUInt16LE(nameBytes.length,28);
    centralHeader.writeUInt32LE(0x81A40000,38);
    centralHeader.writeUInt32LE(offset,42);
    central.push(centralHeader,nameBytes);
    offset+=localHeader.length+nameBytes.length+compressed.length;
  }
  const centralSize=central.reduce((sum,part)=>sum+part.length,0);
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054B50,0);
  end.writeUInt16LE(entries.length,8);
  end.writeUInt16LE(entries.length,10);
  end.writeUInt32LE(centralSize,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,...central,end]);
}

function annualClues(institution="IMSS-BIENESTAR",prefix="22IMB") {
  const first=prefix+"000001";
  const second=prefix+"000002";
  return [
    "ENTIDAD,MUNICIPIO,CLUES,INSTITUCION,NOMBRE,DIRECCION,CONTACTO",
    "22,014,"+first+","+institution+",Hospital privado de prueba,Calle confidencial,Contacto confidencial",
    "22,014,"+second+","+institution+",Unidad privada de prueba,Calle confidencial,Contacto confidencial",
    "11,001,11IMB000001,IMSS-BIENESTAR,Otro estado,No exportar,No exportar"
  ].join("\n")+"\n";
}

function annualRecords(year,prefix,countPerMonth,stayDays,months=12) {
  const rows=["CLUES,FECHA_INGRESO,FECHA_EGRESO,DIAS_ESTANCIA,FOLIO,DIAGNOSTICO,EDAD,SEXO"];
  let folio=0;
  for (let month=1;month<=months;month+=1) {
    for (let index=0;index<countPerMonth;index+=1) {
      folio+=1;
      const facility=prefix+(index%2===0?"000001":"000002");
      const monthText=String(month).padStart(2,"0");
      rows.push([
        facility,
        "10/"+monthText+"/"+year,
        "15/"+monthText+"/"+year,
        stayDays,
        "PERSON_IDENTIFIER_"+folio,
        "DIAGNOSIS_CONFIDENTIAL",
        25+index,
        "F"
      ].join(","));
    }
  }
  return rows.join("\n")+"\n";
}

function cluesMapping(institution,prefix) {
  return {
    headerRow:1,
    entityCode:"ENTIDAD",
    municipalityCode:"MUNICIPIO",
    facilityId:"CLUES",
    institution:"INSTITUCION",
    institutionAliases:{[institution]:prefix==="22SSA"?"SSA":"OPD_IMSS_BIENESTAR"},
    facilityPrefixAliases:{[prefix]:prefix==="22SSA"?"SSA":"OPD_IMSS_BIENESTAR"}
  };
}

async function writeFixture(directory,options={}) {
  const institution2024=options.institution2024??"IMSS-BIENESTAR";
  const prefix2024=options.prefix2024??"22IMB";
  const institution2025=options.institution2025??"IMSS-BIENESTAR";
  const prefix2025=options.prefix2025??"22IMB";
  const count2024=options.count2024??10;
  const count2025=options.count2025??12;
  const months2024=options.months2024??12;
  const months2025=options.months2025??12;
  const stay2024=options.stay2024??4;
  const stay2025=options.stay2025??5;

  const clues2024=annualClues(institution2024,prefix2024);
  const clues2025=annualClues(institution2025,prefix2025);
  const clues2024Path=join(directory,"CLUES_2024.csv");
  const clues2025Path=join(directory,"CLUES_2025.csv");
  await Promise.all([writeFile(clues2024Path,clues2024),writeFile(clues2025Path,clues2025)]);

  const csv2024=annualRecords(2024,prefix2024,count2024,stay2024,months2024);
  const csv2025=annualRecords(2025,prefix2025,count2025,stay2025,months2025);
  const member2024="records/egresos_2024.csv";
  const member2025="records/egresos_2025.csv";
  const archive2024Bytes=createZip([[member2024,csv2024],["metadata/README.txt","fixture only"]]);
  const archive2025Bytes=createZip([[member2025,csv2025],["metadata/README.txt","fixture only"]]);
  const archive2024=join(directory,"ssa_egresos_2024.zip");
  const archive2025=join(directory,"ssa_egresos_2025.zip");
  await Promise.all([writeFile(archive2024,archive2024Bytes),writeFile(archive2025,archive2025Bytes)]);

  const descriptor="SYNTHETIC_TEST_DESCRIPTOR_ONLY";
  const catalogue="SYNTHETIC_TEST_CATALOGUE_ONLY";
  const evidence=JSON.stringify({scope:"TEST_ONLY",institution2024,institution2025});
  const descriptorPath=join(directory,"egresos-descriptor.txt");
  const cataloguePath=join(directory,"egresos-catalogue.txt");
  const universePath=join(directory,"institution-universe-evidence.json");
  await Promise.all([
    writeFile(descriptorPath,descriptor),
    writeFile(cataloguePath,catalogue),
    writeFile(universePath,evidence)
  ]);

  const codeFor=(institution)=>institution==="SECRETARIA DE SALUD"?"SSA":"OPD_IMSS_BIENESTAR";
  const universeFor=(institution)=>institution==="SECRETARIA DE SALUD"?"SSA_ONLY":"OPD_IMSS_BIENESTAR_ONLY";
  const sourceConfig=(year,archivePath,archiveBytes,csv,member,prefix,institution)=>({
    sourceId:"dgis_egresos_records_"+year,
    sourceVersion:year===2024?"2025-05-22":"2026-06-05",
    archivePath,
    archiveSha256:HASH(archiveBytes),
    archiveBytes:archiveBytes.length,
    archiveMemberName:member,
    uncompressedCsvSha256:HASH(csv),
    institutionalUniverse:universeFor(institution),
    expectedInstitutionCodes:[codeFor(institution)],
    mapping:{
      headerRow:1,
      facilityId:"CLUES",
      admissionDate:"FECHA_INGRESO",
      dischargeDate:"FECHA_EGRESO",
      stayDays:"DIAS_ESTANCIA",
      dateFormat:"DD/MM/YYYY",
      stayDaysSemantics:"SOURCE_REPORTED_STAY_DAYS"
    }
  });
  const cluesConfig=(year,path,csv,prefix,institution)=>({
    sourceId:"clues_annual_"+year,
    sourceVersion:year===2024?"2025-10-13":"2026-05-12",
    path,
    sha256:HASH(csv),
    mapping:cluesMapping(institution,prefix)
  });
  return {
    directory,
    clues2024,clues2025,clues2024Path,clues2025Path,
    csv2024,csv2025,archive2024Bytes,archive2025Bytes,archive2024,archive2025,
    descriptor,catalogue,evidence,descriptorPath,cataloguePath,universePath,
    config:{
      schemaVersion:"medflow.egresos-ingestion-contract.v1",
      extractedAt:"2027-01-02T18:00:00.000Z",
      descriptorPath,descriptorSha256:HASH(descriptor),
      cataloguePath,catalogueSha256:HASH(catalogue),
      institutionalUniverseEvidencePath:universePath,
      institutionalUniverseEvidenceSha256:HASH(evidence),
      years:{
        "2024":{
          institutionalUniverse:universeFor(institution2024),
          expectedInstitutionCodes:[codeFor(institution2024)],
          records:sourceConfig(2024,archive2024,archive2024Bytes,csv2024,member2024,prefix2024,institution2024),
          clues:cluesConfig(2024,clues2024Path,clues2024,prefix2024,institution2024)
        },
        "2025":{
          institutionalUniverse:universeFor(institution2025),
          expectedInstitutionCodes:[codeFor(institution2025)],
          records:sourceConfig(2025,archive2025,archive2025Bytes,csv2025,member2025,prefix2025,institution2025),
          clues:cluesConfig(2025,clues2025Path,clues2025,prefix2025,institution2025)
        }
      }
    }
  };
}

test("ZIP inspector rejects symbolic-link archive paths", { skip: process.platform === "win32" }, async () => {
  await withDirectory(async directory=>{
    const fixture=await writeFixture(directory);
    const archiveLink=join(directory,"archive-link.zip");
    await symlink(fixture.archive2025,archiveLink);
    await assert.rejects(inspectEgresosArchive({archivePath:archiveLink}),{
      code:"EGRESOS_ARCHIVE_NOT_REGULAR"
    });
  });
});

test("ZIP inspector lists exact member names without expanding record files", async () => {
  await withDirectory(async directory=>{
    const fixture=await writeFixture(directory);
    const inspected=await inspectEgresosArchive({archivePath:fixture.archive2025});
    assert.equal(inspected.entries.length,2);
    assert.equal(inspected.entries.some(item=>item.name==="records/egresos_2025.csv"),true);
    assert.equal(inspected.entries.some(item=>item.name==="metadata/README.txt"),true);
  });
});

test("2024-to-2025 seasonal-naive backtest reconciles CLUES and emits only municipality-month aggregates", async () => {
  await withDirectory(async directory=>{
    const fixture=await writeFixture(directory);
    const result=await runEgresosTemporalBacktest({config:fixture.config});
    assert.equal(result.backtest.status,"PRELIMINARY_HOLDOUT_METRICS_ONLY");
    assert.equal(result.backtest.method,"SEASONAL_NAIVE_PREVIOUS_YEAR_SAME_MONTH");
    assert.equal(result.backtest.trainingYear,2024);
    assert.equal(result.backtest.holdoutYear,2025);
    assert.equal(result.backtest.outcomes.dischargeCount.observations,12);
    assert.equal(result.backtest.outcomes.dischargeCount.meanAbsoluteError,2);
    assert.ok(Math.abs(result.backtest.outcomes.dischargeCount.weightedAbsolutePercentageError-(1/6))<1e-12);
    assert.ok(Math.abs(result.backtest.outcomes.meanSourceReportedStayDays.meanAbsoluteErrorDays-1)<1e-12);
    assert.equal(result.manifest.governance.dataCalibrationEligible,false);
    assert.equal(result.manifest.governance.parameterUpdatesApplied,false);
    assert.equal(result.manifest.governance.rawRecordRowsRetained,false);
    assert.equal(result.manifest.governance.facilityIdentifiersRetained,false);
    const allOutputs=JSON.stringify({outputs:result.outputs,manifest:result.manifest,quality:result.qualityReport});
    assert.doesNotMatch(allOutputs,/PERSON_IDENTIFIER_|DIAGNOSIS_CONFIDENTIAL|22IMB000001|22IMB000002|Hospital privado de prueba|Contacto confidencial/);
    assert.match(result.outputs["municipality-monthly-egresos-2025.csv"],/22014,Querétaro,OPD_IMSS_BIENESTAR,2025/);
    assert.match(result.outputs["egresos-seasonal-backtest-2024-2025.csv"],/NOT_CALIBRATION_ELIGIBLE/);
  });
});

test("missing discharge months remain missing and are never imputed to zero", async () => {
  await withDirectory(async directory=>{
    const fixture=await writeFixture(directory,{months2025:11});
    const result=await runEgresosTemporalBacktest({config:fixture.config});
    assert.deepEqual(result.manifest.sourceYears[2025].coverage.missingMonths,[12]);
    assert.equal(result.backtest.coverage.missingHoldoutCells,1);
    assert.equal(result.manifest.governance.zeroesImputedForMissingCells,false);
    assert.doesNotMatch(result.outputs["municipality-monthly-egresos-2025.csv"],/2025,12,/);
  });
});

test("different institution universes stop pooled backtest scoring", async () => {
  await withDirectory(async directory=>{
    const fixture=await writeFixture(directory,{
      institution2024:"SECRETARIA DE SALUD",prefix2024:"22SSA",
      institution2025:"IMSS-BIENESTAR",prefix2025:"22IMB"
    });
    const result=await runEgresosTemporalBacktest({config:fixture.config});
    assert.equal(result.backtest.coverage.institutionSetsComparable,false);
    assert.equal(result.backtest.status,"INSTITUTIONAL_UNIVERSE_BREAK_NO_POOLED_BACKTEST");
    assert.equal(result.backtest.outcomes.dischargeCount.observations,0);
    assert.equal(result.outputs["egresos-seasonal-backtest-2024-2025.csv"].split("\n").length,2);
  });
});

test("unknown Querétaro CLUES fails closed before aggregate creation", async () => {
  await withDirectory(async directory=>{
    const fixture=await writeFixture(directory);
    const changed=fixture.csv2025.replace("22IMB000001","22IMB999999");
    const archive=createZip([["records/egresos_2025.csv",changed]]);
    await writeFile(fixture.archive2025,archive);
    fixture.config.years["2025"].records.archiveSha256=HASH(archive);
    fixture.config.years["2025"].records.archiveBytes=archive.length;
    fixture.config.years["2025"].records.uncompressedCsvSha256=HASH(changed);
    await assert.rejects(runEgresosTemporalBacktest({config:fixture.config}),{
      code:"EGRESOS_RECORD_CLUES_NOT_IN_YEAR_SNAPSHOT"
    });
  });
});

test("archive and uncompressed CSV hashes are both enforced", async () => {
  await withDirectory(async directory=>{
    const fixture=await writeFixture(directory);
    const config=structuredClone(fixture.config);
    config.years["2025"].records.archiveSha256="0".repeat(64);
    await assert.rejects(runEgresosTemporalBacktest({config}),{code:"EGRESOS_FILE_CHECKSUM_MISMATCH"});
    const wrongMemberHash=structuredClone(fixture.config);
    wrongMemberHash.years["2025"].records.uncompressedCsvSha256="f".repeat(64);
    await assert.rejects(runEgresosTemporalBacktest({config:wrongMemberHash}),{code:"EGRESOS_CSV_CHECKSUM_MISMATCH"});
  });
});

test("municipality-month cells with five or fewer discharges are suppressed in aggregates and excluded from scoring", async () => {
  await withDirectory(async directory=>{
    const fixture=await writeFixture(directory,{count2025:5});
    const result=await runEgresosTemporalBacktest({config:fixture.config});
    assert.match(result.outputs["municipality-monthly-egresos-2025.csv"],/SUPPRESSED_SMALL_CELL_LE_5/);
    assert.doesNotMatch(result.outputs["municipality-monthly-egresos-2025.csv"],/2025,1,5,/);
    assert.equal(result.backtest.coverage.suppressedComparisons,12);
    assert.equal(result.backtest.outcomes.dischargeCount.observations,0);
  });
});
