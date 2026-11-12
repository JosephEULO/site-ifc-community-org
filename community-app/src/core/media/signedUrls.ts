/**
 * Time-limited links for private images (post pictures, portfolio stills). Supabase signs a link that works
 * for `ttlSeconds`; this keeps one per file, hands it out while it has more than `refreshBeforeSeconds` left,
 * and fetches a new one before the old one runs out, telling anyone watching so a picture left open on the
 * screen never breaks. Who may get a link at all is decided by the database (storage rules).
 */
export interface SignedLink { url: string; expiresAt: number }
export type Signer = (bucket: string, path: string, ttlSeconds: number) => Promise<SignedLink>;

export interface SignedUrlCacheOptions {
  ttlSeconds?: number;
  refreshBeforeSeconds?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

interface Entry {
  link?: SignedLink;
  pending?: Promise<SignedLink>;
  watchers: Set<(url: string) => void>;
  timer?: unknown;
}

export class SignedUrlCache {
  readonly ttlSeconds: number;
  readonly refreshBeforeSeconds: number;
  private readonly entries = new Map<string, Entry>();
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly signer: Signer, opts: SignedUrlCacheOptions = {}) {
    this.ttlSeconds = opts.ttlSeconds ?? 3600;
    this.refreshBeforeSeconds = Math.min(opts.refreshBeforeSeconds ?? 300, Math.floor(this.ttlSeconds / 2));
    this.now = opts.now ?? Date.now;
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  private entry(key: string): Entry {
    let e = this.entries.get(key);
    if (!e) { e = { watchers: new Set() }; this.entries.set(key, e); }
    return e;
  }

  private fresh(link: SignedLink | undefined): link is SignedLink {
    return Boolean(link && link.expiresAt - this.now() > this.refreshBeforeSeconds * 1000);
  }

  /** A link with time left on it: the cached one, or a new one. */
  async get(bucket: string, path: string): Promise<string> {
    const key = `${bucket}/${path}`;
    const e = this.entry(key);
    if (this.fresh(e.link)) return e.link.url;
    return (await this.refresh(bucket, path)).url;
  }

  private refresh(bucket: string, path: string): Promise<SignedLink> {
    const key = `${bucket}/${path}`;
    const e = this.entry(key);
    e.pending ??= this.signer(bucket, path, this.ttlSeconds)
      .then((link) => {
        e.link = link;
        e.watchers.forEach((w) => w(link.url));
        this.schedule(bucket, path);
        return link;
      })
      .finally(() => { e.pending = undefined; });
    return e.pending;
  }

  private schedule(bucket: string, path: string) {
    const e = this.entry(`${bucket}/${path}`);
    if (e.timer !== undefined) this.clearTimer(e.timer);
    e.timer = undefined;
    if (!e.link || e.watchers.size === 0) return;
    const wait = Math.max(0, e.link.expiresAt - this.refreshBeforeSeconds * 1000 - this.now());
    e.timer = this.setTimer(() => { e.timer = undefined; void this.refresh(bucket, path).catch(() => {}); }, wait);
  }

  /** Get the link now and every new one before the last runs out. Returns a function to stop. */
  watch(bucket: string, path: string, onUrl: (url: string) => void, onError?: (e: unknown) => void): () => void {
    const e = this.entry(`${bucket}/${path}`);
    let last: string | undefined;
    const deliver = (url: string) => { if (url !== last) { last = url; onUrl(url); } };
    e.watchers.add(deliver);
    this.get(bucket, path).then((url) => { if (e.watchers.has(deliver)) { deliver(url); this.schedule(bucket, path); } }, (err) => onError?.(err));
    return () => {
      e.watchers.delete(deliver);
      if (e.watchers.size === 0 && e.timer !== undefined) { this.clearTimer(e.timer); e.timer = undefined; }
    };
  }
}
