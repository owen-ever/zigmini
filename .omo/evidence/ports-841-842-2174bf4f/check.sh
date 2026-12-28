#!/bin/zsh
# Work 2174bf4f: every unit test that reaches the changed files, the document tests, and the contract tests of an update.
cd ${0:A:h:h:h:h}
guards=$(grep -rlE 'cli/launchd|cli/messages|supervisor/|update/|runtime/slots|omo/generations|windows-guards|operator\.' test/unit --include='*.guards.ts' | xargs -n1 basename | sed 's/\.guards\.ts$//')
files=(${(f)"$({ grep -rlE 'cli/launchd|cli/messages|supervisor/|update/|runtime/slots|omo/generations|operator\.|CHANGELOG|patch-notes' test/unit --include='*.test.ts'
	for name in ${(f)guards}; do [[ -f test/unit/$name.test.ts ]] && echo test/unit/$name.test.ts; done; } | sort -u)"})
echo "$#files unit test files"
bun test $files; unit=$?
bun test ./test/contract/update-background.contract.test.ts ./test/contract/startup-generations.contract.test.ts; contract=$?
echo "CHECK unit=$unit contract=$contract"
exit $((unit + contract))
