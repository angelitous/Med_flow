class MedflowVoiceCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pending = new Float32Array(4096);
    this.offset = 0;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (output) {
      for (const channel of output) channel.fill(0);
    }
    if (input && input[0]) {
      const channel = input[0];
      let sourceOffset = 0;
      while (sourceOffset < channel.length) {
        const copyLength = Math.min(this.pending.length - this.offset, channel.length - sourceOffset);
        this.pending.set(channel.subarray(sourceOffset, sourceOffset + copyLength), this.offset);
        this.offset += copyLength;
        sourceOffset += copyLength;
        if (this.offset === this.pending.length) {
          const chunk = this.pending.slice();
          this.port.postMessage(chunk, [chunk.buffer]);
          this.offset = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("medflow-voice-capture", MedflowVoiceCaptureProcessor);
