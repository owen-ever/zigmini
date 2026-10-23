# Authorized fourth subscription attempt

Monitor `mon_AAT8GZRFW5JR0ATT`, terminal `bash_201`, exit 0.
The required confirmation and exact additional budget are preserved in
`attempt-4-authorization.md`. The original three receipts remain unchanged.

`attempt-4.json` records actual `anthropic-subscription` model
`claude-haiku-5-5`, immutable candidate `5.1.35-zgw.8`, and the app prompt surface.
The native stream used one managed account from the memory-only auth store.
The actual SDK boundary admitted one query, one turn and no tools, with thinking
explicitly disabled and requested output limited to 512 tokens.

The assistant stopped normally, with no error/refusal and **419 output tokens**.
The native structured statistics matched the stored gateway `message.stats`
event at message sequence 8:

- Model processing time: `488.2093329999998` milliseconds.
- Cache hit rate: `0` percent.
- TPS: absent. The measured model interval was below the preserved 500 ms
  minimum; the engine correctly omitted the rate rather than manufacturing one.

This proves a real subscription response, measured time/cache transport and
the short-window omission path. It is not evidence of a numeric live TPS value.
Numeric TPS calculation/display is covered separately by controlled engine
guards, native synthetic-SSE contracts and actual web/Android screen captures.
No generic TPS notification was emitted.

The focused pre-call typecheck and two offline boundary contracts passed under
`mon_KYDG94710075P3EH` / `bash_199`. Those tests made no provider request.
The live harness reports `cleaned: true`; the parent's subsequent process-table
check found no owned TPS probe/server/browser or candidate-root process.

All four authorized reservations are now consumed. No additional call is needed
or authorized. The original cause of attempt 3's 644-token usage remains unproven;
this passing attempt does not retroactively erase its failure.
