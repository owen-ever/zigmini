cd "$1"
bun test test/unit/security-scan-cli-report.test.ts test/unit/consent.test.ts test/unit/decision-recheck-answer.test.ts test/unit/question-deadlock.test.ts 2>&1 | grep -E '^\s*\(fail\)| pass$| fail$|^Ran'
for p in security-scan-cli:1361590222 consent:1421751757 decision-recheck-answer:2016534399 question-deadlock:2010836041; do n=${p%%:*}; s=${p##*:}; echo "== $n seed=$s"; ZGW_MUTATION_SEED=$s ZGW_MUTATION_EVIDENCE_DIR="$1/.omo/evidence/mutation-473-616-69251d04/after" bun run test:mutation $n 2>&1 | grep -E 'MUTATION_SEED|MUTATION_RESULT|MUTATION_RUN|"killedBy":null' | cut -c1-300; done
echo "== 616 status-before"; git status --porcelain --untracked-files=all test/fixtures .omo/evidence/mutation
bun run test:mutation engine-request-rules engine-turn-stats 2>&1 | grep -E 'MUTATION_RESULT|MUTATION_RUN'
echo "== 616 status-after"; git status --porcelain --untracked-files=all test/fixtures .omo/evidence/mutation
echo DONE
