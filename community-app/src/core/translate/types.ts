export type TranslateKind = 'post' | 'comment' | 'message' | 'lounge' | 'profile' | 'listing' | 'event' | 'project';

export interface TranslateItem {
  kind: TranslateKind;
  id: string;
  field: string;
}

export type TranslateStatus = 'ok' | 'same' | 'unknown' | 'unavailable' | 'off' | 'missing';

export interface TranslateAnswer extends TranslateItem {
  status: TranslateStatus;
  text?: string;
  from?: string;
}
