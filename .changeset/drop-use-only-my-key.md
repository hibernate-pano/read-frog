---
"@read-frog/extension": patch
---

fix(config): remove the dead `useOnlyMyKey` field

The field lost its last reader when provider resolution stopped borrowing another
provider: a feature runs on the id stored on that feature, or it reports that the
provider is missing. The switch had no UI either. It is gone from the schema, the
defaults and the v131→v132 migration, so a config that still carries it parses as
before and is stored back without it — the schema ignores unknown keys, and the
recovery pass only visits the sections the schema lists.
