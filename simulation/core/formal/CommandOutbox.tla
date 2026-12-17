---------------- MODULE CommandOutbox ----------------
EXTENDS Naturals, FiniteSets, TLC
CONSTANT MaxVersion
ASSUME MaxVersion \in Nat \ {0}

VARIABLES version, outbox, published, inbox, effects, commands
vars == <<version, outbox, published, inbox, effects, commands>>

Init ==
  /\ version = 0
  /\ outbox = {}
  /\ published = {}
  /\ inbox = {}
  /\ effects = {}
  /\ commands = {}

Commit(command) ==
  /\ command \notin commands
  /\ version < MaxVersion
  /\ version' = version + 1
  /\ outbox' = outbox \cup {version + 1}
  /\ commands' = commands \cup {command}
  /\ UNCHANGED <<published, inbox, effects>>

Replay(command) ==
  /\ command \in commands
  /\ UNCHANGED vars

Publish(v) ==
  /\ v \in outbox
  /\ published' = published \cup {v}
  /\ UNCHANGED <<version, outbox, inbox, effects, commands>>

Consume(v) ==
  /\ v \in published
  /\ IF v = Cardinality(effects) + 1
        THEN /\ inbox' = inbox \cup {v}
             /\ effects' = effects \cup {v}
        ELSE /\ UNCHANGED <<inbox, effects>>
  /\ UNCHANGED <<version, outbox, published, commands>>

Crash == UNCHANGED vars

Next ==
  \/ \E command \in {"cmd-1", "cmd-2", "cmd-3"}: Commit(command)
  \/ \E command \in commands: Replay(command)
  \/ \E v \in outbox: Publish(v)
  \/ \E v \in published: Consume(v)
  \/ Crash

CommittedHasOutbox == {v \in 1..version: TRUE} \subseteq outbox
PublishedHasOutbox == published \subseteq outbox
ConsumedHasPublished == inbox \subseteq published
EffectHasInbox == effects \subseteq inbox
NoDuplicateEffect == Cardinality(effects) = Cardinality(inbox)
BoundedVersion == version \in 0..MaxVersion

Spec == Init /\ [][Next]_vars

THEOREM Spec => [](
  CommittedHasOutbox /\ PublishedHasOutbox /\ ConsumedHasPublished /\
  EffectHasInbox /\ NoDuplicateEffect /\ BoundedVersion
)
=============================================================================
