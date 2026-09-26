# zigmini-gateway 작업 규칙 (에이전트용)

- 게이트웨이 컨테이너를 다시 올릴 때는 `./deploy.sh`만 씁니다. `docker compose up --build`를 직접 돌리지 마세요. 테스트, 헬스체크, 롤백이 빠집니다.
- 웹 게이트웨이를 통해 이 리포를 고치는 중이어도 `./deploy.sh`를 돌려도 됩니다. 컨테이너가 바뀌는 몇 초 동안 연결이 끊기지만, 게이트웨이가 다시 뜨면서 이 작업에 다시 붙습니다. 배포가 끝나면 하던 일을 이어서 하세요.
- `./stop.sh`는 omo 브리지까지 꺼서 지금 돌고 있는 omo 작업도 죽입니다. 웹 게이트웨이 작업 중에는 돌리지 마세요.
- 서버 상태 점검은 `./doctor.sh`, 전체 켜기는 `./start.sh`입니다.
- 게이트웨이가 떠 있는 동안 호스트(macOS)에서 `~/.zigmini-gateway/gateway-data/gateway.sqlite`를 `sqlite3`나 다른 도구로 절대 열지 마세요. 도커 공유 폴더 너머에서는 SQLite WAL 이 공유되지 않아, 호스트 쪽 연결이 닫힐 때 컨테이너의 최근 기록이 사라지거나 DB 가 깨집니다(2026-09-26 실제로 두 번 발생). 조회·백업은 `docker compose exec -T gateway bun -e ...`로 컨테이너 안에서 하고, 백업 파일(`gateway-data/backups/*.sqlite`)은 다 만들어진 뒤에만 호스트에서 여세요. `./deploy.sh`가 교체 직전에 이렇게 백업합니다.
- 배경 설계와 이전 작업 기록: 게이트웨이 설계는 `docs/design-v0.md`에 있습니다. 그 바탕이 된 JARVIS 통신 구조 리서치는 `.omo/ulw-research/20260925-152742/`에 있고, 결론은 `SYNTHESIS.md`, 보고서는 `report.html`입니다. 리서치 목표와 진행 기록은 `.omo/ulw-loop/`, 하위 작업 지시와 결과는 `.omo/senpi-task/tasks/`에 있습니다. `.omo`에서 커밋할 것과 뺄 것은 `.gitignore`에 정해 두었습니다.
