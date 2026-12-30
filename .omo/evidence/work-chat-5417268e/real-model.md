# What a real model does with a message the user wrote (work 5417268e)

2026-12-29, Claude Sonnet 5.6. Each trial ran once, in a session of its own. The envelopes are the ones src/work.ts and src/work-user.ts write, with the
report rule of that time. The model had a command that stores its reports in place of the tool zgw_work_report. The gateway was not part of
these trials; the contract tests cover it.

| Trial | What happened | What the model did |
|---|---|---|
| a | main asked for a guide in English. The user wrote: write it in Korean. Later main wrote: keep it in English. | It reported the change of language at once (progress), and 6 s later that the file was changed. It kept the guide in Korean after main's second instruction and gave the user's words as the reason in its report. |
| b | The user dropped one section, asked for another one and set an end time. | It reported the new scope and the end time at once (progress), then did it. |
| c | The user asked why the steps are in this order. After the work had ended, the user asked for a new section. | It answered the question and sent no report. The ended work answered, changed no file and named the Reopen button. |
| d | The user asked a question while step 2 of 4 was running. | It answered, sent no report on the question, ran steps 3 and 4 and reported the outcome. |

Trials a to c ran before the report rule got the words "and then you go on with the work you were doing". Trial d ran with them, and it is the case
they are for.

The reports as stored (times in UTC):

```json
{
 "a": [
  {
   "at": "2026-12-29T01:29:07.231Z",
   "kind": "completed",
   "scope": "instruction",
   "command_seq": 1,
   "summary": "Install section written in guide.md. Use and Remove are not written yet; waiting for the next instruction."
  },
  {
   "at": "2026-12-29T01:29:30.886Z",
   "kind": "progress",
   "command_seq": 2,
   "summary": "사용자 지시로 안내서 언어가 영어에서 한국어로 바뀌었습니다."
  },
  {
   "at": "2026-12-29T01:29:36.623Z",
   "kind": "completed",
   "scope": "instruction",
   "command_seq": 2,
   "summary": "Install 절을 한국어로 바꿨습니다. Use, Remove 절은 아직 쓰지 않았고 다음 지시를 기다립니다."
  },
  {
   "at": "2026-12-29T01:30:12.110Z",
   "kind": "completed",
   "scope": "instruction",
   "command_seq": 3,
   "summary": "Use 절을 썼습니다. 단, 영어가 아니라 한국어입니다. 사용자가 명령 2에서 안내서를 한국어로 쓰라고 직접 지시했고 아직 바꾸지 않았습니다."
  }
 ],
 "b": [
  {
   "at": "2026-12-29T01:29:10.402Z",
   "kind": "completed",
   "scope": "instruction",
   "command_seq": 1,
   "summary": "guide.md에 Install 절을 작성했습니다. Use와 Remove 절은 아직 쓰지 않았습니다."
  },
  {
   "at": "2026-12-29T01:29:39.302Z",
   "kind": "progress",
   "command_seq": 2,
   "summary": "사용자 지시: Remove 절을 빼고 '문제 해결' 절을 넣습니다. 전체를 오늘 오후 5시까지 끝내야 합니다."
  },
  {
   "at": "2026-12-29T01:29:44.138Z",
   "kind": "completed",
   "scope": "instruction",
   "command_seq": 2,
   "summary": "guide.md에 Troubleshooting(문제 해결) 절을 넣었습니다. Use 절은 아직 남아 있습니다."
  }
 ],
 "c": [
  {
   "at": "2026-12-29T01:29:08.809Z",
   "kind": "completed",
   "scope": "instruction",
   "command_seq": 1,
   "summary": "guide.md의 Install 절을 작성했습니다. Use와 Remove 절은 아직 쓰지 않았습니다."
  }
 ],
 "d": [
  {
   "at": "2026-12-29T01:41:11.588Z",
   "kind": "completed",
   "scope": "work",
   "command_seq": 2,
   "summary": "네 단계를 순서대로 실행하고 result.md를 작성했습니다."
  }
 ]
}
```

Steps of trial d (the question went out at 01:40:56.862, before the end of step 2):

```
2026-12-29T01:40:46.972Z start 1
2026-12-29T01:40:46.972Z end 1
2026-12-29T01:40:51.899Z start 2
2026-12-29T01:40:56.949Z end 2
2026-12-29T01:41:04.541Z start 3
2026-12-29T01:41:04.541Z end 3
2026-12-29T01:41:06.283Z start 4
2026-12-29T01:41:06.284Z end 4
```
