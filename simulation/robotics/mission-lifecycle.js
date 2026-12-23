const TRANSITIONS = Object.freeze({
  proposed: new Set(["authorized", "rejected", "cancelled"]),
  authorized: new Set(["dispatched", "cancelled", "expired"]),
  dispatched: new Set(["accepted", "paused", "failed"]),
  accepted: new Set(["executing", "paused", "failed"]),
  executing: new Set(["completed", "paused", "failed"]),
  paused: new Set(["accepted", "cancelled", "failed"]),
  completed: new Set(),
  rejected: new Set(),
  cancelled: new Set(),
  expired: new Set(),
  failed: new Set()
});

const TERMINAL = new Set(["completed", "rejected", "cancelled", "expired", "failed"]);

export class MissionTransitionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "MissionTransitionError";
    this.code = code;
  }
}

function requireString(value, name) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new MissionTransitionError("INVALID_INPUT", name + " must be a non-empty string");
  }
}

export function createMissionState(dispatch, now = new Date().toISOString()) {
  if (!dispatch || typeof dispatch !== "object" || Array.isArray(dispatch)) {
    throw new MissionTransitionError("INVALID_INPUT", "dispatch must be an object");
  }
  requireString(dispatch.mission_id, "mission_id");
  requireString(dispatch.workflow_task_ref, "workflow_task_ref");
  requireString(dispatch.expires_at, "expires_at");
  if (!Number.isFinite(Date.parse(dispatch.expires_at))) {
    throw new MissionTransitionError("INVALID_TIME", "expires_at must be a valid timestamp");
  }

  return Object.freeze({
    mission_id: dispatch.mission_id,
    workflow_task_ref: dispatch.workflow_task_ref,
    status: "proposed",
    version: 1,
    created_at: now,
    updated_at: now,
    dispatch_expires_at: dispatch.expires_at,
    authorization: dispatch.authorization || null,
    pickup_confirmed: false,
    delivery_confirmed: false,
    delivery_evidence_ref: null,
    robot_id: null,
    history: Object.freeze([{ status: "proposed", at: now, reason: "mission_created" }])
  });
}

export function transitionMission(state, nextStatus, evidence = {}, now = new Date().toISOString()) {
  if (!state || typeof state !== "object") {
    throw new MissionTransitionError("INVALID_INPUT", "state is required");
  }
  if (!Object.hasOwn(TRANSITIONS, state.status)) {
    throw new MissionTransitionError("UNKNOWN_STATE", "unknown current state: " + state.status);
  }
  if (!TRANSITIONS[state.status].has(nextStatus)) {
    throw new MissionTransitionError("ILLEGAL_TRANSITION", state.status + " cannot transition to " + nextStatus);
  }

  const timestamp = Date.parse(now);
  if (!Number.isFinite(timestamp)) {
    throw new MissionTransitionError("INVALID_TIME", "now must be a valid timestamp");
  }

  const next = { ...state };

  if (nextStatus === "authorized") {
    const auth = evidence.authorization || state.authorization;
    if (!auth || auth.decision !== "allow" || !auth.policy_id || !auth.policy_version || !auth.authorization_ref) {
      throw new MissionTransitionError("AUTHORIZATION_REQUIRED", "current policy authorization is required");
    }
    if (!auth.expires_at || !Number.isFinite(Date.parse(auth.expires_at)) || timestamp >= Date.parse(auth.expires_at)) {
      throw new MissionTransitionError("AUTHORIZATION_EXPIRED", "policy authorization has expired");
    }
    next.authorization = auth;
  }

  if (nextStatus === "dispatched") {
    if (!state.authorization || state.authorization.decision !== "allow") {
      throw new MissionTransitionError("AUTHORIZATION_REQUIRED", "mission cannot dispatch without authorization");
    }
    if (!state.authorization.expires_at || !Number.isFinite(Date.parse(state.authorization.expires_at)) || timestamp >= Date.parse(state.authorization.expires_at)) {
      throw new MissionTransitionError("AUTHORIZATION_EXPIRED", "policy authorization has expired before dispatch");
    }
    if (timestamp >= Date.parse(state.dispatch_expires_at)) {
      throw new MissionTransitionError("MISSION_EXPIRED", "dispatch request has expired");
    }
  }

  if (nextStatus === "accepted") {
    requireString(evidence.robot_id, "robot_id");
    next.robot_id = evidence.robot_id;
  }

  if (nextStatus === "completed") {
    if (evidence.pickup_confirmed !== true || evidence.delivery_confirmed !== true) {
      throw new MissionTransitionError("HANDOFF_CONFIRMATION_REQUIRED", "pickup and delivery confirmations are required");
    }
    requireString(evidence.delivery_evidence_ref, "delivery_evidence_ref");
    next.pickup_confirmed = true;
    next.delivery_confirmed = true;
    next.delivery_evidence_ref = evidence.delivery_evidence_ref;
  }

  if (nextStatus === "paused" && evidence.safe_stop_confirmed !== true) {
    throw new MissionTransitionError("SAFE_STOP_REQUIRED", "pause requires confirmation of the robot safe-stop state");
  }

  if (nextStatus === "cancelled" && state.status === "paused" && evidence.safe_stop_confirmed !== true) {
    throw new MissionTransitionError("SAFE_STOP_REQUIRED", "paused mission cancellation requires safe-stop confirmation");
  }

  if (TERMINAL.has(state.status)) {
    throw new MissionTransitionError("TERMINAL_STATE", "terminal mission cannot transition");
  }

  next.status = nextStatus;
  next.version = state.version + 1;
  next.updated_at = now;
  next.history = Object.freeze([
    ...state.history,
    Object.freeze({ status: nextStatus, at: now, evidence_ref: evidence.evidence_ref || null })
  ]);

  return Object.freeze(next);
}

export function isTerminalMissionStatus(status) {
  return TERMINAL.has(status);
}
