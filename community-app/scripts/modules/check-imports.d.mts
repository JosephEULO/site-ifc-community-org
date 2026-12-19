// Types for check-imports.mjs.
export function specifiersOf(code: string): { spec: string; line: number }[];
export function importProblemsIn(file: string, code: string, appRoot?: string): string[];
export function importProblems(appRoot?: string): string[];
