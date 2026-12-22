/**
 * Pure degraded-mode policy model. Inputs are explicit dependency states; this
 * does not simulate real sockets, disks, processes, databases or networks.
 */
export function evaluateOperationalMode(dependencies = {}, action) {
  const d = {
    hospitalLan: true,
    postgres: true,
    objectStore: true,
    institutionalIdp: true,
    localWorker: true,
    partner: true,
    publicInternet: false,
    queueDepth: 0,
    maxQueueDepth: 100,
    ...dependencies
  };

  if (!Number.isInteger(d.queueDepth) || d.queueDepth < 0 || !Number.isInteger(d.maxQueueDepth) || d.maxQueueDepth < 1) {
    throw new TypeError("invalid_queue_capacity");
  }
  if (!d.hospitalLan) return { mode: "unavailable", permitted: false, state: "hospital_lan_unavailable", mayClaimCompletion: false };

  switch (action) {
    case "local_read":
      if (!d.postgres) return { mode: "degraded", permitted: false, state: "authoritative_store_unavailable", mayClaimCompletion: false };
      if (!d.institutionalIdp) return { mode: "degraded", permitted: false, state: "current_identity_authority_unavailable", mayClaimCompletion: false };
      return { mode: d.publicInternet ? "online" : "local_only", permitted: true, state: "local_read_available", mayClaimCompletion: true };

    case "durable_write":
      if (!d.postgres) return { mode: "degraded", permitted: false, state: "durable_store_unavailable", mayClaimCompletion: false };
      if (!d.institutionalIdp) return { mode: "degraded", permitted: false, state: "authorization_unavailable_fail_closed", mayClaimCompletion: false };
      return { mode: d.publicInternet ? "online" : "local_only", permitted: true, state: "local_transaction_available", mayClaimCompletion: true };

    case "evidence_capture":
      if (!d.postgres || !d.objectStore) return { mode: "degraded", permitted: false, state: "source_evidence_not_durably_preservable", mayClaimCompletion: false };
      if (!d.institutionalIdp) return { mode: "degraded", permitted: false, state: "capture_authorization_unavailable", mayClaimCompletion: false };
      return { mode: d.publicInternet ? "online" : "local_only", permitted: true, state: "source_and_metadata_durable_in_local_boundary", mayClaimCompletion: true };

    case "event_dispatch":
      if (!d.postgres) return { mode: "degraded", permitted: false, state: "outbox_unavailable", mayClaimCompletion: false };
      if (!d.localWorker) return { mode: "degraded", permitted: true, state: "outbox_pending_worker_unavailable", mayClaimCompletion: false };
      if (d.queueDepth >= d.maxQueueDepth) return { mode: "degraded", permitted: false, state: "queue_saturated_backpressure", mayClaimCompletion: false };
      if (!d.partner) return { mode: "degraded", permitted: true, state: "waiting_external_partner_unavailable", mayClaimCompletion: false };
      return { mode: d.publicInternet ? "online" : "local_only", permitted: true, state: "dispatch_available", mayClaimCompletion: true };

    case "public_cloud_call":
      return d.publicInternet
        ? { mode: "online", permitted: true, state: "public_endpoint_available", mayClaimCompletion: true }
        : { mode: "local_only", permitted: false, state: "public_internet_unavailable_local_core_unaffected", mayClaimCompletion: false };

    default:
      throw new TypeError(`unknown_operational_action:${action}`);
  }
}
