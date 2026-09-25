# zigmini-gateway 작업 규칙 (에이전트용)

- 게이트웨이 컨테이너를 다시 올릴 때는 `./deploy.sh`만 씁니다. `docker compose up --build`를 직접 돌리지 마세요. 테스트, 헬스체크, 롤백이 빠집니다.
- 웹 게이트웨이를 통해 이 리포를 고치는 중이어도 `./deploy.sh`를 돌려도 됩니다. 컨테이너가 바뀌는 몇 초 동안 연결이 끊기지만, 게이트웨이가 다시 뜨면서 이 작업에 다시 붙습니다. 배포가 끝나면 하던 일을 이어서 하세요.
- `./stop.sh`는 omo 브리지까지 꺼서 지금 돌고 있는 omo 작업도 죽입니다. 웹 게이트웨이 작업 중에는 돌리지 마세요.
- 서버 상태 점검은 `./doctor.sh`, 전체 켜기는 `./start.sh`입니다.
- 배경 설계와 이전 작업 기록: 게이트웨이 설계는 `docs/design-v0.md`에 있습니다. 그 바탕이 된 JARVIS 통신 구조 리서치는 `.omo/ulw-research/20260925-152742/`에 있고, 결론은 `SYNTHESIS.md`, 보고서는 `report.html`입니다. 리서치 목표와 진행 기록은 `.omo/ulw-loop/`, 하위 작업 지시와 결과는 `.omo/senpi-task/tasks/`에 있습니다. `.omo`에서 커밋할 것과 뺄 것은 `.gitignore`에 정해 두었습니다.
