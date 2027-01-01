// Types for new-module.mjs.
export function newModule(id: string, opts?: { label?: string; kind?: 'module' | 'feature'; parent?: string | null; group?: string; sample?: boolean; dir?: string; pendingFile?: string | null }): string;
