/** Both languages must define exactly the same keys; a missing Persian
 * string is a type error, not a silent English fallback. */
export function defineMessages<K extends string>(
  en: Record<K, string>,
  fa: Record<K, string>,
) {
  return { en, fa };
}
