/**
 * Migration script from v097 to v098.
 *
 * 本 fork 已移除赞助商种子，保留本步只为迁移链连续。
 *
 * Upstream v098 seeded a sponsor's provider into every existing profile. This
 * fork ships no sponsor and no built-in provider list, so there is nothing to
 * seed: the step is a pass-through. It stays in the chain because the registry
 * built in `migration.ts` requires one script per version from v1 to the
 * current one.
 *
 * IMPORTANT: This is a frozen snapshot. It imports nothing from the evolving
 * application code.
 */

export function migrate(oldConfig: any): any {
  return oldConfig
}
