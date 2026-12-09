# Stored-model display QA

Scope: the existing web agent editor's model row. Primary action: choose a checked replacement. Required content: saved provider/model, unavailable state, reason, next action and preservation statement. Existing styling and layout are reused; no new screen or CSS was added.

The actual renderEditorRow, modelSelection, modelSelectValue, widgetValue and setField implementations were rendered with the shipped stylesheet and dictionaries in a local fixture. It was not a screenshot mock. The fixture supplies only a saved Cursor CLI pair and one checked replacement.

Browser: owned Chrome, headless, muted, isolated profile. BrowserSkill doctor reported no daemon. Aside CLI was not used because it invokes an agent prompt. No user tabs or profiles were borrowed. Extension interference initially retired the owned target; the final captures used fresh owned tabs and completed all actions within each capture sequence.

## Captures

`visual/{en,ko}-{light,dark}-{desktop-1440,iphone-14}.png`: eight final captures. CSS viewport sizes are 1440x900 and 390x844; phone DPR is 3. Both preferred color schemes were exercised. The existing application stylesheet is fixed dark, so it remains dark under either system preference.

All eight captures were viewed. New warning text wraps without overlap or horizontal overflow. The selected saved option remains disabled and retains its exact provider/model. It is not offered as an actionable choice. Selecting `provider-a/fixture` updates the real editor state to that exact pair in both languages.

The full saved label is present in the native select's accessibility data; its closed native control may truncate long text at the existing width. The adjacent status line always states why it cannot be used and what to do.

## Android

No Android source changed. This tree has a global native model picker, not an agent definition editor. The stored-agent startup refusal is shown through the existing chat error event:

- `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:211` renders the event's message.
- `android/core/src/main/kotlin/dev/zigmini/core/strings/ChatStrings.kt:11` provides the English “Error:” / Korean “오류:” prefix.
- The gateway event includes the unchanged saved provider/model, code agent_model_lane_unsupported, and the localized plain-word explanation.

Android display evidence is this unchanged renderer plus the gateway event contract, not a new Android screenshot. The conditional Android build is not applicable because no Android code changed.

## Limits

This is functional and visual QA of the changed row, not a whole-application accessibility certification. Existing font/target dimensions were not changed. No independent subagent was used, as this executor was explicitly instructed not to delegate. All owned browser sessions and the local static fixture server were closed after capture.
