# Bug 397 reproduction table, before (origin/dev 8d5b7445) and after (fix/git-guard-eval-397)

The key in the inputs is the hooks path key; guard folders are fixture paths under /srv/fixture. Run with a scratch script that imports both modules.

| row | tool | expected | before | after | after matches |
| --- | --- | --- | --- | --- | --- |
| 1 | eval | pass | hooks_path_override | pass | yes |
| 2 | eval | pass | pass | pass | yes |
| 3 | eval | pass | hooks_path_override | pass | yes |
| 4 | eval | pass | hooks_path_override | pass | yes |
| 5 | eval | pass | git_config_environment | pass | yes |
| 6 | eval | pass | no_verify | pass | yes |
| 7 | eval | pass | guard_files_changed | pass | yes |
| 8 | eval | hooks_path_override | hooks_path_override | hooks_path_override | yes |
| 9 | bash | pass | pass | pass | yes |
| 10 | bash | pass | pass | pass | yes |
| 11 | bash | pass | git_config_environment | pass | yes |
| 12 | bash | pass | guard_files_changed | pass | yes |
| 13 | bash | hooks_path_override | hooks_path_override | hooks_path_override | yes |
| 14 | eval | hooks_path_override | pass | hooks_path_override | yes |
| d114ee2c | eval | pass | hooks_path_override | pass | yes |
MATRIX rows=15 wrong_after=0
