export const PATHWAY_STAGES = Object.freeze([
{ id:"admission", label:"Admisión e identificación", order:1, domains:["identity","consent"] },
{ id:"assessment", label:"Valoración clínica", order:2, domains:["assessment","supervision"] },
{ id:"diagnostic", label:"Decisiones diagnósticas", order:3, domains:["diagnostic"] },
{ id:"treatment", label:"Plan terapéutico", order:4, domains:["medication","consent"] },
{ id:"monitoring", label:"Evolución y vigilancia", order:5, domains:["deterioration","supervision"] },
{ id:"discharge_transfer", label:"Egreso o traslado", order:6, domains:["handoff","discharge"] },
{ id:"continuity", label:"Continuidad posterior", order:7, domains:["follow_up"] }
]);
export const SAFETY_HOOKS=Object.freeze(["identity","allergy","diagnostic","deterioration","medication","consent","handoff","discharge","follow_up","supervision"]);
export const DEFAULT_HOOK_POLICIES=Object.freeze(Object.fromEntries(SAFETY_HOOKS.map(h=>[h,"warn"])));
export const POLICY_LEVELS=Object.freeze(["warn","confirm","escalate","block"]);