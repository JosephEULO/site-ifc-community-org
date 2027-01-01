/**
 * The rich text editor used wherever members write longer text. Loaded on demand (see
 * RichTextField) so pages that only read stay light.
 *
 * - Toolbar: a single tab stop (arrow keys move between buttons), every button labelled and
 *   showing its keyboard shortcut. Bold Ctrl/Cmd+B, italic Ctrl/Cmd+I, link Ctrl/Cmd+K.
 * - @ shows matching members (photo, name, handle), respecting each member's "Who can tag me".
 *   Arrow keys move, Enter or Tab tags, Escape closes; the list is announced to screen readers.
 * - Change case (Aa, or Shift+F3): the selected text becomes UPPERCASE, then lowercase, then Title Case.
 * - Pasting a YouTube, Vimeo, SoundCloud, Spotify, Bandcamp or direct audio/video file link on
 *   its own adds a player. Files can't be pasted or dropped here: images go through the
 *   composer's attach button, and video and audio are shared as links.
 * - What it saves is the plain text format in core/richtext, which the server parses again,
 *   so nothing outside the allowed formatting is ever stored or shown.
 */
import { Extension, Node, mergeAttributes } from '@tiptap/core';
import Mention from '@tiptap/extension-mention';
import { CharacterCount, Placeholder } from '@tiptap/extensions';
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type Editor, type NodeViewProps } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import clsx from 'clsx';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { checkVideoLink, findMentionCandidates } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { canMentionEveryone } from '@/core/permissions';
import { embedFromUrl, EVERYONE_HANDLE, safeHref, supportedEmbedSites } from '@/core/richtext';
import type { Member } from '@/core/types';
import { AiBadge, showsAiTag, Avatar, Icon, RoleLine, arrowStep, isRtl } from '@/design-system';
import { fromEditorDoc, toEditorDoc } from './editorDoc';
import { changeSelectionCase } from './changeCase';
import { fmtNumber, t as tr, useT } from '@/core/i18n';
import { MediaEmbed } from './MediaEmbed';
import type { RichTextFieldProps } from './RichTextField';

const MediaEmbedNode = Node.create({
  name: 'mediaEmbed',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return { url: { default: null } };
  },
  parseHTML() {
    return [{
      tag: 'div[data-media-embed]',
      getAttrs: (el) => {
        const url = (el as HTMLElement).getAttribute('data-url') ?? '';
        return embedFromUrl(url) ? { url } : false;
      },
    }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-media-embed': '', 'data-url': HTMLAttributes.url })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(EmbedNodeView);
  },
});

function EmbedNodeView({ node, deleteNode, selected }: NodeViewProps) {
  const url = String(node.attrs.url ?? '');
  const info = embedFromUrl(url);
  // A look at the real player before posting (milestone 4). Nothing loads until asked, and nothing autoplays.
  const { t } = useT('richtext');
  const [preview, setPreview] = useState(false);
  const previewId = useId();
  return (
    <NodeViewWrapper contentEditable={false} data-drag-handle="" className={clsx('my-3 border bg-surface', selected ? 'border-tungsten' : 'border-line')}>
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className="grid size-9 shrink-0 place-items-center bg-tungsten-soft text-tungsten"><Icon name={info?.media === 'audio' ? 'mic' : 'film'} className="size-4" /></span>
        <span className="min-w-0 flex-1 text-sm">
          <span className="block font-medium text-text">{info ? (info.provider === 'file' ? t(info.media === 'video' ? 'Embed.videoFile' : 'Embed.audioFile') : t(info.media === 'video' ? 'Embed.siteVideo' : 'Embed.siteAudio', { site: info.site })) : t('EmbedNodeView.unsupported')}</span>
          <span dir="ltr" className="block truncate text-xs text-muted rtl:text-right">{url}</span>
        </span>
        {info && (
          <button type="button" aria-expanded={preview} aria-controls={previewId} onClick={() => setPreview((p) => !p)} className="label-caps shrink-0 text-tungsten hover:underline">
            {preview ? t('EmbedNodeView.hidePreview') : t('EmbedNodeView.preview')}<span className="sr-only"> {t('EmbedNodeView.player')}</span>
          </button>
        )}
        <button type="button" onClick={deleteNode} className="label-caps shrink-0 text-muted hover:text-danger">{t('common:remove')}<span className="sr-only"> {t('EmbedNodeView.player')}</span></button>
      </div>
      <div id={previewId} hidden={!preview} className="px-3 pb-3">
        {preview && <MediaEmbed url={url} className="my-0" />}
      </div>
    </NodeViewWrapper>
  );
}

