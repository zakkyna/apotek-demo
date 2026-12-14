export function checkIntegrity(store: { all(table: string): any[] }): { ok: boolean; checkedAt: number; problems: any[]; count: number };
