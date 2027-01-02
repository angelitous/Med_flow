const SIZE_UNITS = Object.freeze({
  B:1,
  kB:1000,
  MB:1000**2,
  GB:1000**3,
  TB:1000**4,
  KiB:1024,
  MiB:1024**2,
  GiB:1024**3,
  TiB:1024**4
});

function parsePercent(value,label) {
  const match=String(value).trim().match(/^([0-9]+(?:\.[0-9]+)?)%$/);
  if(!match)throw new Error("Invalid "+label+" percentage in resource telemetry.");
  return Number(match[1]);
}

function parseByteQuantity(value) {
  const match=String(value).trim().match(/^([0-9]+(?:\.[0-9]+)?)\s*(B|kB|MB|GB|TB|KiB|MiB|GiB|TiB)$/);
  if(!match)throw new Error("Invalid Docker byte quantity: "+value);
  return Number(match[1])*SIZE_UNITS[match[2]];
}

function parseContainerRows(source) {
  const rows=[];
  for(const line of source.split(/\r?\n/).map(item=>item.trim()).filter(Boolean)) {
    if(line.startsWith("timestamp|"))continue;
    const parts=line.split("|");
    if(parts.length!==7)throw new Error("Malformed Docker resource telemetry row.");
    const [timestamp,container,cpu,memory,memoryPercent,networkIo,blockIo]=parts;
    const memoryMatch=memory.match(/^(.+?)\s*\/\s*(.+)$/);
    if(!memoryMatch)throw new Error("Malformed Docker memory usage for "+container+".");
    rows.push({
      timestamp,
      container,
      cpuPercent:parsePercent(cpu,"CPU"),
      memoryBytes:parseByteQuantity(memoryMatch[1]),
      memoryLimitBytes:parseByteQuantity(memoryMatch[2]),
      memoryPercent:parsePercent(memoryPercent,"memory"),
      networkIo,
      blockIo
    });
  }
  return rows;
}

function parsePostgresRows(source) {
  const rows=[];
  for(const line of source.split(/\r?\n/).map(item=>item.trim()).filter(Boolean)) {
    if(line.startsWith("timestamp|"))continue;
    const parts=line.split("|");
    if(parts.length!==10)throw new Error("Malformed PostgreSQL resource telemetry row.");
    const [timestamp,maxConnections,totalConnections,activeConnections,waitingConnections,lockWaitingConnections,deadlocks,commits,rollbacks,databaseBytes]=parts;
    const values=[maxConnections,totalConnections,activeConnections,waitingConnections,lockWaitingConnections,deadlocks,commits,rollbacks,databaseBytes].map(Number);
    if(values.some(value=>!Number.isSafeInteger(value)||value<0)) {
      throw new Error("Invalid PostgreSQL numeric resource telemetry value.");
    }
    rows.push({
      timestamp,
      maxConnections:values[0],
      totalConnections:values[1],
      activeConnections:values[2],
      waitingConnections:values[3],
      lockWaitingConnections:values[4],
      deadlocks:values[5],
      commits:values[6],
      rollbacks:values[7],
      databaseBytes:values[8]
    });
  }
  return rows;
}


function parseHostTelemetry(source) {
  const lines=source.split(/\r?\n/).map(item=>item.trim()).filter(Boolean);
  const metadata={};
  const samples=[];
  let readingSamples=false;
  for(const line of lines) {
    if(line==="timestamp|load_1m|memory_available_kb") {
      readingSamples=true;
      continue;
    }
    if(!readingSamples) {
      const split=line.indexOf("=");
      if(split>0)metadata[line.slice(0,split)]=line.slice(split+1);
      continue;
    }
    const parts=line.split("|");
    if(parts.length!==3)throw new Error("Malformed host runner telemetry row.");
    const load=Number(parts[1]);
    const available=Number(parts[2]);
    if(!Number.isFinite(load)||load<0||!Number.isSafeInteger(available)||available<0) {
      throw new Error("Invalid host runner telemetry value.");
    }
    samples.push({timestamp:parts[0],load1m:load,memoryAvailableBytes:available*1024});
  }
  if(samples.length===0)throw new Error("No host runner resource samples were captured.");
  const cpuCount=Number(metadata.cpu_count);
  const totalKb=Number(metadata.memory_total_kb);
  const availableBeforeKb=Number(metadata.memory_available_before_kb);
  if(!Number.isSafeInteger(cpuCount)||cpuCount<1||
     !Number.isSafeInteger(totalKb)||totalKb<1||
     !Number.isSafeInteger(availableBeforeKb)||availableBeforeKb<0) {
    throw new Error("Host runner telemetry is missing CPU or memory capacity metadata.");
  }
  const peakLoad=Math.max(...samples.map(sample=>sample.load1m));
  return {
    logical_cpu_count:cpuCount,
    total_memory_bytes:totalKb*1024,
    available_memory_at_start_bytes:availableBeforeKb*1024,
    samples:samples.length,
    peak_load_average_1m:peakLoad,
    peak_load_per_logical_cpu:peakLoad/cpuCount,
    minimum_available_memory_bytes:Math.min(...samples.map(sample=>sample.memoryAvailableBytes)),
    last_available_memory_bytes:samples.at(-1).memoryAvailableBytes,
    first_sample_at:samples[0].timestamp,
    last_sample_at:samples.at(-1).timestamp
  };
}

