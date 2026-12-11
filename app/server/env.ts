/**
 * A server setting from the environment: SARV_<name>, or VIRA_<name> as set
 * while Sarv was called Vira (until December 2026).
 */
export function setting(name: string): string | undefined {
  return process.env[`SARV_${name}`] ?? process.env[`VIRA_${name}`];
}
