import { appendFile } from "node:fs/promises";

const url=process.env.MEDFLOW_LOAD_DIAGNOSTICS_URL;
const token=process.env.MEDFLOW_LOAD_DIAGNOSTICS_TOKEN;
const output=process.env.MEDFLOW_POOL_DIAGNOSTICS_OUTPUT||"/reports/k6-user-scale-pool-diagnostics.jsonl";
const intervalMs=Number(process.env.MEDFLOW_POOL_DIAGNOSTICS_INTERVAL_MS||2000);

if(!url||!token||!Number.isSafeInteger(intervalMs)||intervalMs<500||intervalMs>10000) {
  throw new Error("Pool sampler requires a diagnostics URL, ephemeral token and interval between 500 and 10000 ms.");
}

let stopping=false;
for(const signal of ["SIGTERM","SIGINT"])process.once(signal,()=>{stopping=true;});

while(!stopping) {
  const started=Date.now();
  try {
    const response=await fetch(url,{
      headers:{"x-medflow-load-diagnostics-token":token},
      signal:AbortSignal.timeout(3000)
    });
    const payload=await response.json();
    if(!response.ok||payload.environment!=="SYNTHETIC_ONLY") {
      throw new Error("Diagnostics endpoint returned HTTP "+response.status);
    }
    await appendFile(output,JSON.stringify(payload)+"\n","utf8");
  } catch(error) {
    await appendFile(output,JSON.stringify({
      sample_error:error instanceof Error?error.message:"diagnostics_request_failed",
      sampled_at:new Date().toISOString()
    })+"\n","utf8");
  }
  const remaining=intervalMs-(Date.now()-started);
  if(!stopping&&remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));
}
