import clsx from 'clsx';

/**
 * A photo header: a picture behind (or above) the page's title, intro and actions. With the consistent phone and tablet
 * layout on (mobile_layout_v2) it is at most 220px tall on a phone and 300px on an iPad, the intro is kept to two
 * lines, and the actions sit on one line, so the main action stays on the first screen (styles.css, .ifc-hero).
 *
 * No picture is never an empty block: with no `image` the hero is just its content on the page background
 * (data-hero-empty), and with nothing at all it renders nothing.
 */
export function Hero({ image, children, className, bodyClassName, as: As = 'header', ...rest }: {
  /** The picture, already as an element (an <img>, a PhotoImg…), or nothing. */
  image?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  as?: 'header' | 'section' | 'div';
} & React.HTMLAttributes<HTMLElement>) {
  const empty = image === null || image === undefined || image === false;
  if (empty && !children) return null;
  return (
    <As data-hero-empty={empty || undefined} className={clsx('ifc-hero relative isolate overflow-hidden', className)} {...rest}>
      {!empty && <div className="ifc-hero-image absolute inset-0 -z-10">{image}</div>}
      {children && <div className={clsx('ifc-hero-body', bodyClassName)}>{children}</div>}
    </As>
  );
}
