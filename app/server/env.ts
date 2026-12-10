/**
 * A server setting from the environment: BARG_<name>, or VIRA_<name> as set
 * before Barg was renamed from Vira (December 2026).
 */
export function setting(name: string): string | undefined {
  return process.env[`BARG_${name}`] ?? process.env[`VIRA_${name}`];
}
