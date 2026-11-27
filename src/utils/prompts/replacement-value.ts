/**
 * The replacement value for a prompt placeholder that has no usable value.
 *
 * Deliberately dependency-free: no imports, no browser API, no `import.meta`.
 * The offline evaluation harness loads this module on its own in a plain Node
 * process, so it must run outside the extension.
 *
 * It used to live in `prompts/translate.ts`, which imports the browser storage
 * (`@/utils/config/storage`). One five-line pure function in that module was
 * enough to drag the whole subtitle prompt path out of reach of the harness,
 * which then had to fall back to a prompt the product never sends (ADR-001,
 * "M1 实测：解析侧守住了，prompt 侧没守住"). Moving it here keeps the function
 * byte-identical while leaving the subtitle prompt path loadable.
 */
export function resolvePromptReplacementValue(
  value: string | null | undefined,
  fallback: string,
): string {
  return typeof value === "string" && value.trim() !== "" ? value : fallback
}
