# QA-T25-A, attempt 2

No new adversarial case. Attempt-1 A.md stays valid, and the verifier confirmed it on the real gateway (forged policy-ack refused, no grant from YAML/skills/model name, forged client values ignored). The attempt-2 guard adds the adversarial report shapes for the skill parser (malformed entries and lists, a null report, non-string SHA/manifest values, a not-ready report carrying entries); none of them shows an applied skill (H.md).
