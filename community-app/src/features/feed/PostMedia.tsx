import clsx from 'clsx';
import { AnimatePresence, m } from 'motion/react';
import { useState } from 'react';
import type { PostMedia as Media } from '@/core/types';
import { Icon, Pill, Still } from '@/design-system';
import { PrivateImage } from '@/features/media/PrivateImage';
import { StreamVideo } from '@/features/media/StreamVideo';
import { useT } from '@/core/i18n';

function MockVideoNotice({ onClose }: { onClose: () => void }) {
  const { t } = useT('feed');
  return (
    <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 grid place-items-center bg-black/80 p-6 text-center" role="status">
      <div>
        <p className="font-display text-2xl text-white">{t('MockVideoNotice.title')}</p>
        <p className="mt-1 text-sm text-white/75">{t('MockVideoNotice.body')}</p>
        <button type="button" onClick={onClose} className="label-caps mt-4 text-tungsten hover:underline">{t('common:close')}</button>
      </div>
    </m.div>
  );
}

export function PostMediaView({ media }: { media: Media }) {
  const { t } = useT('feed');
  const [notice, setNotice] = useState(false);

  if (media.kind === 'video') {
    if (media.src) {
      // A clip shared in this session (mock upload): real playback, no autoplay, nothing preloaded.
      return (
        <video
          className="mt-4 aspect-video w-full bg-black"
          controls
          preload="none"
          poster={media.posterSrc}
          aria-label={media.alt || media.still.alt}
        >
          <source src={media.src} />
          {media.captionsSrc && <track kind="captions" src={media.captionsSrc} srcLang="en" label={t('PostMediaView.english')} default />}
        </video>
      );
    }
    if (media.streamUid) {
      // The Super Admin's video on Cloudflare Stream (the mock until Stream is connected).
      return <StreamVideo uid={media.streamUid} still={media.still} label={media.alt || media.still.alt} posterSrc={media.posterSrc} />;
    }
    return (
      <div className="relative mt-4 overflow-hidden">
        <Still still={media.still} className="aspect-video w-full" />
        <button type="button" onClick={() => setNotice(true)} className="group absolute inset-0 grid place-items-center" aria-label={t('PostMediaView.play', { title: media.alt || media.still.alt })}>
          <span className="grid size-16 place-items-center rounded-full bg-black/45 text-white ring-1 ring-white/30 backdrop-blur transition duration-300 group-hover:scale-105 group-hover:bg-black/60">
            <Icon name="play" className="ml-1 size-6" />
          </span>
        </button>
        <div className="pointer-events-none absolute bottom-3 start-3 flex flex-wrap gap-2 text-xs">
          {media.durationSec > 0 && <span className="bg-black/60 px-1.5 py-0.5 tabular-nums text-white">{Math.floor(media.durationSec / 60)}:{String(media.durationSec % 60).padStart(2, '0')}</span>}
          {media.captions && <span className="inline-flex items-center gap-1 bg-black/60 px-1.5 py-0.5 text-white"><Icon name="cc" className="size-3.5" />{t('PostMediaView.captions')}</span>}
        </div>
        <AnimatePresence>{notice && <MockVideoNotice onClose={() => setNotice(false)} />}</AnimatePresence>
      </div>
    );
  }

  if (media.kind === 'image') {
    return <Still still={media.still} className="mt-4 aspect-[4/3] w-full sm:aspect-[16/10]" />;
  }

  if (media.kind === 'images') {
    const count = media.items.length;
    return (
      <ul className={clsx('mt-4 grid gap-1', count === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
        {media.items.map((img, i) => (
          <li key={i} className={clsx(count === 3 && i === 0 && 'row-span-2')}>
            {img.src ? (
              <img src={img.src} alt={img.alt} loading="lazy" className={clsx('h-full w-full object-cover', count === 1 ? 'max-h-[560px]' : 'aspect-square')} />
            ) : img.path ? (
              <PrivateImage bucket="post-images" path={img.path} alt={img.alt} still={img.still} className={clsx('h-full w-full object-cover', count === 1 ? 'max-h-[560px] aspect-[16/10]' : 'aspect-square')} />
            ) : (
              <Still still={{ ...img.still, alt: img.alt }} className={clsx('w-full', count === 1 ? 'aspect-[16/10]' : 'aspect-square')} />
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="mt-4 flex overflow-hidden border border-line bg-surface-2">
      {media.src ? <img src={media.src} alt="" className="w-32 shrink-0 object-cover sm:w-44" />
        : media.path ? <div className="w-32 shrink-0 sm:w-44"><PrivateImage bucket="post-images" path={media.path} alt="" still={media.still} className="h-full w-full object-cover" /></div>
        : <Still still={media.still} className="w-32 shrink-0 sm:w-44" />}
      <div className="p-4">
        <p className="label-caps text-tungsten">{t('PostMediaView.projectUpdate')}</p>
        <p className="mt-1 font-display text-2xl">{media.projectTitle}</p>
        <Pill tone="tungsten" className="mt-2">{t(`media:Stages.${media.stage}`, { defaultValue: media.stage })}</Pill>
      </div>
    </div>
  );
}
