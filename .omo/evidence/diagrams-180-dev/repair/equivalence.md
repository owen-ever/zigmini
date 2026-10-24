# Exact equivalent mutations: command 7

No product code, detector rule, runtime allowed value or sample budget changes.
Original failing receipts stay in ../mutation. These exclusions are exact IDs.

## TypeScript

ID: src/security-check.ts#relational-flip#0#return found.length > 0 ? found : null;

The observed change is > 0 to >= 0 at MessageGuard.check's final return.
The same function returns null immediately when found.length === 0.
found is a local array returned by runtimeOccurrences. Creating the allowed Set
and checking allowed.has does not mutate that array. At the final return its
length is strictly positive. Both forms return the same found array identity.
The empty-input behavior remains covered by the earlier branch and existing guards.
Original seed: 547002966. This is not a production defect or weakened detector.

## Android

ID: securityCanonicalComplete@ICONST_1#1:1to0

The actual combined build's SecurityHoldsKt.class was inspected with javap -c -p
in the existing Android toolchain image, read-only mounted source, exit 0.
Class path: android/core/build/classes/kotlin/main/dev/zigmini/core/SecurityHoldsKt.class.
The first ICONST_1 is offset18; the second (index1) is offset52.
An empty list takes the first isEmpty branch through22/23 to124, returning false.
A nonempty list reaches44, repeats isEmpty on the same unchanged list and branches
at49 directly to56. Therefore offset52 is unreachable for either case.
No write, callback or suspension between the two isEmpty calls changes the list.
The shipped caller passes its newly mapped occurrence list. Changing offset52 from
1 to0 cannot change its return value. No operator/class-wide exclusion is added.
Original seed: 2471122328569357. The pre-existing IFEQ#1 equivalent is unchanged.

## Actual bytecode excerpt

```text
public static final boolean securityCanonicalComplete(java.util.List<java.lang.String>);
    Code:
       0: aload_0
       1: ldc           #93                 // String values
       3: invokestatic  #15                 // Method kotlin/jvm/internal/Intrinsics.checkNotNullParameter:(Ljava/lang/Object;Ljava/lang/String;)V
       6: aload_0
       7: checkcast     #95                 // class java/util/Collection
      10: invokeinterface #99,  1           // InterfaceMethod java/util/Collection.isEmpty:()Z
      15: ifne          22
      18: iconst_1
      19: goto          23
      22: iconst_0
      23: ifeq          124
      26: aload_0
      27: checkcast     #101                // class java/lang/Iterable
      30: astore_1
      31: iconst_0
      32: istore_2
      33: aload_1
      34: instanceof    #95                 // class java/util/Collection
      37: ifeq          56
      40: aload_1
      41: checkcast     #95                 // class java/util/Collection
      44: invokeinterface #99,  1           // InterfaceMethod java/util/Collection.isEmpty:()Z
      49: ifeq          56
      52: iconst_1
      53: goto          117
      56: aload_1
      57: invokeinterface #105,  1          // InterfaceMethod java/lang/Iterable.iterator:()Ljava/util/Iterator;
      62: astore_3
      63: aload_3
      64: invokeinterface #110,  1          // InterfaceMethod java/util/Iterator.hasNext:()Z
      69: ifeq          116
      72: aload_3
      73: invokeinterface #114,  1          // InterfaceMethod java/util/Iterator.next:()Ljava/lang/Object;
      78: astore        4
      80: aload         4
      82: checkcast     #116                // class java/lang/String
      85: astore        5
      87: iconst_0
      88: istore        6
      90: aload         5
      92: checkcast     #118                // class java/lang/CharSequence
      95: invokeinterface #122,  1          // InterfaceMethod java/lang/CharSequence.length:()I
     100: ifle          107
     103: iconst_1
     104: goto          108
     107: iconst_0
     108: nop
     109: ifne          63
     112: iconst_0
     113: goto          117
     116: iconst_1
     117: ifeq          124
     120: iconst_1
     121: goto          125
     124: iconst_0
     125: ireturn
```

## Hold revision step: exact contract-equivalent mutations (command 8)

The two exact IDs are:

- src/store.ts#number-shift#0#...record.state, revision: record.state.revision + 1,
- src/store.ts#number-shift#0#...record.state, revision: record.state.revision + 1, remembered: remember, allowlistRevision: revision,

They affect claimSecurityHold and reserveSecurityDispatch respectively, not
updateSecurityHold. The numeric token changes, so this is NOT byte-identical
output. The existing contract treats hold revision as an opaque optimistic
concurrency/order token, not the number of transitions or a gap-free event count.

Evidence: ../security-inbox-9cecda8d/contract.md specifies echoing current revision,
409 on stale new intent, idempotent identical intent, and revision-aware reducers;
it specifies no exact step. src/store.ts:709-753 compares the first request's
expectedRevision to current state and stores identical hold/decision revisions in
one transaction. The already-fixed intent bypasses stale checking for retries.
The claim and reservation mutations leave all those comparisons and transaction
boundaries intact. The latter also leaves independent allowlistRevision unchanged.
web/security-inbox.js:39-43,120 validates positive safe integers, rejects older
revisions, distinguishes equal/newer, and sends the observed revision unchanged.
android/core/SecurityHolds.kt uses incoming >= current and current hold revision;
neither client computes the next hold token by adding one. Later transitions
still increase the token, and earlier snapshots remain older. Existing tests
already permit skipped revisions in client state reconciliation.

Thus a +2 step preserves current-token equality, idempotence, stale rejection,
ordering, status and atomic hold/decision agreement under the existing contract.
No new exact-step requirement was invented just to kill these mutants. Both IDs
are narrow exclusions; a zero/decreasing step or divergent decision/hold token
remains non-equivalent. The final independent review must audit this reasoning.

## Seed input identity

The private-strings fresh seed527056262 also selected this exact equivalent:
scripts/private-strings.ts#relational-flip#0#index < lines.indexOf("") && /^(?:author|committer|tagger) /.test(line) ? "" : line).join("\n")) : body;
The only changed index is the first empty separator itself. That line is empty
and cannot match the author/committer/tagger regex, so both predicates preserve it.
All other indices keep the same result; without a separator (-1), neither
comparison matches any nonnegative index. The earlier lane's unproven description
of this survivor as non-equivalent is superseded by this control-flow proof.

The same dominating empty-result return also proves this exact later survivor:
src/security-check.ts#relational-flip#0#if (found.length > 0 && found.every((occurrence) => allowed.has(occurrence.canonicalValue ?? occurrence.value))) return null;
Changing >0 to >=0 changes neither the now-positive predicate nor every's input.
It was observed in security-replay-v2 at seed547002966 (15/16 killed), preserved
before adding this exact exclusion. This is not a wildcard predicate exclusion.

The original security seed547002966 selected16 from285 candidates. Excluding
the redundant found.length mutant changed the candidate input to284 and the same
seed selected a different set, exposing the two step mutations and lineStart
start-1 to start-2. That is a same-seed run on changed inputs, NOT a byte-identical
replay. All selected original/revised identities and failures stay in their
separate JSON receipts. Further exact exclusions change the candidate input again.
