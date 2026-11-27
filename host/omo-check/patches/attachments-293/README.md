# Unreleased attachment 293 engine candidate

This directory is a test candidate, not a release registration. The released
manifest, existing patches, compatibility pins, installer and build-ID code are
unchanged. Revision 4 is only the existing builder's nested directory label under
a task-owned, manifest-hashed root. Never install this candidate over a published
or installed engine.

## Reproduction

`test/fixtures/attachments/engine/candidate.ts` installs the stock
`omo-ai@5.1.51` package with the existing `installStock` (npm registry, or
`ZIGMINI_REGISTRY_URL`) as its input. It reads nothing from `.omo/evidence`
(bug 304), so a fresh clone, CI and another Mac build the same tree. It stages this manifest, the
unchanged baseline patches, the document patch and the agent tool authority patch, then calls the existing
`buildPatched(version, omoDir, patchDir)` with both directories explicit. The
builder checks fixed original and patched hashes. It never derives expected
hashes from the candidate it is checking.

Improvement 474: the agent tool authority patch (294) is applied last. The
shared `omo-5.1.51-agent-tool-authority.patch` was made against the baseline
patches without the document patch, and the builder matches hunks by exact line
number, so this folder keeps a copy whose hunk headers are moved to the lines
after the document patch. Its hunk bodies are the same as the shared patch. With
it, the candidate has the authority every installed engine must have
(`agent_tool_authority` in `src/engine/compat.json`), so managed agents in the
attachment tests run under a tool policy, as they do on an installed gateway.

The output is `<cache>/<manifest-sha>/omo/5.1.51-zgw.4`, where `<cache>` is
`ATTACHMENT_ENGINE_CACHE` or `zgw-attachment-engine` in the OS temp folder.
Importing `candidate-ready.ts` (or awaiting `buildCandidate()`) builds the
candidate once; later runs verify the fixed patched hashes. Importing
`candidate.ts` alone has no side effect. `ATTACHMENT_ENGINE_ROOT` uses an already built candidate instead.
Without network access and without that variable, the engine tests fail; they
are never skipped.
The source snippets in `document-content.js` and `document-content.types.txt`
are included in the frozen unified patch, not imported from this directory at
runtime. Changing a snippet requires updating that patch and its fixed manifest
hashes together.

From the task worktree:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="${TMPDIR:-/tmp}" LANG=en_US.UTF-8 \
  bun run heavy omo-check -- perl -e 'alarm shift; exec @ARGV' 600 \
  bun test/fixtures/attachments/engine/run.ts \
  bun test/fixtures/attachments/engine/candidate.ts
```

Use the same clean wrapper with the `test` slot for
`bun test test/contract/attachment-engine.contract.test.ts` and
`bun test test/unit/attachment-engine.test.ts`.
Use the separate `mutation` slot for
`bun test test/mutation/attachment-engine.test.ts`.
`ATTACHMENT_MUTATION_SEED` can reproduce a recorded seed when set after slot
acquisition. Normal mutation runs choose a new seed.
`fingerprint.ts` hashes the complete candidate tree and rejects escaping links.

## Engine boundary

RPC advertises `document_content_v1`. `prompt`, `steer` and `follow_up` accept the
approved PDF `DocumentContent`, owner metadata and client input identity.
Ingress checks PDF magic, original digest, size and exact attachment/grant
correlation. The persisted input is a `DocumentReference`; base64 is not stored
in admission, queue or transcript records. Compaction checkpoints retain
references and owner/input provenance even after the resident mirror is trimmed.
`append_session_entry` also accepts validated owner-document history for native
session replacement. Bare `append_user_message` cannot invent document
provenance; it remains text/image-only.

The gateway extension registers the resolver with
`pi.setDocumentResolver(resolve)`, either while the extension loads or later.
Only one extension owns it per session; another owner gets
`document_resolver_already_registered`. An in-process host may call
`AgentSession.setDocumentResolver(resolve)` directly.
The resolver receives the current native session/input identity, the originating
input ID, exact reference, selected model, mode and cancellation signal. It must
use the verified managed binding and active grant ledger. A filename, attachment
ID or callback registration is not authentication. No resolver means a typed
unavailable label; there is no implicit filesystem reader.

A ready resolver reply carries:

- Original SHA, the reader's **unchanged** representation SHA and grant revision.
- `payloadSha256`: SHA256 of UTF-8
  `JSON.stringify({content, coverage, ...(nextCursor === undefined ? {} : {nextCursor})})`.
  This delivery-envelope digest is separate from the native reader's complete
  prepared-text digest. T4's digest and cursor contracts are not redefined.
- The validated representation, coverage, optional opaque continuation and
  a conservative input-token estimate from the preparing service.

The native helper's internal scalar cursor is not this engine's opaque cursor.
T6 must translate it through its grant-bound cursor service and recheck the
reader's original/representation digest before constructing a delivery envelope.
The engine does not issue grants, inspect text-security holds, or implement HMAC.

`ready` is the resolver's complete-preparation prerequisite. `coverage` describes
only the current bounded delivery, not all prepared pages. A partial initial
delivery requires `nextCursor`, including OCR. The engine retains that opaque
cursor with the exact source/grant, representation digest and grant revision;
it does not fetch or concatenate subsequent chunks. Subsequent
`zgw_attachment_read` replies remain bounded text/image tool results, with T6
responsible for their cursor scope, range completion and release checks.
Non-native delivered `rendered-image` pages require exactly one actual image
block per declared page. Text coverage requires actual text that isn't only
whitespace after trimming, and a truly empty page uses `verified-blank`. The
aggregate text content is bounded to 48 KiB in UTF-8, not JavaScript characters.

Public OpenAI Responses and Anthropic Messages use top-level native PDF blocks.
Subscription requests use prepared text/images; text-only models use prepared
OCR text. Requests reselect their representation, including after reopen,
compaction and a provider change. Revoked/unavailable replies become typed
labels. `attachment_text_held` stops the request without content.

The engine bounds original bytes, base64, coverage, image count/bytes and
serialized requests. Native size/page/context overflow selects pages before a
provider dispatch where that representation fits. Provider errors carrying
document input do not retry an uncertain request. Claude document requests use a
fresh cold seed with all authorized document page images, rather than the old
eight-image history elision.

## Evidence boundaries

The contracts execute the candidate's native CLI runtime, RPC handler, durable
queue/transcript and compaction pipeline. Public and ChatGPT adapters use real
loopback HTTP with scripted model replies. Claude's actual adapter is exercised
at its SDK query/prompt boundary with scripted SDK replies; this is not proof of
Claude SDK-internal HTTP framing or real-model comprehension.

Prepared page/OCR inputs in these engine fixtures are synthetic representation
inputs. They are not evidence of PDFKit rendering or Vision recognition. Those
native operations remain T4's proof. Managed-call authentication and rotation
remain 292 T4-owned. The fixture's reopen/compaction checks do not claim that
unimplemented authentication integration ran. Gateway/T6 registration and final
combined-channel tests remain separate.

Primary provider documents read on 2026-11-06:

- `https://developers.openai.com/api/docs/guides/file-inputs`
- `https://platform.claude.com/docs/en/build-with-claude/pdf-support`

The local OpenAI serialized ceiling is 50,000,000 bytes, stricter than the
documented aggregate decoded-file limit after base64 expansion. The public
Anthropic ceiling is 128,000,000 bytes. Subscription input uses a conservative
24 MiB engine-request ceiling. These are payload checks, not live semantic
verification or authorization to call configured providers.