/** The @everyone choice in the tag list: not a member, shown with its own icon and line. */
const EVERYONE_OPTION = { id: 'everyone-option', handle: EVERYONE_HANDLE, displayName: 'Everyone', roles: [] } as unknown as Member;

interface SuggestState {
  items: Member[];
  index: number;
  /** Where the caret is right now, read again whenever the page scrolls or resizes. */
  clientRect: (() => DOMRect | null) | null;
  query: string;
  command: (attrs: { id: string; label: string }) => void;
}

export default function RichTextEditor(props: RichTextFieldProps) {
  const { value, onChange, labelId, ariaLabel, describedBy, invalid, placeholder, maxLength, variant = 'full', embeds = true, bare = false, size = 'md', minHeight, id, onFileRejected } = props;
  const { viewer } = useViewer();
  const { t } = useT('richtext');
  const viewerRef = useRef(viewer);
  viewerRef.current = viewer;
  const autoId = useId();
  const editorId = id ?? `rte-${autoId}`;
  const listboxId = `${editorId}-mentions`;
  const hintId = `${editorId}-hint`;
  const wrapper = useRef<HTMLDivElement>(null);
  const lastValue = useRef(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [notice, setNotice] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const [suggest, setSuggestState] = useState<SuggestState | null>(null);
  const suggestRef = useRef<SuggestState | null>(null);
  const dismissed = useRef(false);
  const setSuggest = (next: SuggestState | null) => { suggestRef.current = next; setSuggestState(next); };
  const [panel, setPanel] = useState<null | 'link' | 'embed'>(null);
  const caseChanged = useRef<(label: string) => void>(() => {});
  caseChanged.current = (label: string) => setAnnounce(label);

  const editor = useEditor({
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
    extensions: [
      Extension.create({
        name: 'changeCase',
        addKeyboardShortcuts() {
          return {
            'Shift-F3': () => {
              const mode = changeSelectionCase(this.editor as Editor);
              if (mode) caseChanged.current(tr('richtext:Case.changedTo', { mode: tr(`richtext:Case.${mode}`) }));
              return true;
            },
          };
        },
      }),
      StarterKit.configure({
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        underline: false,
        heading: variant === 'full' ? { levels: [2, 3] } : false,
        blockquote: variant === 'full' ? {} : false,
        orderedList: variant === 'full' ? {} : false,
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          defaultProtocol: 'https',
          isAllowedUri: (url) => Boolean(safeHref(url)),
          HTMLAttributes: { rel: 'noopener noreferrer nofollow ugc', target: null },
        },
      }),
      Placeholder.configure({ placeholder: placeholder ?? '' }),
      ...(maxLength ? [CharacterCount.configure({ limit: maxLength })] : []),
      ...(embeds ? [MediaEmbedNode] : []),
      Mention.configure({
        HTMLAttributes: { class: 'mention' },
        renderText: ({ node }) => `@${node.attrs.id}`,
        renderHTML: ({ node }) => ['span', { class: 'mention', 'data-mention': node.attrs.id }, `@${node.attrs.id}`],
        suggestion: {
          char: '@',
          allowSpaces: false,
          // Admins and moderators also get @everyone first when it matches (Joey, 2026-11-14).
          items: async ({ query }) => {
            const people = await findMentionCandidates(viewerRef.current, query);
            const everyone = canMentionEveryone(viewerRef.current.member) && EVERYONE_HANDLE.startsWith(query.trim().toLowerCase());
            return everyone ? [EVERYONE_OPTION, ...people] : people;
          },
          render: () => ({
            onStart: (p) => {
              dismissed.current = false;
              setSuggest({ items: p.items as Member[], index: 0, clientRect: p.clientRect ?? null, query: p.query, command: p.command });
            },
            onUpdate: (p) => {
              if (dismissed.current) return;
              const prev = suggestRef.current;
              const items = p.items as Member[];
              setSuggest({ items, index: Math.min(prev?.index ?? 0, Math.max(0, items.length - 1)), clientRect: p.clientRect ?? null, query: p.query, command: p.command });
            },
            onExit: () => { dismissed.current = false; setSuggest(null); },
            onKeyDown: ({ event }) => {
              const s = suggestRef.current;
              if (!s || !s.items.length) return false;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                const step = event.key === 'ArrowDown' ? 1 : -1;
                setSuggest({ ...s, index: (s.index + step + s.items.length) % s.items.length });
                return true;
              }
              if (event.key === 'Enter' || event.key === 'Tab') {
                const m = s.items[s.index];
                if (m) s.command({ id: m.handle, label: m.displayName });
                return true;
              }
              if (event.key === 'Escape') {
                dismissed.current = true;
                setSuggest(null);
                return true;
              }
              return false;
            },
          }),
        },
      }),
    ],
    content: toEditorDoc(value),
    editorProps: {
      attributes: {
        id: editorId,
        role: 'textbox',
        'aria-multiline': 'true',
        ...(labelId ? { 'aria-labelledby': labelId } : {}),
        ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
        // Each paragraph reads its own way as it's typed, so Arabic runs from the right on any page (LANG-015).
        class: clsx(bare ? 'px-0' : 'px-3', 'py-2.5', '[&_:is(p,h2,h3)]:[unicode-bidi:plaintext]'),
      },
      handlePaste: (_view, event) => {
        const data = event.clipboardData;
        if (data?.files?.length) {
          setNotice(tr('richtext:RichTextEditor.noPaste'));
          onFileRejected?.();
          return true;
        }
        const text = data?.getData('text/plain')?.trim() ?? '';
        if (embeds && text && !/\s/.test(text) && embedFromUrl(text)) {
          insertEmbed(text);
          return true;
        }
        return false;
      },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setPanel('link'); return true; }
        return false;
      },
      handleDrop: (_view, event) => {
        if ((event as DragEvent).dataTransfer?.files?.length) {
          setNotice(tr('richtext:RichTextEditor.noDrop'));
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const text = fromEditorDoc(ed.getJSON());
      lastValue.current = text;
      onChangeRef.current(text);
    },
  });

  function insertEmbed(url: string) {
    editor?.chain().focus().insertContent([{ type: 'mediaEmbed', attrs: { url } }, { type: 'paragraph' }]).run();
    setNotice(null);
  }

  // Outside changes (a form reset after posting) replace the content.
  useEffect(() => {
    if (!editor || value === lastValue.current) return;
    lastValue.current = value;
    editor.commands.setContent(toEditorDoc(value), { emitUpdate: false });
  }, [value, editor]);

  // The editable element exists once the editor view mounts.
  const [dom, setDom] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!editor) return;
    const grab = () => { try { setDom(editor.view.dom as HTMLElement); } catch { /* not mounted yet */ } };
    grab();
    editor.on('mount', grab);
    editor.on('create', grab);
    return () => { editor.off('mount', grab); editor.off('create', grab); };
  }, [editor]);

  // State-dependent ARIA on the editable element.
  useEffect(() => {
    if (!dom) return;
    const set = (name: string, v: string | null) => (v === null ? dom.removeAttribute(name) : dom.setAttribute(name, v));
    set('aria-describedby', [describedBy, hintId].filter(Boolean).join(' ') || null);
    set('aria-invalid', invalid ? 'true' : null);
    const open = Boolean(suggest && suggest.items.length);
    set('aria-autocomplete', 'list');
    set('aria-controls', open ? listboxId : null);
    set('aria-activedescendant', open ? `${listboxId}-${suggest!.index}` : null);
    set('data-captures-escape', open ? 'true' : null);
  }, [dom, describedBy, hintId, invalid, suggest, listboxId]);

  useEffect(() => {
    if (!suggest) return setAnnounce('');
    setAnnounce(suggest.items.length
      ? t('RichTextEditor.found', { count: suggest.items.length })
      : suggest.query ? t('RichTextEditor.noMatch') : '');
  }, [suggest?.items.length, suggest?.query]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clicking the visible label focuses the editor, like a normal field.
  useEffect(() => {
    if (!labelId || !editor) return;
    const label = document.getElementById(labelId);
    if (!label) return;
    const focus = () => editor.commands.focus();
    label.addEventListener('click', focus);
    return () => label.removeEventListener('click', focus);
  }, [labelId, editor]);

  if (!editor) return null;
  const count = maxLength ? (editor.storage.characterCount?.characters?.() as number | undefined) ?? 0 : 0;

  return (
    <div ref={wrapper} className={clsx('rich-editor relative', size === 'sm' ? 'rich-editor-sm' : 'rich-editor-md', !bare && 'border border-line bg-surface-2 focus-within:border-tungsten')} style={minHeight ? ({ '--rich-min-height': minHeight } as React.CSSProperties) : undefined}>
      <Toolbar editor={editor} variant={variant} embeds={embeds} editorId={editorId} bare={bare} panel={panel} setPanel={setPanel} onCaseChanged={(label) => caseChanged.current(label)} />
      {panel && <UrlPanel key={panel} kind={panel} editor={editor} onClose={() => { setPanel(null); editor.commands.focus(); }} onEmbed={insertEmbed} />}
      <EditorContent editor={editor} />
      {suggest && suggest.items.length > 0 && <MentionList id={listboxId} state={suggest} anchor={wrapper.current} onPick={(m) => suggest.command({ id: m.handle, label: m.displayName })} onHover={(index) => setSuggest({ ...suggest, index })} />}
      <div className={clsx('flex items-start justify-between gap-3 text-[11px] text-muted', bare ? 'pt-1' : 'border-t border-line px-3 py-1.5')}>
        <p id={hintId} className="min-w-0">{notice ?? (embeds ? t('RichTextEditor.hintEmbeds') : t('RichTextEditor.hint'))}</p>
        {maxLength ? <span className="shrink-0 tabular-nums" aria-hidden>{count} / {maxLength}</span> : null}
        {/* Screen readers hear the count only near the limit, so it doesn't speak on every key (code check L1). */}
        {maxLength ? <span className="sr-only" aria-live="polite">{count > maxLength - 100 ? t('RichTextEditor.charsLeft', { count: Math.max(maxLength - count, 0), n: fmtNumber(Math.max(maxLength - count, 0)) }) : ''}</span> : null}
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announce}</p>
    </div>
  );
}

