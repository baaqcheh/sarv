/**
 * A server setting from the environment: DAST_<name>, or VIRA_<name> as set
 * while Dast was called Vira (until December 2026).
 */
export function setting(name: string): string | undefined {
  return process.env[`DAST_${name}`] ?? process.env[`VIRA_${name}`];
}
