/**
 * Exhaustive bounded state explorer for a two-aggregate-version outbox model.
 * This verifies the finite transition system encoded below, not PostgreSQL or
 * every possible implementation schedule.
 */
export function checkOutboxModel({ maxVersion = 2 } = {}) {
  if (!Number.isInteger(maxVersion) || maxVersion < 1 || maxVersion > 4) throw new TypeError("maxVersion must be between 1 and 4");
  const initial = { version: 0, outbox: [], published: [], inbox: [], effects: [], commands: [] };
  const keyOf = state => JSON.stringify({
    version: state.version,
    outbox: [...state.outbox].sort((a,b)=>a-b),
    published: [...state.published].sort((a,b)=>a-b),
    inbox: [...state.inbox].sort((a,b)=>a-b),
    effects: [...state.effects].sort((a,b)=>a-b),
    commands: [...state.commands].sort()
  });
  const clone = state => ({ ...state, outbox: [...state.outbox], published: [...state.published], inbox: [...state.inbox], effects: [...state.effects], commands: [...state.commands] });
  const subset = (left, right) => left.every(value => right.includes(value));
  const checkInvariant = state => {
    const committed = Array.from({ length: state.version }, (_, i) => i + 1);
    return subset(committed, state.outbox) &&
      subset(state.published, state.outbox) &&
      subset(state.inbox, state.published) &&
      subset(state.effects, state.inbox) &&
      new Set(state.effects).size === state.effects.length;
  };
  const queue = [initial];
  const seen = new Set([keyOf(initial)]);
  let transitions = 0;
  let counterexample = null;

  while (queue.length) {
    const state = queue.shift();
    if (!checkInvariant(state)) { counterexample = state; break; }
    const nextStates = [];

    // Commit aggregate update and outbox insertion atomically.
    if (state.version < maxVersion) {
      const next = clone(state);
      const version = state.version + 1;
      next.version = version;
      next.outbox.push(version);
      next.commands.push(`cmd-${version}`);
      nextStates.push(next);
    }

    // Replaying an already applied command is a no-op (idempotency).
    for (const command of state.commands) nextStates.push(clone(state));

    // Publish each committed event; duplicate publish is allowed.
    for (const version of state.outbox) {
      const next = clone(state);
      if (!next.published.includes(version)) next.published.push(version);
      nextStates.push(next);
    }

    // Consume only the next aggregate version; repeated delivery is a no-op.
    const nextExpected = state.effects.length + 1;
    for (const version of state.published) {
      const next = clone(state);
      if (version === nextExpected && !next.inbox.includes(version)) {
        next.inbox.push(version);
        next.effects.push(version);
      } else if (next.inbox.includes(version)) {
        // Duplicate delivery acknowledged without a second business effect.
      } else {
        // Out-of-order event is deferred; no state mutation.
      }
      nextStates.push(next);
    }

    // Crash before commit / after commit before acknowledgement: stutter steps.
    if (state.version > 0) nextStates.push(clone(state));

    for (const next of nextStates) {
      transitions += 1;
      const key = keyOf(next);
      if (!seen.has(key)) { seen.add(key); queue.push(next); }
    }
  }

  return {
    bounded: true,
    maxVersion,
    statesExplored: seen.size,
    transitionsExplored: transitions,
    invariant: "CommittedHasOutbox && PublishedHasOutbox && ConsumedHasPublished && EffectHasInbox && NoDuplicateEffect",
    passed: counterexample === null,
    counterexample
  };
}
