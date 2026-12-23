// Types for i18n-pending.mjs.
export const PENDING_FILE: string;
export type Pending = Record<string, string[]>;
export function readPending(file?: string): Pending;
export function writePending(list: Pending, file?: string): void;