export function summarizeResourceTelemetry(containerLog,postgresLog,hostLog) {
  if(typeof containerLog!=="string"||typeof postgresLog!=="string"||typeof hostLog!=="string") {
    throw new TypeError("Container, PostgreSQL and host telemetry logs must be strings.");
  }
  const containers=parseContainerRows(containerLog);
  const postgres=parsePostgresRows(postgresLog);
  const host=parseHostTelemetry(hostLog);
  if(containers.length===0)throw new Error("No Docker container resource samples were captured.");
  if(postgres.length===0)throw new Error("No PostgreSQL resource samples were captured.");

  const grouped=new Map();
  for(const sample of containers) {
    const values=grouped.get(sample.container)||[];
    values.push(sample);
    grouped.set(sample.container,values);
  }
  const containerSummary=Object.fromEntries([...grouped.entries()].map(([name,samples])=>[
    name,{
      samples:samples.length,
      first_sample_at:samples[0].timestamp,
      last_sample_at:samples.at(-1).timestamp,
      peak_cpu_percent:Math.max(...samples.map(sample=>sample.cpuPercent)),
      peak_memory_percent:Math.max(...samples.map(sample=>sample.memoryPercent)),
      peak_memory_bytes:Math.max(...samples.map(sample=>sample.memoryBytes)),
      configured_memory_limit_bytes:Math.max(...samples.map(sample=>sample.memoryLimitBytes)),
      last_network_io:samples.at(-1).networkIo,
      last_block_io:samples.at(-1).blockIo
    }
  ]));

  const first=postgres[0];
  const last=postgres.at(-1);
  const maxConnections=Math.max(...postgres.map(sample=>sample.maxConnections));
  const peakConnections=Math.max(...postgres.map(sample=>sample.totalConnections));
  const connectionUtilizationPercent=maxConnections>0?peakConnections/maxConnections*100:null;

  return {
    schema_version:"medflow.k6-resource-telemetry.v1",
    result:"CAPTURED",
    sampling:{
      container_samples:containers.length,
      postgres_samples:postgres.length,
      first_sample_at:postgres[0].timestamp,
      last_sample_at:last.timestamp,
      interval_seconds:2
    },
    host_runner:host,
    containers:containerSummary,
    postgresql:{
      configured_max_connections:maxConnections,
      peak_total_connections:peakConnections,
      peak_active_connections:Math.max(...postgres.map(sample=>sample.activeConnections)),
      peak_active_waiting_connections:Math.max(...postgres.map(sample=>sample.waitingConnections)),
      peak_lock_waiting_connections:Math.max(...postgres.map(sample=>sample.lockWaitingConnections)),
      peak_connection_utilization_percent:connectionUtilizationPercent,
      deadlocks_at_start:first.deadlocks,
      deadlocks_at_end:last.deadlocks,
      deadlock_delta:last.deadlocks-first.deadlocks,
      committed_transactions_delta:last.commits-first.commits,
      rolled_back_transactions_delta:last.rollbacks-first.rollbacks,
      database_size_bytes_at_start:first.databaseBytes,
      database_size_bytes_at_end:last.databaseBytes,
      database_size_delta_bytes:last.databaseBytes-first.databaseBytes
    },
    interpretation:{
      role:"Observed resource telemetry from the isolated synthetic load environment; not a production capacity certification.",
      cpu_percent:"Docker-reported container CPU percentage; interpret alongside the Compose CPU quota and host runner capacity.",
      memory_percent:"Docker-reported usage percentage relative to the container memory limit.",
      connection_utilization:"Peak observed PostgreSQL backends divided by max_connections.",
      generator_included:Object.hasOwn(containerSummary,"medflow-k6-user-scale"),
      missing_expected_containers:["medflow-synthetic-demo","medflow-synthetic-demo-db","medflow-k6-user-scale"].filter(name=>!Object.hasOwn(containerSummary,name)),
      note:"Resource telemetry can reveal whether the test generator or MEDFLOW app/database saturates first; host-runner CPU and memory must also be considered."
    }
  };
}
