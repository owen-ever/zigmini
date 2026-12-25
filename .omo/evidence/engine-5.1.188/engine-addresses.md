# 엔진을 두 곳에서 받기 (2026-12-24 10:20 KST)

진짜 엔진 파일(39,450,433바이트, sha256 `3ccf0a37…`)로 확인했습니다. npm과 GitHub에는 올리지 않았습니다. 이 맥 안의 임시 서버가 두 주소를 대신했습니다.

| 단계 | 결과 |
|---|---|
| `scripts/engine-pack.ts`로 npm 꾸러미 만들기 | 통과, 1.6초, 꾸러미 39,648,201바이트 |
| 두 주소에서 각각 받아 고정한 크기와 해시로 확인 | 둘 다 맞음 |
| npm 주소로 설치 | `omo 5.1.188-zgw.1 (engine: senpi 2026.12.23-4.zgw.1)`, 6.5초 |
| npm 주소가 404일 때 예비 주소로 설치 | 같은 버전, 3.5초 |
| 설치한 엔진에 `plugin/runtime/bunshin-ts/sdk.js` | 없음 |
| 남은 임시 폴더 | 없음 |

단위 시험: `engine-artifact-install` 16개, `engine-pack` 4개, `release-publish` 27개, `release-pack` 24개 통과. 변이 후보 전부: `engine-artifact-install` 71개 모두 잡음.
