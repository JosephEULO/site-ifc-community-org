/**
 * The rich text editor used wherever members write longer text. Loaded on demand (see
 * RichTextField) so pages that only read stay light.
 *
 * - Toolbar: a single tab stop (arrow keys move between buttons), every button labelled and
 *   showing its keyboard shortcut. Bold Ctrl/Cmd+B, italic Ctrl/Cmd+I, link Ctrl/Cmd+K.
 * - @ shows matching members (photo, name, handle), respecting each member's "Who can tag me".
 *   Arrow keys move, Enter or Tab tags, Escape closes; the list is announced to screen readers.
 * - Pasting a YouTube, Vimeo, SoundCloud, Spotify, Bandcamp or direct audio/video file link on
 *   its own adds a player. Files can't be pasted or dropped here: images go through the
 *   composer's attach button, and video and audio are shared as links.
 * - What it saves is the plain text format in core/richtext, which the server parses again,
 *   so nothing outside the allowed formatting is ever stored or shown.
 */
import { Node, mergeAttributes } from '@tiptap/core';
import Mention from '@tiptap/extension-mention';
import { CharacterCount, Placeholder } from '@tiptap/extensions';
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type Editor, type NodeViewProps } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { suggestMentions } from '@/core/api/mockApi';
import { useViewer } from '@/core/auth/useViewer';
import { embedFromUrl, safeHref, SUPPORTED_EMBED_SITES } from '@/core/richtext';
import type { Member } from '@/core/types';
import { Avatar, Icon } from '@/design-system';
import { fromEditorDoc, toEditorDoc } from './editorDoc';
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
  const info = embedFromUrl(String(node.attrs.url ?? ''));
  return (
    <NodeViewWrapper contentEditable={false} data-drag-handle="" className={clsx('my-3 flex items-center gap-3 border bg-surface px-3 py-2.5', selected ? 'border-tungsten' : 'border-line')}>
      <span className="grid size-9 shrink-0 place-items-center bg-tungsten-soft text-tungsten"><Icon name={info?.media === 'audio' ? 'mic' : 'film'} className="size-4" /></span>
      <span className="min-w-0 flex-1 text-sm">
        <span className="block font-medium text-text">{info ? `${info.provider === 'file' ? (info.media === 'video' ? 'Video file' : 'Audio file') : `${info.site} ${info.media}`}` : 'Unsupported link'}</span>
        <span className="block truncate text-xs text-muted">{String(node.attrs.url)}</span>
      </span>
      <button type="button" onClick={deleteNode} className="label-caps shrink-0 text-muted hover:text-danger">Remove<span className="sr-only"> player</span></button>
    </NodeViewWrapper>
  );
}

interface SuggestState {
  items: Member[];
  index: number;
  rect: DOMRect | null;
  query: string;
  command: (attrs: { id: string; label: string }) => void;
}

