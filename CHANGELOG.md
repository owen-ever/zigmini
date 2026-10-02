# Changelog

## Unreleased

- Record native session parking receipts on gateway stdout before main/work dispatch, with bounded source and connection identifiers and hashed session paths. These operational records do not open sessions or change UI delivery.

- Preserve existing native session model, thinking, and auto-compaction controls when a gateway restart or subsequent command reattaches a conversation or work. Fresh sessions still receive gateway defaults, and explicit model selection remains effective.
- Apply saved model defaults through native creation-only options so persisted conversations and works retain their model and thinking after idle eviction. Recovery keeps native's effective auto-compaction setting. Native 5.0.1 does not persist a session-only compaction override, so an override lost during native eviction cannot be restored by the gateway.
- Synchronize the session-controls regression with the native onboarding bootstrap turn instead of racing its delayed provider request in CI.
