# Final assistant identity correction

The parent found a concrete counterexample to timestamp-only message binding:
an assistant tool reply and a textless final reply can share a timestamp.
The first implementation attached the final turn's statistics to the earlier
visible reply. The focused Hub regression failed before the fix: expected zero
statistics events, received one.

The unpublished native event now also carries `finalMessageIndex`, the one-based
position among completed assistant messages of that engine run. Hub counts the
same assistant boundaries and stores `engineTurn.messageIndex` on visible finals.
Store requires the position, timestamp, native turn and durable session to match.
The client `message.stats` DTO remains unchanged.

The negative textless-final case and the positive two-visible-finals case both
pass. The parser rejects missing, fractional and nonpositive positions. Engine
guards check position 2 across tool loops and same-millisecond replies.

## Current patch identity

- Original TPS SHA-256: `c1a22d2520e84f136aa91a770eb49bd42cfbcce57864bfa263e491f45bb08f65`.
- Patched TPS SHA-256: `c72d51910bf8e61452cc11d57702075be96d3b5e51c00c30678eb499f2551509`.
- Patch SHA-256: `fd1ff15e02777fc4af7cc7d3501bb54984a4cb53cd5d400ee8156ce75342d044`.
- These supersede the draft hashes in `engine-handoff.md`. No numbered candidate
  was built or replaced. Compaction revision 6 and production remain untouched.

## Verification

- `bun run typecheck`: exit 0.
- `bun test test/unit/turn-stats.test.ts test/unit/hub.test.ts test/unit/engine-turn-stats.test.ts`:
  185 passed, zero failed.
- Gateway source mutations: fresh seed 202581610, 12/12 killed.
- Engine patch source mutations: fresh seed 187868862, 16/16 killed.
- Native RPC and authenticated provider evidence remain pending on the final
  compaction-plus-TPS candidate.
