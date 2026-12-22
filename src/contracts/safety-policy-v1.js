export const SAFETY_HOOKS = Object.freeze([
  "identity",
  "allergy",
  "diagnostic",
  "deterioration",
  "medication",
  "consent",
  "handoff",
  "discharge",
  "follow_up",
  "supervision"
]);

export const POLICY_LEVELS = Object.freeze(["warn", "confirm", "escalate", "block"]);

/**
 * Non-authoritative template for constructing a policy. This is not an
 * institution-approved policy and must never be applied silently at runtime.
 */
export const DEFAULT_HOOK_POLICIES = Object.freeze(
  Object.fromEntries(SAFETY_HOOKS.map(hook => [hook, "warn"]))
);
