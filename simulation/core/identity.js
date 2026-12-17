/**
 * Deterministic, in-memory identity simulator.
 * This is a test double. It is NOT an OIDC/SAML provider, signature verifier,
 * session service, or production authorization implementation.
 */
export class SyntheticIdentityProvider {
  #identities;
  #sessions = new Map();
  #trustedPrincipals = new WeakSet();
  #sequence = 0;

  constructor({ issuer = "https://idp.sim.medflow.invalid", audience = "medflow-core-sim", identities = [] } = {}) {
    this.issuer = issuer;
    this.audience = audience;
    this.#identities = new Map(identities.map(identity => [identity.id, structuredClone(identity)]));
  }

  issueSession(identityId, { now = 0, ttlMs = 60_000 } = {}) {
    const identity = this.#identities.get(identityId);
    if (!identity || identity.status !== "active") throw new Error("identity_not_active");
    if (!Number.isFinite(now) || !Number.isFinite(ttlMs) || ttlMs <= 0) throw new TypeError("invalid_session_time");
    const token = `sim-session-${++this.#sequence}`;
    const session = { token, identityId, issuer: this.issuer, audience: this.audience, issuedAt: now, expiresAt: now + ttlMs, revokedAt: null };
    this.#sessions.set(token, session);
    return Object.freeze({ token, expiresAt: session.expiresAt });
  }

  authenticate(token, { now = 0 } = {}) {
    const session = this.#sessions.get(token);
    if (!session) return { authenticated: false, reason: "unknown_or_forged_credential" };
    if (session.revokedAt !== null) return { authenticated: false, reason: "session_revoked" };
    if (!Number.isFinite(now) || now < session.issuedAt) return { authenticated: false, reason: "invalid_or_future_clock" };
    if (now >= session.expiresAt) return { authenticated: false, reason: "session_expired" };
    if (session.issuer !== this.issuer || session.audience !== this.audience) return { authenticated: false, reason: "issuer_or_audience_mismatch" };

    const identity = this.#identities.get(session.identityId);
    if (!identity || identity.status !== "active") return { authenticated: false, reason: "identity_suspended_or_missing" };
    const principal = Object.freeze({
      actorId: identity.id,
      actorType: identity.actorType ?? "user",
      tenantIds: Object.freeze([...(identity.tenantIds ?? [])]),
      facilitiesByTenant: Object.freeze(structuredClone(identity.facilitiesByTenant ?? {})),
      permissions: Object.freeze([...(identity.permissions ?? [])]),
      purposes: Object.freeze([...(identity.purposes ?? [])]),
      sessionId: session.token,
      expiresAt: session.expiresAt,
      issuer: session.issuer,
      audience: session.audience
    });
    this.#trustedPrincipals.add(principal);
    return { authenticated: true, principal };
  }

  revoke(token, { now = 0 } = {}) {
    const session = this.#sessions.get(token);
    if (!session || session.revokedAt !== null) return false;
    session.revokedAt = now;
    return true;
  }

  suspendIdentity(identityId) {
    const identity = this.#identities.get(identityId);
    if (!identity) return false;
    identity.status = "suspended";
    return true;
  }

  authorize(principal, { tenantId, facilityId, permission, purpose, now = 0 } = {}) {
    if (!principal || typeof principal !== "object" || !this.#trustedPrincipals.has(principal)) {
      return { allowed: false, reason: "untrusted_or_forged_principal" };
    }
    if (!Number.isFinite(now)) return { allowed: false, reason: "invalid_authorization_clock" };
    const session = this.#sessions.get(principal.sessionId);
    if (!session || session.revokedAt !== null) return { allowed: false, reason: "session_revoked_or_missing" };
    if (now < session.issuedAt) return { allowed: false, reason: "session_not_yet_valid" };
    if (now >= session.expiresAt || now >= principal.expiresAt) return { allowed: false, reason: "session_expired" };
    const identity = this.#identities.get(session.identityId);
    if (!identity || identity.status !== "active") return { allowed: false, reason: "identity_suspended_or_missing" };
    if (!tenantId || !facilityId || !permission || !purpose) return { allowed: false, reason: "incomplete_authorization_context" };
    if (!principal.tenantIds.includes(tenantId)) return { allowed: false, reason: "tenant_scope_denied" };
    if (!(principal.facilitiesByTenant[tenantId] ?? []).includes(facilityId)) return { allowed: false, reason: "facility_scope_denied" };
    if (!principal.permissions.includes(permission)) return { allowed: false, reason: "permission_denied" };
    if (!principal.purposes.includes(purpose)) return { allowed: false, reason: "purpose_of_use_denied" };
    return { allowed: true, reason: "authorized" };
  }
}
