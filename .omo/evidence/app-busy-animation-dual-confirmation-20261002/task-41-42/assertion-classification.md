# Correction 42 assertion classification

Source before this delta: commit `97e8b4bc5a9f2fa99091944b373ce67de6c5c3df`, tree `1a1dabab759abe66821cfc68a40d4408d8f59032`.

## Replace: implementation-owned explanatory prose

| Prior line | Dependency | Stable evidence retained/replacement |
| --- | --- | --- |
| `ScreensTest.kt:1770` | `card-state` contains `불러오지 못했습니다` | Replace the text fragment with tagged `card-state` visibility. The same state remains proven by visible `card-retry`, two read-only choices, zero answer controls, zero submit controls, inert choice click, zero HTTP requests, and zero socket frames. |
| `ScreensTest.kt:1794` | `card-state` contains `기한은 지났지만` | Replace the text fragment with tagged `card-state` visibility. The expired/resume machine state remains proven by the `답변하고 이어가기` gesture selector, disabled submit before a pick, two enabled answer choices, and zero requests. |
| `ScreensTest.kt:1856` | `card-state` contains `승인 요청 기한이 지났습니다` | Replace the text fragment with tagged `card-state` visibility. Permission expiry remains proven by zero clickable old approval choices, three read-only choices, visible recheck, actual request-permission/recheck gestures, exact decision ID/revision/mode/null-response requests, distinct UUIDs, and zero socket frames. |
| `ScreensTest.kt:1900` | `card-state` contains `대체됐습니다` | Replace the text fragment with tagged `card-state` visibility. Replacement state remains proven by visible `card-replacement`, read-only old choices, zero old answer/recheck/submit controls, no old recorded answer, replacement navigation, fresh replacement identity/options, exact revision/mode/response request, and no socket frames. |

The previously corrected grouped-question assertions use the stable `decision-hint` tag for presence/absence and retain disabled/no-request plus exact typed request checks.

## Keep: behavior-bearing selectors and machine/payload values

- Action labels used to perform or scope real gestures (`답변하고 이어가기`, `새 승인 요청`, option labels) remain because the tests must drive the actual shipped controls.
- Fixture question, option-description, selected answer, and recorded-answer text remain because they prove unchanged payload rendering and typed response identity.
- Numeric badges, selected/enabled state, status tags, request mode/revision/UUID/body, decision IDs, HTTP request count, and socket-frame count remain machine-state assertions.
- Canonical transient/terminal labels already used as state values (`보내는 중…`, `전달 중`, `확인 중…`, delivered state) remain where they distinguish the status being rendered; they are not the four redundant explanatory dependencies cited by the gate.

No production abstraction or test-only helper is introduced. No test or behavior assertion is deleted, skipped, or weakened.