interface ToolButton {
  key: string;
  label: string;
  shortcut?: string;
  content: ReactNode;
  active?: boolean;
  expanded?: boolean;
  run: () => void;
}

function Toolbar({ editor, variant, embeds, editorId, bare, panel, setPanel, onCaseChanged }: { editor: Editor; variant: 'full' | 'compact'; embeds: boolean; editorId: string; bare: boolean; panel: null | 'link' | 'embed'; setPanel: (p: null | 'link' | 'embed') => void; onCaseChanged: (label: string) => void }) {
  const { t } = useT('richtext');
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = mac ? '⌘' : 'Ctrl+';
  const chain = () => editor.chain().focus();
  const buttons: ToolButton[] = [
    { key: 'bold', label: t('Toolbar.bold'), shortcut: `${mod}B`, content: <span className="font-bold">B</span>, active: editor.isActive('bold'), run: () => chain().toggleBold().run() },
    { key: 'italic', label: t('Toolbar.italic'), shortcut: `${mod}I`, content: <span className="font-serif italic">I</span>, active: editor.isActive('italic'), run: () => chain().toggleItalic().run() },
    ...(variant === 'full' ? [
      { key: 'h2', label: t('Toolbar.heading'), content: <span className="text-xs font-bold">H</span>, active: editor.isActive('heading', { level: 2 }), run: () => chain().toggleHeading({ level: 2 }).run() },
      { key: 'h3', label: t('Toolbar.subheading'), content: <span className="text-[11px] font-bold">h</span>, active: editor.isActive('heading', { level: 3 }), run: () => chain().toggleHeading({ level: 3 }).run() },
    ] : []),
    { key: 'case', label: t('Toolbar.changeCase'), shortcut: 'Shift+F3', content: <span className="text-[13px] font-semibold">Aa</span>, run: () => { // i18n-ignore: the "Aa" glyph
      const mode = changeSelectionCase(editor);
      onCaseChanged(mode ? t('Case.changedTo', { mode: t(`Case.${mode}`) }) : t('Case.selectFirst'));
      if (!mode) editor.commands.focus();
    } },
    { key: 'bullets', label: t('Toolbar.bullets'), content: <Icon name="list" className="size-4" />, active: editor.isActive('bulletList'), run: () => chain().toggleBulletList().run() },
    ...(variant === 'full' ? [
      { key: 'numbers', label: t('Toolbar.numbers'), content: <Icon name="listOrdered" className="size-4" />, active: editor.isActive('orderedList'), run: () => chain().toggleOrderedList().run() },
      { key: 'quote', label: t('Toolbar.quote'), content: <Icon name="quote" className="size-4" />, active: editor.isActive('blockquote'), run: () => chain().toggleBlockquote().run() },
    ] : []),
    { key: 'link', label: editor.isActive('link') ? t('Toolbar.editLink') : t('Toolbar.addLink'), shortcut: `${mod}K`, content: <Icon name="link" className="size-4" />, active: editor.isActive('link'), expanded: panel === 'link', run: () => setPanel(panel === 'link' ? null : 'link') },
    ...(embeds ? [{ key: 'embed', label: t('Toolbar.addEmbed'), content: <Icon name="film" className="size-4" />, expanded: panel === 'embed', run: () => setPanel(panel === 'embed' ? null : 'embed') }] : []),
  ];
  const [focusKey, setFocusKey] = useState(buttons[0]!.key);
  const refs = useRef(new Map<string, HTMLButtonElement>());


  function onKeyDown(e: React.KeyboardEvent) {
    const idx = buttons.findIndex((b) => b.key === focusKey);
    let next = idx;
    const step = arrowStep(e.key);
    if (step) next = (idx + step + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else return;
    e.preventDefault();
    const key = buttons[next]!.key;
    setFocusKey(key);
    refs.current.get(key)?.focus();
  }

  return (
    <div role="toolbar" aria-label={t('Toolbar.label')} aria-controls={editorId} onKeyDown={onKeyDown} className={clsx('flex flex-wrap items-center gap-0.5', bare ? 'rich-toolbar -mx-3 -mt-2 mb-1 border-b border-field-line/50 px-2 py-1' : 'rich-toolbar rich-toolbar-boxed border-b border-line px-1.5 py-1')}>
      {buttons.map((b) => (
        <button
          key={b.key}
          ref={(el) => { if (el) refs.current.set(b.key, el); else refs.current.delete(b.key); }}
          type="button"
          tabIndex={b.key === focusKey ? 0 : -1}
          aria-label={b.label}
          title={b.shortcut ? `${b.label} (${b.shortcut})` : b.label}
          {...(b.expanded !== undefined ? { 'aria-expanded': b.expanded } : { 'aria-pressed': Boolean(b.active) })}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { setFocusKey(b.key); b.run(); }}
          onFocus={() => setFocusKey(b.key)}
          className={clsx('grid size-8 place-items-center text-sm transition-colors', b.active ? 'bg-tungsten-soft text-tungsten' : clsx('text-muted hover:text-text', bare ? 'hover:bg-field' : 'hover:bg-surface-2'))}
        >
          {b.content}
        </button>
      ))}
    </div>
  );
}

