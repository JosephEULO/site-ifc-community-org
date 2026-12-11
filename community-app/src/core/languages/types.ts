/** Languages module: what the site offers and what each member chose (file 60: language_settings, account_settings). */
export interface LanguageConfig {
  /** The Languages module's own switch (Admin, Modules). Off: English only. */
  module: boolean;
  /** The languages members can pick (English always included). */
  languages: string[];
  /** The automatic translation switch (Admin, Languages). */
  autoTranslate: boolean;
  /** Both of the above are on. */
  translateOn: boolean;
}

export interface MyLanguage {
  /** The member's choice, or null for "follow my browser". */
  language: string | null;
  /** The member's "Translate posts automatically" switch (Settings). */
  autoTranslate: boolean;
}

export interface TranslationUsage {
  tokens: number;
  cap: number;
  /** Tokens a day one member's reading may use (file 60). */
  memberCap?: number;
  translations: number;
  refused: number;
  failures: number;
  saved: number;
}

export type LangResult<T> = { ok: true; value: T } | { ok: false; error: string };