export default function RichTextEditor(props: RichTextFieldProps) {
  const { value, onChange, labelId, ariaLabel, describedBy, invalid, placeholder, maxLength, variant = 'full', embeds = true, bare = false, size = 'md', minHeight, id, onFileRejected } = props;
  const { viewer } = useViewer();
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

  const editor = useEditor({
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
    extensions: [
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
          items: ({ query }) => suggestMentions(viewerRef.current, query),
          render: () => ({
            onStart: (p) => {
              dismissed.current = false;
              setSuggest({ items: p.items as Member[], index: 0, rect: p.clientRect?.() ?? null, query: p.query, command: p.command });
            },
            onUpdate: (p) => {
              if (dismissed.current) return;
              const prev = suggestRef.current;
              const items = p.items as Member[];
              setSuggest({ items, index: Math.min(prev?.index ?? 0, Math.max(0, items.length - 1)), rect: p.clientRect?.() ?? null, query: p.query, command: p.command });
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
        class: clsx(bare ? 'px-0' : 'px-3', 'py-2.5'),
      },
      handlePaste: (_view, event) => {
        const data = event.clipboardData;
        if (data?.files?.length) {
          setNotice('Files can’t be pasted here. Use the attach button for images; share video and audio as a link.');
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
          setNotice('Files can’t be dropped here. Use the attach button for images; share video and audio as a link.');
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
      ? `${suggest.items.length} ${suggest.items.length === 1 ? 'person' : 'people'} found. Use the up and down arrow keys, then Enter to tag.`
      : suggest.query ? 'No one to tag matches that.' : '');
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
      <Toolbar editor={editor} variant={variant} embeds={embeds} editorId={editorId} bare={bare} panel={panel} setPanel={setPanel} />
      {panel && <UrlPanel key={panel} kind={panel} editor={editor} onClose={() => { setPanel(null); editor.commands.focus(); }} onEmbed={insertEmbed} />}
      <EditorContent editor={editor} />
      {suggest && suggest.items.length > 0 && <MentionList id={listboxId} state={suggest} wrapper={wrapper.current} onPick={(m) => suggest.command({ id: m.handle, label: m.displayName })} onHover={(index) => setSuggest({ ...suggest, index })} />}
      <div className={clsx('flex items-start justify-between gap-3 text-[11px] text-muted', bare ? 'pt-1' : 'border-t border-line px-3 py-1.5')}>
        <p id={hintId}>{notice ?? (embeds ? 'Type @ to tag someone. Paste a video or audio link on its own line to add a player.' : 'Type @ to tag someone.')}</p>
        {maxLength ? <span className="shrink-0 tabular-nums" aria-hidden>{count} / {maxLength}</span> : null}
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

function Toolbar({ editor, variant, embeds, editorId, bare, panel, setPanel }: { editor: Editor; variant: 'full' | 'compact'; embeds: boolean; editorId: string; bare: boolean; panel: null | 'link' | 'embed'; setPanel: (p: null | 'link' | 'embed') => void }) {
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = mac ? '⌘' : 'Ctrl+';
  const chain = () => editor.chain().focus();
  const buttons: ToolButton[] = [
    { key: 'bold', label: 'Bold', shortcut: `${mod}B`, content: <span className="font-bold">B</span>, active: editor.isActive('bold'), run: () => chain().toggleBold().run() },
    { key: 'italic', label: 'Italic', shortcut: `${mod}I`, content: <span className="font-serif italic">I</span>, active: editor.isActive('italic'), run: () => chain().toggleItalic().run() },
    ...(variant === 'full' ? [
      { key: 'h2', label: 'Heading', content: <span className="text-xs font-bold">H</span>, active: editor.isActive('heading', { level: 2 }), run: () => chain().toggleHeading({ level: 2 }).run() },
      { key: 'h3', label: 'Subheading', content: <span className="text-[11px] font-bold">h</span>, active: editor.isActive('heading', { level: 3 }), run: () => chain().toggleHeading({ level: 3 }).run() },
    ] : []),
    { key: 'bullets', label: 'Bulleted list', content: <Icon name="list" className="size-4" />, active: editor.isActive('bulletList'), run: () => chain().toggleBulletList().run() },
    ...(variant === 'full' ? [
      { key: 'numbers', label: 'Numbered list', content: <Icon name="listOrdered" className="size-4" />, active: editor.isActive('orderedList'), run: () => chain().toggleOrderedList().run() },
      { key: 'quote', label: 'Quote', content: <Icon name="quote" className="size-4" />, active: editor.isActive('blockquote'), run: () => chain().toggleBlockquote().run() },
    ] : []),
    { key: 'link', label: editor.isActive('link') ? 'Edit link' : 'Add link', shortcut: `${mod}K`, content: <Icon name="link" className="size-4" />, active: editor.isActive('link'), expanded: panel === 'link', run: () => setPanel(panel === 'link' ? null : 'link') },
    ...(embeds ? [{ key: 'embed', label: 'Add a video or audio link', content: <Icon name="film" className="size-4" />, expanded: panel === 'embed', run: () => setPanel(panel === 'embed' ? null : 'embed') }] : []),
  ];
  const [focusKey, setFocusKey] = useState(buttons[0]!.key);
  const refs = useRef(new Map<string, HTMLButtonElement>());


  function onKeyDown(e: React.KeyboardEvent) {
    const idx = buttons.findIndex((b) => b.key === focusKey);
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % buttons.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else return;
    e.preventDefault();
    const key = buttons[next]!.key;
    setFocusKey(key);
    refs.current.get(key)?.focus();
  }

  return (
    <div role="toolbar" aria-label="Formatting" aria-controls={editorId} onKeyDown={onKeyDown} className={clsx('flex flex-wrap items-center gap-0.5', bare ? 'pb-2' : 'border-b border-line px-1.5 py-1')}>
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
          className={clsx('grid size-8 place-items-center text-sm transition-colors', b.active ? 'bg-tungsten-soft text-tungsten' : 'text-muted hover:bg-surface hover:text-text')}
        >
          {b.content}
        </button>
      ))}
    </div>
  );
}

function UrlPanel({ kind, editor, onClose, onEmbed }: { kind: 'link' | 'embed'; editor: Editor; onClose: () => void; onEmbed: (url: string) => void }) {
  const current = kind === 'link' ? String(editor.getAttributes('link').href ?? '') : '';
  const [url, setUrl] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = useId();

  function apply() {
    const raw = url.trim();
    if (kind === 'embed') {
      if (!embedFromUrl(raw)) return setError(`That isn’t a link we can play. Use ${SUPPORTED_EMBED_SITES}.`);
      onEmbed(raw);
      onClose();
      return;
    }
    if (!raw) { editor.chain().focus().extendMarkRange('link').unsetLink().run(); return onClose(); }
    const withScheme = /^[a-z]+:/i.test(raw) ? raw : `https://${raw}`;
    const href = safeHref(withScheme);
    if (!href) return setError('Use a web address that starts with https://, or an email link.');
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
        {kind === 'link' ? 'Link address' : 'Video or audio link'}
        <input id={inputId} autoFocus type="url" inputMode="url" value={url} onChange={(e) => { setUrl(e.target.value); setError(null); }}
          placeholder={kind === 'link' ? 'https://' : 'https://youtu.be/…'}
          aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined}
          className="mt-1 w-full border border-line bg-surface-2 px-2.5 py-1.5 text-sm normal-case tracking-normal text-text focus:border-tungsten focus:outline-none" />
      </label>
      <button type="button" onClick={apply} className="label-caps bg-tungsten px-3 py-2 text-ink hover:brightness-110">{kind === 'link' ? 'Apply' : 'Add player'}</button>
      {kind === 'link' && current && <button type="button" onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onClose(); }} className="label-caps px-2 py-2 text-muted hover:text-danger">Remove link</button>}
      <button type="button" onClick={onClose} className="label-caps px-2 py-2 text-muted hover:text-text">Cancel</button>
      {error ? <p id={errorId} role="alert" className="w-full text-xs text-danger">{error}</p>
        : kind === 'embed' ? <p className="w-full text-[11px] text-muted">Works with {SUPPORTED_EMBED_SITES}.</p> : null}
    </div>
  );
}

function MentionList({ id, state, wrapper, onPick, onHover }: { id: string; state: SuggestState; wrapper: HTMLDivElement | null; onPick: (m: Member) => void; onHover: (index: number) => void }) {
  const box = wrapper?.getBoundingClientRect();
  const r = state.rect;
  const style = box && r && r.height > 0
    ? { top: r.bottom - box.top + 6, left: Math.max(0, Math.min(r.left - box.left, box.width - 288)) }
    : { top: '100%', left: 0 };
  return (
    <ul id={id} role="listbox" aria-label="People to tag" style={style} className="absolute z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] border border-line bg-surface py-1 shadow-2xl">
      {state.items.map((m, i) => (
        <li
          key={m.id}
          id={`${id}-${i}`}
          role="option"
          aria-selected={i === state.index}
          onMouseDown={(e) => { e.preventDefault(); onPick(m); }}
          onMouseEnter={() => onHover(i)}
          className={clsx('flex cursor-pointer items-center gap-2.5 px-3 py-2', i === state.index ? 'bg-tungsten-soft' : 'hover:bg-surface-2')}
        >
          <Avatar member={m} size="sm" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-text">{m.displayName}</span>
            <span className="block truncate text-xs text-muted">@{m.handle}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
