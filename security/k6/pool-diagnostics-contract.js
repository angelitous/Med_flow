function nonNegativeInteger(value,label) {
  if(!Number.isSafeInteger(value)||value<0)throw new Error("Invalid pool diagnostics value: "+label);
  return value;
}

export function summarizePoolDiagnostics(source) {
  if(typeof source!=="string")throw new TypeError("Pool diagnostic JSONL input must be a string.");
  const rows=[];
  let invalidSamples=0;
  for(const line of source.split(/\r?\n/).map(value=>value.trim()).filter(Boolean)) {
    let sample;
    try {
      sample=JSON.parse(line);
    } catch {
      invalidSamples+=1;
      continue;
    }
    if(sample.environment!=="SYNTHETIC_ONLY"||!sample.postgres_pool||!sample.process) {
      invalidSamples+=1;
      continue;
    }
    const pool=sample.postgres_pool;
    const process=sample.process;
    const normalized={
      sampledAt:sample.sampled_at,
      max:nonNegativeInteger(pool.max,"max"),
      totalCount:nonNegativeInteger(pool.total_count,"total_count"),
      idleCount:nonNegativeInteger(pool.idle_count,"idle_count"),
      waitingCount:nonNegativeInteger(pool.waiting_count,"waiting_count"),
      uptimeSeconds:Number(process.uptime_seconds),
      rssBytes:nonNegativeInteger(process.memory_bytes?.rss,"rss"),
      heapUsedBytes:nonNegativeInteger(process.memory_bytes?.heap_used,"heap_used"),
      cpuUserMicroseconds:nonNegativeInteger(process.cpu_microseconds?.user,"cpu_user"),
      cpuSystemMicroseconds:nonNegativeInteger(process.cpu_microseconds?.system,"cpu_system")
    };
    if(!Number.isFinite(normalized.uptimeSeconds)||normalized.uptimeSeconds<0||normalized.max<1) {
      invalidSamples+=1;
      continue;
    }
    if(normalized.totalCount>normalized.max||normalized.idleCount>normalized.totalCount) {
      invalidSamples+=1;
      continue;
    }
    rows.push(normalized);
  }
  if(rows.length===0)throw new Error("No valid synthetic PostgreSQL pool diagnostic samples were captured.");
  const maxConnections=Math.max(...rows.map(row=>row.max));
  const peakWaiting=Math.max(...rows.map(row=>row.waitingCount));
  const peakTotal=Math.max(...rows.map(row=>row.totalCount));
  const peakHeap=Math.max(...rows.map(row=>row.heapUsedBytes));
  const peakRss=Math.max(...rows.map(row=>row.rssBytes));
  return {
    schema_version:"medflow.k6-pool-diagnostics.v1",
    result:"CAPTURED",
    sample_count:rows.length,
    invalid_sample_count:invalidSamples,
    first_sample_at:rows[0].sampledAt,
    last_sample_at:rows.at(-1).sampledAt,
    pool:{
      configured_max:maxConnections,
      peak_total_count:peakTotal,
      peak_idle_count:Math.max(...rows.map(row=>row.idleCount)),
      peak_waiting_count:peakWaiting,
      samples_with_waiters:rows.filter(row=>row.waitingCount>0).length,
      waiter_sample_percent:rows.length?rows.filter(row=>row.waitingCount>0).length/rows.length*100:0,
      peak_total_utilization_percent:maxConnections?peakTotal/maxConnections*100:0
    },
    process:{
      peak_rss_bytes:peakRss,
      peak_heap_used_bytes:peakHeap,
      first_cpu_user_microseconds:rows[0].cpuUserMicroseconds,
      last_cpu_user_microseconds:rows.at(-1).cpuUserMicroseconds,
      first_cpu_system_microseconds:rows[0].cpuSystemMicroseconds,
      last_cpu_system_microseconds:rows.at(-1).cpuSystemMicroseconds,
      cpu_user_delta_microseconds:rows.at(-1).cpuUserMicroseconds-rows[0].cpuUserMicroseconds,
      cpu_system_delta_microseconds:rows.at(-1).cpuSystemMicroseconds-rows[0].cpuSystemMicroseconds
    },
    diagnosis:{
      pool_waiting_observed:peakWaiting>0,
      peak_waiters:peakWaiting,
      interpretation:peakWaiting>0
        ?"Requests queued inside node-postgres pool; evaluate acquisition latency and consider controlled pool sizing after DB headroom review."
        :"No node-postgres pool queue was observed in the sampled windows; investigate slow query execution, app CPU/event-loop pressure, or upstream request scheduling.",
      note:"Samples are passive and synthetic-only. A 2-second sampler can miss short-lived queues; zero observed waiters does not prove that no request ever queued."
    }
  };
}
