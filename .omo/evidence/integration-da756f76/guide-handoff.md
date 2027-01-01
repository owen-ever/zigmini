# The guide on "Sign in once more" (improvement 1061)

For the next agent. The code is `web/setup-guide.js` and `web/i18n/setup-guide.js`. `web/accounts.js` is unchanged.

## The state

- Page and id: `setup`, `accounts.oneMore`. `<html data-guide="accounts.oneMore">` names it on the page.
- Kind: `press`. The label is the usual one of a press; there is no second line.
- `when`: `[data-step="accounts"] [data-action="one-more"]`
- `target`: `[data-action="one-more"]`
- `clear` (the bubble keeps off): `[data-part="one-more"] p, [data-part="login-end-line"]`
- Place in the list: after every state of a running sign-in, before `accounts.failed` and `accounts.ready`.

## The texts

| Language | First line | Sentence |
|---|---|---|
| English | Press this button | On this plan, GPT answers only after one more sign-in. Sign in to the same ChatGPT account. |
| Korean | 이 버튼을 누르세요 | 이 요금제에서는 한 번 더 로그인해야 GPT가 답합니다. 같은 ChatGPT 계정으로 로그인하세요. |

The button itself says "Sign in once more" / "한 번 더 로그인" (`accounts.oneMore.button`).

`guide.setup.phone.enroll` in Korean now says: 폰의 앱에서 “QR로 등록”(Enroll with a QR code)을 누르고 카메라로 이 QR을 비추세요.

## How it should look

| Moment | On the page | The guide |
|---|---|---|
| The first sign-in ended, the account needs one more | the note and its button | `accounts.oneMore`, ring on "Sign in once more" |
| The once-more sign-in runs | no note, the sign-in panel | the state of its stage: `accounts.starting`, `accounts.method`, `accounts.open`, `accounts.waiting` and so on |
| It was cancelled or failed | the note is back; below it the sentence of the end and "Sign in again" | `accounts.oneMore` again, not `accounts.failed`; the bubble keeps off both sentences where it can |
| It ended well | "Signed in", no note | `accounts.ready`, ring on "Next" |
| An account without the flag | no note | as before: `accounts.ready`, or `accounts.failed` after a failure |
| Two accounts need it | two notes, two buttons | ring on the first button alone; after that account is done, on the other |

## Why it is so

- `accounts.failed` comes later because "Sign in again" (`web/accounts.js`, `endView`) sends the account's name without `oneMore`. For an account of the older way that is the same older sign-in, and GPT still does not answer after it.
- One selector cannot name the first of two buttons in a form that the fake document of the tests can read. So `paint` in `web/setup-guide.js` lights the first visible control of any `press`. All other press states have one control, so nothing changes for them.
- If a sign-in of another provider failed while the note stands, the guide points at "Sign in once more", not at that provider's "Sign in again". Both buttons work.

## Not done here

No browser was opened. The look on the real page, in both languages and at phone width, is still to be checked. The mutation suites `test/mutation/setup-guide-steps.test.ts` and `test/mutation/setup-guide-web.test.ts` were not run.
