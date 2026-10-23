# Test-output formatting limitation

The first parent `test:all` and Android full-suite commands used an incorrectly escaped output redactor.
The shell received `s/Q$hE/~/g`, which replaced the letter `Q` in displayed test names instead of shortening the home path.
This filter runs after the test process; it does not change source, test input, assertions, pass/fail counts or exit codes.

The original local log files are retained. They are not verbatim test-name receipts.
Final results must use the unchanged exit codes, test counts, JUnit receipts and finding counts.
No successful suite is repeated solely to repair log formatting.
Any home paths in proposed evidence must still be removed before the fixed security scan; this output filter is not a security check.
