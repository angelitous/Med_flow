import { SAFETY_HOOKS, POLICY_LEVELS, DEFAULT_HOOK_POLICIES } from "../contracts/safety-policy-v1.js";
export { SAFETY_HOOKS, POLICY_LEVELS, DEFAULT_HOOK_POLICIES };

export const PATHWAY_STAGES = Object.freeze([
  { id: "admission", label: "Admisión e identificación", order: 1, domains: ["identity", "consent"] },
  { id: "assessment", label: "Valoración clínica", order: 2, domains: ["assessment", "supervision"] },
  { id: "diagnostic", label: "Decisiones diagnósticas", order: 3, domains: ["diagnostic"] },
  { id: "treatment", label: "Plan terapéutico", order: 4, domains: ["medication", "consent"] },
  { id: "monitoring", label: "Evolución y vigilancia", order: 5, domains: ["deterioration", "supervision"] },
  { id: "discharge_transfer", label: "Egreso o traslado", order: 6, domains: ["handoff", "discharge"] },
  { id: "continuity", label: "Continuidad posterior", order: 7, domains: ["follow_up"] }
]);

// Default path is deliberately sequential. Institution-specific branches must be
// supplied by a separately approved and versioned pathway definition.
export const PATHWAY_TRANSITIONS = Object.freeze(
  PATHWAY_STAGES.slice(0, -1).map((stage, index) =>
    Object.freeze({ from: stage.id, to: PATHWAY_STAGES[index + 1].id })
  )
);


