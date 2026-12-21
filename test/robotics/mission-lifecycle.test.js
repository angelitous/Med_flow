import test from "node:test";
import assert from "node:assert/strict";
import {
  createMissionState,
  transitionMission,
  MissionTransitionError,
  isTerminalMissionStatus
} from "../../simulation/robotics/mission-lifecycle.js";

const dispatch = {
  mission_id: "mission-0001",
  workflow_task_ref: "urn:medflow:workflow-task:task-0001",
  expires_at: "2026-12-21T10:10:00.000Z",
  authorization: {
    decision: "allow",
    policy_id: "facility-logistics-policy",
    policy_version: "1.0.0",
    authorization_ref: "urn:medflow:authorization:auth-0001",
    expires_at: "2026-12-21T10:10:00.000Z"
  }
};

test("cannot authorize a mission without a policy allow decision", () => {
  const initial = createMissionState({ ...dispatch, authorization: null }, "2026-12-21T10:00:00.000Z");
  assert.throws(
    () => transitionMission(initial, "authorized", {}, "2026-12-21T10:01:00.000Z"),
    error => error instanceof MissionTransitionError && error.code === "AUTHORIZATION_REQUIRED"
  );
});

test("dispatch requires current authorization", () => {
  const initial = createMissionState(dispatch, "2026-12-21T10:00:00.000Z");
  const authorized = transitionMission(initial, "authorized", {}, "2026-12-21T10:01:00.000Z");
  const sent = transitionMission(authorized, "dispatched", {}, "2026-12-21T10:02:00.000Z");
  assert.equal(sent.status, "dispatched");
  assert.equal(sent.version, 3);
});

test("expired policy authorization cannot be used at dispatch", () => {
  const initial = createMissionState(dispatch, "2026-12-21T10:00:00.000Z");
  const authorized = transitionMission(initial, "authorized", {}, "2026-12-21T10:01:00.000Z");
  assert.throws(
    () => transitionMission(authorized, "dispatched", {}, "2026-12-21T10:11:00.000Z"),
    error => error instanceof MissionTransitionError && error.code === "AUTHORIZATION_EXPIRED"
  );
});

test("expired dispatch cannot be sent", () => {
  const dispatchWithLongerAuthorization = {
    ...dispatch,
    authorization: {
      ...dispatch.authorization,
      expires_at: "2026-12-21T10:20:00.000Z"
    }
  };
  const initial = createMissionState(dispatchWithLongerAuthorization, "2026-12-21T10:00:00.000Z");
  const authorized = transitionMission(initial, "authorized", {}, "2026-12-21T10:01:00.000Z");
  assert.throws(
    () => transitionMission(authorized, "dispatched", {}, "2026-12-21T10:11:00.000Z"),
    error => error instanceof MissionTransitionError && error.code === "MISSION_EXPIRED"
  );
});

test("mission cannot complete without pickup and delivery evidence", () => {
  const initial = createMissionState(dispatch, "2026-12-21T10:00:00.000Z");
  const authorized = transitionMission(initial, "authorized", {}, "2026-12-21T10:01:00.000Z");
  const sent = transitionMission(authorized, "dispatched", {}, "2026-12-21T10:02:00.000Z");
  const accepted = transitionMission(sent, "accepted", { robot_id: "robot-01" }, "2026-12-21T10:02:30.000Z");
  const executing = transitionMission(accepted, "executing", {}, "2026-12-21T10:03:00.000Z");
  assert.throws(
    () => transitionMission(executing, "completed", { delivery_confirmed: true }, "2026-12-21T10:04:00.000Z"),
    error => error instanceof MissionTransitionError && error.code === "HANDOFF_CONFIRMATION_REQUIRED"
  );
});

test("completion requires both handoff confirmations and evidence", () => {
  const initial = createMissionState(dispatch, "2026-12-21T10:00:00.000Z");
  const authorized = transitionMission(initial, "authorized", {}, "2026-12-21T10:01:00.000Z");
  const sent = transitionMission(authorized, "dispatched", {}, "2026-12-21T10:02:00.000Z");
  const accepted = transitionMission(sent, "accepted", { robot_id: "robot-01" }, "2026-12-21T10:02:30.000Z");
  const executing = transitionMission(accepted, "executing", {}, "2026-12-21T10:03:00.000Z");
  const completed = transitionMission(executing, "completed", {
    pickup_confirmed: true,
    delivery_confirmed: true,
    delivery_evidence_ref: "urn:medflow:evidence:delivery:receipt-0001"
  }, "2026-12-21T10:04:00.000Z");
  assert.equal(completed.status, "completed");
  assert.equal(completed.delivery_confirmed, true);
  assert.equal(isTerminalMissionStatus(completed.status), true);
});

test("pause requires a confirmed safe stop", () => {
  const initial = createMissionState(dispatch, "2026-12-21T10:00:00.000Z");
  const authorized = transitionMission(initial, "authorized", {}, "2026-12-21T10:01:00.000Z");
  const sent = transitionMission(authorized, "dispatched", {}, "2026-12-21T10:02:00.000Z");
  assert.throws(
    () => transitionMission(sent, "paused", {}, "2026-12-21T10:02:30.000Z"),
    error => error instanceof MissionTransitionError && error.code === "SAFE_STOP_REQUIRED"
  );
});