function UrlPanel({ kind, editor, onClose, onEmbed }: { kind: 'link' | 'embed'; editor: Editor; onClose: () => void; onEmbed: (url: string) => void }) {
  const current = kind === 'link' ? String(editor.getAttributes('link').href ?? '') : '';
  const { t } = useT('richtext');
  const [url, setUrl] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = useId();

  function apply() {
    const raw = url.trim();
    if (kind === 'embed') {
      if (!embedFromUrl(raw)) return setError(t('UrlPanel.cantPlay', { sites: supportedEmbedSites() }));
      // The live backend asks the database too (the same allowed sites), so both agree before posting.
      void checkVideoLink(raw).then((verdict) => {
        if (!verdict.ok) return setError(verdict.error);
        onEmbed(raw);
        onClose();
      });
      return;
    }
    if (!raw) { editor.chain().focus().extendMarkRange('link').unsetLink().run(); return onClose(); }
    const withScheme = /^[a-z]+:/i.test(raw) ? raw : `https://${raw}`;
    const href = safeHref(withScheme);
    if (!href) return setError(t('UrlPanel.badLink'));
    const { empty } = editor.state.selection;
    if (empty && !editor.isActive('link')) editor.chain().focus().insertContent({ type: 'text', text: raw, marks: [{ type: 'link', attrs: { href } }] }).run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    onClose();
  }

  return (
    <div data-captures-escape="true" className="flex flex-wrap items-end gap-2 border-b border-line bg-surface px-3 py-2.5"
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); onClose(); }
        if (e.key === 'Enter') { e.preventDefault(); apply(); }
      }}
    >
      <label htmlFor={inputId} className="min-w-0 flex-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
        {kind === 'link' ? t('UrlPanel.linkAddress') : t('UrlPanel.embedLink')}
        <input id={inputId} autoFocus type="url" inputMode="url" value={url} onChange={(e) => { setUrl(e.target.value); setError(null); }}
          placeholder={kind === 'link' ? 'https://' : 'https://youtu.be/…' /* i18n-ignore: example addresses */}
          aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined}
          className="mt-1 w-full border border-line bg-surface-2 px-2.5 py-1.5 text-sm normal-case tracking-normal text-text focus:border-tungsten focus:outline-none" />
      </label>
      <button type="button" onClick={apply} className="label-caps bg-tungsten px-3 py-2 text-ink hover:brightness-110">{kind === 'link' ? t('common:apply') : t('UrlPanel.addPlayer')}</button>
      {kind === 'link' && current && <button type="button" onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onClose(); }} className="label-caps px-2 py-2 text-muted hover:text-danger">{t('UrlPanel.removeLink')}</button>}
      <button type="button" onClick={onClose} className="label-caps px-2 py-2 text-muted hover:text-text">{t('common:cancel')}</button>
      {error ? <p id={errorId} role="alert" className="w-full text-xs text-danger">{error}</p>
        : kind === 'embed' ? <p className="w-full text-[11px] text-muted">{t('UrlPanel.worksWith', { sites: supportedEmbedSites() })}</p> : null}
    </div>
  );
}

