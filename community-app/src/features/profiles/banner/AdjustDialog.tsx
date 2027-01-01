/**
 * Adjust banner / Adjust picture (profile banner v2): sliders for zoom, left-right, up-down and, for the banner, how dark
 * its overlay is. The banner behind the dialog follows the sliders as they move; Done saves, Reset puts the defaults
 * back, and closing without Done (Escape, the close button) leaves the saved look as it was. Keyboard friendly: each
 * slider is a native range input with its label and value.
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useId, useState } from 'react';
import { BANNER_LOOK_DEFAULTS, BANNER_LOOK_RANGES, clampLookValue, type BannerLook } from '@/core/profileBanner';
import { useT } from '@/core/i18n';

export type AdjustPart = 'banner' | 'picture';

export function AdjustDialog({ part, look, onPreview, onDone, onCancel, busy, errors }: {
  part: AdjustPart;
  look: BannerLook;
  /** Every slider move, so the banner shows it live. */
  onPreview: (next: BannerLook) => void;
  onDone: (next: BannerLook) => void;
  onCancel: () => void;
  busy?: boolean;
  errors?: readonly string[];
}) {
  const { t } = useT('profiles');
  const [draft, setDraft] = useState<BannerLook>(look);
  const ranges = BANNER_LOOK_RANGES[part] as Record<string, readonly [number, number]>;
  const keys = Object.keys(BANNER_LOOK_DEFAULTS[part]) as string[];
  const set = (next: BannerLook) => { setDraft(next); onPreview(next); };
  const change = (key: string, raw: string) => {
    const d = (BANNER_LOOK_DEFAULTS[part] as Record<string, number>)[key]!;
    set({ ...draft, [part]: { ...draft[part], [key]: clampLookValue(raw, ranges[key]!, d) } });
  };
  const title = part === 'banner' ? t('BannerV2.adjustBannerTitle') : t('BannerV2.adjustPictureTitle');
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onCancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col gap-3 overflow-y-auto border-t border-line bg-surface p-5 text-text shadow-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(92vw,26rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[14px] sm:border">
          <Dialog.Title className="text-[17px] font-bold">{title}</Dialog.Title>
          <Dialog.Description className="sr-only">{t('BannerV2.adjustHelp')}</Dialog.Description>
          {keys.map((key) => <Slider key={key} sideways={key === 'x'} label={t(`BannerV2.slider.${key}`)} value={(draft[part] as Record<string, number>)[key]!} range={ranges[key]!} onChange={(v) => change(key, v)} />)}
          {errors && errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          <div className="mt-1 flex justify-between gap-2">
            <button type="button" onClick={() => set({ ...draft, [part]: { ...BANNER_LOOK_DEFAULTS[part] } })}
              className="min-h-10 rounded-lg border border-line bg-surface-2 px-3.5 text-sm font-semibold text-text hover:border-tungsten">{t('BannerV2.reset')}</button>
            <button type="button" disabled={busy} onClick={() => onDone(draft)}
              className="min-h-10 rounded-lg bg-tungsten px-[18px] text-sm font-bold text-ink hover:brightness-110 disabled:opacity-60">{t('BannerV2.done')}</button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Slider({ label, value, range: [min, max], onChange, sideways }: { /** Moves the picture left and right, so it stays left to right in every language. */ sideways?: boolean; label: string; value: number; range: readonly [number, number]; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)_3rem] items-center gap-2.5 text-sm">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" dir={sideways ? 'ltr' : undefined} min={min} max={max} step={1} value={value} onChange={(e) => onChange(e.target.value)} className="w-full accent-[var(--color-tungsten)]" />
      <output htmlFor={id} className="text-end text-[13px] text-muted">{value}%</output>
    </div>
  );
}
