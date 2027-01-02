import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createSyntheticDemoVoiceObjectStore } from "../../src/synthetic-voice/encrypted-wav-store.js";

function buildWav(durationMs=1000) {
  const sampleRate=16000;
  const frames=Math.floor(sampleRate*durationMs/1000);
  const dataBytes=frames*2;
  const buffer=Buffer.alloc(44+dataBytes);
  buffer.write("RIFF",0,"ascii");
  buffer.writeUInt32LE(buffer.length-8,4);
  buffer.write("WAVE",8,"ascii");
  buffer.write("fmt ",12,"ascii");
  buffer.writeUInt32LE(16,16);
  buffer.writeUInt16LE(1,20);
  buffer.writeUInt16LE(1,22);
  buffer.writeUInt32LE(sampleRate,24);
  buffer.writeUInt32LE(sampleRate*2,28);
  buffer.writeUInt16LE(2,32);
  buffer.writeUInt16LE(16,34);
  buffer.write("data",36,"ascii");
  buffer.writeUInt32LE(dataBytes,40);
  for(let frame=0;frame<frames;frame++){
    const sample=Math.round(Math.sin(2*Math.PI*440*frame/sampleRate)*6000);
    buffer.writeInt16LE(sample,44+frame*2);
  }
  return buffer;
}

function keyProvider(){
  const key=Buffer.alloc(32,0x5a);
  return {
    async getActiveKey(){return {keyId:"test-local-v1",key};},
    async getKey(keyId){if(keyId!=="test-local-v1")throw new Error("unknown key");return key;}
  };
}

test("encrypted demo voice store round-trips PCM WAV with authenticated metadata",async()=>{
  const root=await mkdtemp(join(tmpdir(),"medflow-voice-custody-"));
  try{
    const store=createSyntheticDemoVoiceObjectStore({rootDirectory:root,keyProvider:keyProvider()});
    const sessionId=randomUUID();
    const original=buildWav(1200);
    const stored=await store.put(sessionId,original);
    assert.equal(stored.receipt.mediaType,"audio/wav");
    assert.equal(stored.receipt.codec,"PCM_S16LE");
    assert.equal(stored.receipt.encryptionAlgorithm,"AES-256-GCM");
    assert.equal(stored.receipt.encryptionKeyId,"test-local-v1");
    assert.equal(stored.receipt.sha256,await import("node:crypto").then(({createHash})=>createHash("sha256").update(original).digest("hex")));
    assert.equal(stored.replayed,false);

    const objectPath=join(root,sessionId.slice(0,2),sessionId+".mfd");
    const encrypted=await readFile(objectPath);
    assert.notEqual(encrypted.subarray(0,4).toString("ascii"),"RIFF");
    assert.ok(!encrypted.includes(Buffer.from("WAVE")));
    const objectStat=await stat(objectPath);
    assert.equal(objectStat.mode & 0o777,0o600);
    const directoryStat=await stat(join(root,sessionId.slice(0,2)));
    assert.equal(directoryStat.mode & 0o777,0o700);

    const replay=await store.put(sessionId,original);
    assert.equal(replay.replayed,true);
    const restored=await store.get(sessionId);
    assert.deepEqual(restored.bytes,original);
    assert.equal(restored.receipt.sha256,stored.receipt.sha256);
    assert.equal(restored.audio.durationMs,1200);
    await assert.rejects(store.put(sessionId,buildWav(1800)),error=>error.code==="VOICE_SESSION_SOURCE_CONFLICT");
  }finally{
    await rm(root,{recursive:true,force:true});
  }
});

test("encrypted demo voice store fails closed on missing keys and detects ciphertext tampering",async()=>{
  const root=await mkdtemp(join(tmpdir(),"medflow-voice-tamper-"));
  try{
    const key=Buffer.alloc(32,0x33);
    const store=createSyntheticDemoVoiceObjectStore({
      rootDirectory:root,
      keyProvider:{async getActiveKey(){return {keyId:"key-1",key};},async getKey(){return key;}}
    });
    const sessionId=randomUUID();
    await store.put(sessionId,buildWav());
    const path=join(root,sessionId.slice(0,2),sessionId+".mfd");
    const contents=await readFile(path);
    contents[contents.length-1]^=0xff;
    await writeFile(path,contents);
    await assert.rejects(store.get(sessionId),error=>error.code==="VOICE_OBJECT_AUTHENTICATION_FAILED");

    const noKey=createSyntheticDemoVoiceObjectStore({
      rootDirectory:join(root,"no-key"),
      keyProvider:{async getActiveKey(){throw new Error("no key");},async getKey(){throw new Error("no key");}}
    });
    await assert.rejects(noKey.put(randomUUID(),buildWav()),error=>error.code==="DEMO_AUDIO_KEY_UNAVAILABLE");
  }finally{
    await rm(root,{recursive:true,force:true});
  }
});
