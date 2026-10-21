# Android source mutation analysis

The first random run, seed 2247071660308878, failed with five survivors.
The parent inspected the compiled `TurnStatsKt` with `javap -c -p` in the
existing Android toolchain image. It did not change the common mutator.

Documented equivalent mutations in `TurnStatsGuardTest.kt`:

- Early null returns: the selected instruction already has `ACONST_NULL` on
  the stack; replacing its return value with null does not change the result.
- The two `isNotBlank` true constants cross a `GOTO` and a `NOP` before `IFEQ`.
  Both 1 and 2 take the same nonzero branch. The common zero-test detector does
  not skip that `NOP`, so this class records the exact sites.
- `ArrayList` initial capacity 3 changed to 2 or 4: all elements are still added;
  only allocation changes.
- The placeholder limit argument to `joinToString$default` is replaced by -1
  because mask 62 supplies the default. Mutating the ignored argument changes
  no output.
- `String.format` uses one conversion and ignores the extra null argument from
  enlarging its vararg array from one to two elements.
- In the spoken description only, changing default mask 62 to 63 selects the
  default comma-space separator, identical to its explicit separator.

The all-candidate run with seed 2247362842856301 then found one real coverage
gap: changing the finite-number comparison from `abs(value) > Double.MAX_VALUE`
to `>=` rejected the largest finite double. The parent added that boundary
input to the existing parser guard. It was not excluded as equivalent.

Final all-candidate run: seed 2247641962494094, `BUILD SUCCESSFUL`, exit 0.
The exact candidate/exclusion/kill list is in the corresponding retained
`mutation/android-turn-stats-...-seed2247641962494094.txt` file.
All-candidate order is shuffled with the fresh seed. Default runs still sample
16 source/bytecode mutations. Earlier failed-run evidence is retained.
