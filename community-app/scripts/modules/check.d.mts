// Types for check.mjs.
export function checkModules(opts?: { dir?: string; catalog?: Array<{ id: string; level?: string }>; imports?: boolean }): Promise<string[]>;
