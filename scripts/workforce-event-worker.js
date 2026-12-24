#!/usr/bin/env node
import { createOutboxRelayPool,createInboxConsumerPool } from "../src/infrastructure/postgres/pool.js";
import { loadFileSecrets } from "../src/infrastructure/config/load-file-secrets.js";
import { runOutboxBatch,createWorkerId } from "../src/integration/outbox-relay.js";
import { consumeWorkforceAssignmentEvent } from "../src/workforce/event-consumer.js";

function fail(code,message){return Object.assign(new Error(message),{code});}
function bounded(value,fallback,min,max,name){
  const parsed=value===undefined||value===""?fallback:Number(value);
  if(!Number.isInteger(parsed)||parsed<min||parsed>max)throw fail("INVALID_WORKFORCE_WORKER_CONFIG",name+" must be between "+min+" and "+max);
  return parsed;
}
await loadFileSecrets(process.env);
const required=["MEDFLOW_RELAY_DATABASE_URL","MEDFLOW_CONSUMER_DATABASE_URL"];
const missing=required.filter(name=>typeof process.env[name]!=="string"||!process.env[name].trim());
if(missing.length)throw fail("WORKFORCE_WORKER_CONFIG_MISSING","Missing database URLs: "+missing.join(", "));
const relayPool=createOutboxRelayPool(process.env);
const consumerPool=createInboxConsumerPool(process.env);
const workerId=createWorkerId("medflow-workforce-events");
const intervalMs=bounded(process.env.MEDFLOW_WORKFORCE_EVENT_INTERVAL_MS,1000,250,30000,"MEDFLOW_WORKFORCE_EVENT_INTERVAL_MS");
const batchSize=bounded(process.env.MEDFLOW_WORKFORCE_EVENT_BATCH_SIZE,25,1,100,"MEDFLOW_WORKFORCE_EVENT_BATCH_SIZE");
const maxAttempts=bounded(process.env.MEDFLOW_WORKFORCE_EVENT_MAX_ATTEMPTS,8,1,100,"MEDFLOW_WORKFORCE_EVENT_MAX_ATTEMPTS");
let stopping=false,running=false,timer=null,shutdownPromise=null;
async function tick(){
  if(stopping||running)return;
  running=true;
  try{
    const result=await runOutboxBatch(relayPool,{
      workerId,batchSize,maxAttempts,aggregateTypes:["workforce_assignment"],
      publish:async event=>{
        const consumed=await consumeWorkforceAssignmentEvent(consumerPool,event);
        if(consumed.status==="processed"||consumed.status==="duplicate_suppressed")return;
        throw Object.assign(new Error("Workforce inbox result: "+consumed.status),{
          code:consumed.status.toUpperCase(),permanent:consumed.status!=="deferred_version_gap"
        });
      }
    });
    if(result.claimed>0)process.stdout.write(JSON.stringify({event:"workforce_event_batch",worker_id:workerId,...result})+"\n");
  }catch(error){
    const code=typeof error?.code==="string"&&/^[A-Z0-9_]{1,64}$/.test(error.code)?error.code:"WORKFORCE_EVENT_BATCH_FAILED";
    process.stderr.write(JSON.stringify({event:"workforce_event_batch_failed",worker_id:workerId,error_code:code})+"\n");
  }finally{running=false;}
}
async function shutdown(){
  if(shutdownPromise)return shutdownPromise;
  stopping=true;if(timer)clearInterval(timer);
  shutdownPromise=(async()=>{
    while(running)await new Promise(resolve=>setTimeout(resolve,25));
    await Promise.all([relayPool.end(),consumerPool.end()]);
    process.stdout.write(JSON.stringify({event:"workforce_event_worker_stopped",worker_id:workerId})+"\n");
  })();
  return shutdownPromise;
}
process.once("SIGTERM",()=>{void shutdown();});
process.once("SIGINT",()=>{void shutdown();});
await tick();
timer=setInterval(()=>{void tick();},intervalMs);
while(!stopping)await new Promise(resolve=>setTimeout(resolve,250));
await shutdown();
