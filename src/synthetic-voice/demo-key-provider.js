const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const KEY_HEX_PATTERN = /^[a-f0-9]{64}$/;

/**
 * Demo-only key adapter. The value must be injected from a local secret file or
 * deployment/demo.env. There is intentionally no generated, hard-coded or
 * institutional KMS fallback. Do not reuse this adapter in clinical Capture.
 */
export function createSyntheticDemoVoiceKeyProvider({
  keyHex = process.env.MEDFLOW_DEMO_AUDIO_KEY_HEX,
  keyId = process.env.MEDFLOW_DEMO_AUDIO_KEY_ID || "demo-local-v1"
} = {}) {
  if (typeof keyHex !== "string" || !KEY_HEX_PATTERN.test(keyHex)) {
    const error = new Error("MEDFLOW_DEMO_AUDIO_KEY_HEX must be a 64-character lowercase hexadecimal key");
    error.code = "DEMO_AUDIO_KEY_NOT_CONFIGURED";
    error.status = 503;
    throw error;
  }
  if (typeof keyId !== "string" || !KEY_ID_PATTERN.test(keyId)) {
    const error = new Error("MEDFLOW_DEMO_AUDIO_KEY_ID is invalid");
    error.code = "DEMO_AUDIO_KEY_ID_INVALID";
    error.status = 503;
    throw error;
  }
  const key = Buffer.from(keyHex, "hex");
  return Object.freeze({
    keyId,
    async getActiveKey() {
      return { keyId, key: Buffer.from(key) };
    },
    async getKey(requestedKeyId) {
      if (requestedKeyId !== keyId) {
        const error = new Error("The requested demo audio key is unavailable");
        error.code = "DEMO_AUDIO_KEY_UNAVAILABLE";
        error.status = 503;
        throw error;
      }
      return Buffer.from(key);
    }
  });
}