const MENTION_LIST_MAX = 320;

/**
 * The people to tag, floating over the page at the caret. It is portalled out of the editor so no
 * box with overflow can clip it: into the open dialog when there is one (a modal dialog blocks
 * clicks outside itself), otherwise into the page body. It opens upward when there isn't room
 * below, never runs off screen, and scrolls when the list is longer than the space it has.
 */
function MentionList({ id, state, anchor, onPick, onHover }: { id: string; state: SuggestState; anchor: HTMLDivElement | null; onPick: (m: Member) => void; onHover: (index: number) => void }) {
  const listRef = useRef<HTMLUListElement>(null);
  const { t } = useT('richtext');
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [pos, setPos] = useState<CSSProperties>({ position: 'fixed', top: 0, left: 0, visibility: 'hidden' });
  useLayoutEffect(() => { setHost(anchor?.closest<HTMLElement>('[role="dialog"]') ?? document.body); }, [anchor]);

  const place = useCallback(() => {
    const list = listRef.current;
    if (!list || !host) return;
    const caret = state.clientRect?.() ?? null;
    const box = anchor?.getBoundingClientRect();
    const r = caret && caret.height > 0 ? caret : box ? { top: box.top, bottom: box.bottom, left: box.left, right: box.right } : null;
    if (!r) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 6;
    const margin = 8;
    const below = vh - r.bottom - gap - margin;
    const above = r.top - gap - margin;
    const natural = Math.min(list.scrollHeight, MENTION_LIST_MAX);
    const up = natural > below && above > below;
    const maxHeight = Math.max(96, Math.min(MENTION_LIST_MAX, up ? above : below));
    const height = Math.min(natural, maxHeight);
    let top = up ? r.top - gap - height : r.bottom + gap;
    // The list starts at the caret and opens the way the page reads.
    let left = Math.min(Math.max(margin, isRtl() ? r.right - list.offsetWidth : r.left), vw - list.offsetWidth - margin);
    const inBody = host === document.body;
    if (!inBody) {
      // Inside a dialog the list is positioned against the dialog box, which may be scrolled.
      const hb = host.getBoundingClientRect();
      top = top - hb.top + host.scrollTop;
      left = left - hb.left + host.scrollLeft;
    }
    setPos({ position: inBody ? 'fixed' : 'absolute', top, left, maxHeight });
  }, [anchor, host, state.clientRect]);

  useLayoutEffect(place, [place, state.items.length]);
  useEffect(() => {
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [place]);
  useEffect(() => {
    document.getElementById(`${id}-${state.index}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [id, state.index]);

  if (!host) return null;
  return createPortal(
    <ul ref={listRef} id={id} role="listbox" aria-label={t('MentionList.label')} style={pos}
      className="z-[70] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain border border-line bg-surface py-1 text-text shadow-2xl">
      {state.items.map((m, i) => (
        <li
          key={m.id}
          id={`${id}-${i}`}
          role="option"
          aria-selected={i === state.index}
          onMouseDown={(e) => { e.preventDefault(); onPick(m); }}
          onMouseEnter={() => onHover(i)}
          className={clsx('flex cursor-pointer items-center gap-3 px-3 py-2', i === state.index ? 'bg-tungsten-soft' : 'hover:bg-surface-2')}
        >
          {m === EVERYONE_OPTION ? (
            <>
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-tungsten-soft text-tungsten"><Icon name="members" className="size-4" /></span>
              <div className="min-w-0 flex-1">
                {/* i18n-ignore: the @everyone handle */}
                <span className="block text-sm font-medium text-text">@everyone</span>
                <span className="block text-xs text-muted">{t('MentionList.everyoneHint')}</span>
              </div>
            </>
          ) : (<>
          <Avatar member={m} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate text-sm font-medium text-text">{m.displayName}{showsAiTag(m) && <AiBadge />}</span>
              <span dir="ltr" className="shrink-0 truncate text-xs text-muted">@{m.handle}</span>
            </div>
            <RoleLine roles={m.roles} size="sm" linked={false} />
          </div>
          </>)}
        </li>
      ))}
    </ul>,
    host,
  );
}
