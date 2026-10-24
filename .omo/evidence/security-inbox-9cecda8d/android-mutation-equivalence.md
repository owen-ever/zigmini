# Android security mutation equivalence

Initial seed 2453659241813534 selected 20 of 70 candidates after 14 existing
compiler-metadata exclusions. One mutant survived:
`securityCanonicalComplete@IFEQ#1:negate`.
The failed run and all selected mutants remain in
`mutation/android-security-holds-20261024-061939-seed2453659241813534.txt`.

The parent inspected the actual compiled `SecurityHoldsKt.class` with the
existing Docker toolchain's `javap -c -p`. Relevant offsets:

```text
10: Collection.isEmpty()
23: ifeq 124                 // the outer not-empty guard
34: instanceof Collection
37: ifeq 56                  // IFEQ #1, the surviving mutation
44: Collection.isEmpty()
49: ifeq 56
52: iconst_1
53: goto 117
56: Iterable.iterator()
```

The parameter is a stable List, hence a Collection. Empty lists return before
offset 34. For a nonempty list, the original path reaches the iterator through
offset 49. Negating offset 37 jumps directly to that same iterator. Both paths
test every element and return the same value. A List whose isEmpty method changes
its answer between these immediate reads is outside this pure-state helper's
input contract.

Only this exact method/opcode/ordinal mutation is added to the existing exclusion
map. No product source, assertion or candidate class is removed. Fresh-seed
execution and the full Android gate are still required.
