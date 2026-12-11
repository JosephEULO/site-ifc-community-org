/**
 * Words several Studio pages share (Languages module): project stages, need tags, formats and listing words.
 * The data keeps its English values (and toneFor still reads them); these only change what is shown.
 * Call them while rendering a component that uses useT, so they follow the language on screen.
 */
import { t } from '@/core/i18n';
import { STAGES, type NeedKey, type StageKey } from '@/core/projectsDir/types';

/** A project's stage in the language on screen. Old free-text stages that aren't one of the five stay as written. */
export function stageText(stage: string | undefined): string {
  if (!stage) return '';
  const known = STAGES.find((s) => s.label.toLowerCase() === stage.toLowerCase());
  return known ? t(`studio:terms.stage.${known.key}`) : stage;
}

/** One of the five stages, by its key. */
export function stageKeyText(key: StageKey): string {
  return t(`studio:terms.stage.${key}`);
}

/** A need tag ("Crew Needed"), or its short form ("Crew"). */
export function needText(key: NeedKey, short = false): string {
  return t(`studio:terms.need${short ? 'Short' : ''}.${key}`);
}

const FORMAT_KEYS: Record<string, string> = {
  Short: 'short', Feature: 'feature', Series: 'series', Anthology: 'anthology', Documentary: 'documentary',
  'Music Video': 'musicVideo', 'Web Series': 'webSeries', Other: 'other',
};

/** A project format ("Short", "Feature", ...). Anything else stays as written. */
export function formatText(format: string | undefined): string {
  if (!format) return '';
  const key = FORMAT_KEYS[format];
  return key ? t(`studio:terms.format.${key}`) : format;
}

/** "Remote", "Unpaid", "Paid" and the like. */
export function term(key: 'remote' | 'unpaid' | 'paid' | 'hybrid' | 'onSite' | 'online' | 'inPerson'): string {
  return t(`studio:terms.${key}`);
}

const KIND_KEYS: Record<string, string> = {
  Meetup: 'meetup', Workshop: 'workshop', Screening: 'screening', 'Rough Cuts': 'roughCuts', Panel: 'panel', Challenge: 'challenge',
};

/** An event's kind ("Meetup", "Workshop", ...) in the language on screen. */
export function kindText(kind: string | undefined): string {
  if (!kind) return '';
  const key = KIND_KEYS[kind];
  return key ? t(`studio:terms.kind.${key}`) : kind;
}

/** An Events page tab ("All Events", "Panels & Talks", ...) by its id. */
export function eventTabText(id: string): string {
  return t(`studio:terms.eventTab.${id}`);
}
