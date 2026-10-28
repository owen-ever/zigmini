# GitHub Support 요청 초안 — 아직 전송하지 않음

## main이 확인할 실행 범위

제안하는 외부 행동은 GitHub Support 포털에 **아래 본문 한 건을 제출하는 것**입니다.
목적은 기존 재작성 전 이력을 유지하는 PR 1~19의 참조와 캐시를 GitHub가
처리할 수 있는지 심사받는 것입니다. 저장소 삭제·이전, 현재 브랜치·태그 재작성,
강제 push, 자격 증명 교체와 APK 삭제는 포함하지 않습니다.

지원팀이 관련 PR 참조를 제거하면 과거 PR diff를 볼 수 없게 될 수 있습니다.
지원팀이 PR 자체의 참조 해제·삭제를 처리할 가능성도 있습니다.
이 영향을 포함한 사용자 허가를 받아야 하며, 아직 허가나 전송은 없습니다.

원본 First Changed Commit(s) 출력을 회수하지 못했습니다.
아래 SHA는 문제 이력의 도달성 증거일 뿐 그 출력의 대체값이 아닙니다.
포크와 LFS의 현재 상태도 확인하지 않았습니다.
GitHub는 비민감 데이터 정리를 거절할 수 있고, 자격 증명 교체로 위험을
해소할 수 있는지 등을 자체 판단합니다. 접수·처리·성공을 약속하지 않습니다.
저장소 이전은 자동 대안이 아닙니다.

첨부는 제안하지 않습니다. 비공개 문자열 목록, 실제 탐지 값, 원본 세션,
원본 백업과 디버그 APK를 전송하지 않습니다.

## 제출할 영어 본문 초안

```text
Subject: Residual pre-rewrite PR references and cached views — owen-ever/zigmini-gateway

Repository: https://github.com/owen-ever/zigmini-gateway

Please assess this repository for removal of residual sensitive operator-data
references after an earlier history cleanup.

The owner completed a cleanup on October 20, 2026 at approximately 15:56 UTC
(October 21 at 00:56 KST), rewriting 91 branch heads and 34 tags. The original
completion record reported that the freshly fetched heads/tags were clean,
but 19 GitHub-managed PR head references still retained pre-cleanup history.
No Support purge was performed at that time.

The affected PRs in our preserved full-remote capture are:
#1, #2, #3, #4, #5, #6, #7, #8, #9, #10, #11, #12, #13, #14, #15, #16,
#17, #18 and #19 — 19 PRs in total.

Our October 23 capture contains 149 refs: 92 heads, 36 tags and 21 PR heads.
An unchanged local scanner reports 14,922 overlapping rule findings on that
complete input. This is not a count of unique secrets or locations.
The categories include private local account/home information, internal
addresses and device identifiers; no actual values are included here.

A separate diagnostic of the exact captured 128 heads/tags has zero findings
with identical rules, allowlist and private inputs. Shared Git objects have
identical path labels. All objects outside that clean set are reachable through
PRs #1–#19; PRs #20 and #21 add no objects outside it. Each affected PR contains
confirmed pre-cleanup offending commits. The complete-input gate still fails;
the subset result is not being presented as full clearance.

Known old commits demonstrating the residual reachability include:
2d1faa567a01188391f1c45615e488dc2e0ee0ef
58bf1bd7a181c87ddc2a8026a02ee9229b42c27e
fa13bb101c7ae9064fcc5e39f0f913dc7bb56bdc

First Changed Commit(s): unavailable from the retained original rewrite output.
These three witness commits are NOT represented as First Changed Commit(s).
We located the original cleanup session and backups, but did not recover the
documented NOTE output or an equivalent receipt. We have not rerun a rewrite
to manufacture replacement metadata. Please advise what alternative evidence
you require.

Please determine whether this operator-data exposure meets your sensitive-data
removal criteria. If eligible, please advise on dereferencing/removing the
affected PR references, purging cached commit views, and server-side garbage
collection. We understand this may make old PR diffs unavailable and may affect
the relevant PR records.

We have not established whether forks retain these objects, or whether the
earlier rewrite orphaned LFS objects. Please identify any checks or additional
evidence required before action. Historical debug APK assets are a separate,
currently unverified surface; this request does not authorize their deletion.

This request does not ask for repository migration, a new rewrite of current
branches/tags, or credential changes. If the exposure is ineligible for Support
removal, please explain the applicable limitation rather than taking another
action automatically.
```

## 근거와 제출 전 부족 정보

- 귀속 근거: `attribution-command4.md`, `attribution-proof-command4.json`.
- 원래 정리의 출처와 메타데이터 공백: `cleanup-provenance-command4.md`.
- 위 본문은 main의 내용 확인과 사용자 필수 허가를 기다리는 로컬 초안입니다.
- First Changed Commit(s), 포크, LFS와 자격 증명의 현재 상태가 미확인임을 본문에 남겼습니다.

공식 근거는 GitHub Docs의 "Removing sensitive data from a repository"입니다.
2026-10-23에 정적 페이지를 읽었습니다. 외부 전송은 하지 않았습니다.

```text
https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository
```
