#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { evaluateDataset } from "./prompt-evaluation.js";
const path=process.argv[2];
if(!path){process.stderr.write("Usage: node simulation/ai-engineering/evaluate.js <dataset.json> [--final]\n");process.exitCode=2;}
else try{const dataset=JSON.parse(await readFile(path,"utf8"));const mode=process.argv.includes("--final")?"final":"report";process.stdout.write(JSON.stringify(evaluateDataset(dataset,{mode}),null,2)+"\n");}
catch(error){process.stderr.write(String(error?.message??error)+"\n");process.exitCode=1;}
