import test from "node:test";
import assert from "node:assert/strict";
import { parseSyntheticPcmWav } from "../../src/synthetic-voice/wav-pcm.js";

function buildWav({sampleRate=16000,channels=1,bits=16,durationMs=1000,format=1}={}) {
  const frames=Math.floor(sampleRate*durationMs/1000);
  const blockAlign=channels*(bits/8);
  const dataBytes=frames*blockAlign;
  const buffer=Buffer.alloc(44+dataBytes);
  buffer.write("RIFF",0,"ascii");
  buffer.writeUInt32LE(buffer.length-8,4);
  buffer.write("WAVE",8,"ascii");
  buffer.write("fmt ",12,"ascii");
  buffer.writeUInt32LE(16,16);
  buffer.writeUInt16LE(format,20);
  buffer.writeUInt16LE(channels,22);
  buffer.writeUInt32LE(sampleRate,24);
  buffer.writeUInt32LE(sampleRate*blockAlign,28);
  buffer.writeUInt16LE(blockAlign,32);
  buffer.writeUInt16LE(bits,34);
  buffer.write("data",36,"ascii");
  buffer.writeUInt32LE(dataBytes,40);
  return buffer;
}

test("strict WAV parser accepts the local synthetic PCM capture profile",()=>{
  const wav=buildWav({durationMs:1250});
  const parsed=parseSyntheticPcmWav(wav);
  assert.equal(parsed.container,"RIFF/WAVE");
  assert.equal(parsed.codec,"PCM_S16LE");
  assert.equal(parsed.mediaType,"audio/wav");
  assert.equal(parsed.sampleRateHz,16000);
  assert.equal(parsed.channelCount,1);
  assert.equal(parsed.bitsPerSample,16);
  assert.equal(parsed.durationMs,1250);
  assert.equal(parsed.byteSize,wav.length);
});

test("strict WAV parser rejects alternate codecs, sample rates, channel counts and bit depths",()=>{
  assert.throws(()=>parseSyntheticPcmWav(buildWav({format:3})),error=>error.code==="WAV_PCM_PROFILE_UNSUPPORTED");
  assert.throws(()=>parseSyntheticPcmWav(buildWav({sampleRate:48000})),error=>error.code==="WAV_PCM_PROFILE_UNSUPPORTED");
  assert.throws(()=>parseSyntheticPcmWav(buildWav({channels:2})),error=>error.code==="WAV_PCM_PROFILE_UNSUPPORTED");
  assert.throws(()=>parseSyntheticPcmWav(buildWav({bits:8})),error=>error.code==="WAV_PCM_PROFILE_UNSUPPORTED");
});

test("strict WAV parser rejects truncated, mismatched, oversized and extended chunk layouts",()=>{
  const wav=buildWav();
  assert.throws(()=>parseSyntheticPcmWav(wav.subarray(0,40)),error=>error.code==="WAV_TRUNCATED");
  const mismatch=Buffer.from(wav); mismatch.writeUInt32LE(1,4);
  assert.throws(()=>parseSyntheticPcmWav(mismatch),error=>error.code==="WAV_LENGTH_MISMATCH");
  const extended=Buffer.from(wav); extended.writeUInt32LE(18,16);
  assert.throws(()=>parseSyntheticPcmWav(extended),error=>error.code==="WAV_FORMAT_CHUNK_UNSUPPORTED");
  const tooLarge=Buffer.alloc(1_500_001);
  assert.throws(()=>parseSyntheticPcmWav(tooLarge),error=>error.code==="AUDIO_TOO_LARGE");
  assert.throws(()=>parseSyntheticPcmWav(buildWav({durationMs:50})),error=>error.code==="AUDIO_DURATION_OUT_OF_RANGE");
  assert.throws(()=>parseSyntheticPcmWav(buildWav({durationMs:46000})),error=>error.code==="AUDIO_DURATION_OUT_OF_RANGE");
});
