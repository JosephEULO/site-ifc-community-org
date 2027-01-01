/** Try it: one question at a time, each reply with the page it came from and, for a fix, "Did that do it?". */
import { useEffect, useId, useRef, useState } from 'react';
import { Button, Card, moduleNamespace, useT } from '@/core/public';
import type { Api, Reply } from '../client/api';

interface Turn { question: string; reply: Reply; helped?: boolean }

/** One it answers, one that is a fix, one it has no answer for, one that goes to a person, and one that hints at a crisis. */
const EXAMPLES = ['invite', 'data', 'none', 'person', 'hint'] as const;

/** Takes the place of the two buttons once one is pressed, and the keyboard's place with them. */
function Said({ children }: { children: string }) {
  const at = useRef<HTMLParagraphElement>(null);
  useEffect(() => { at.current?.focus(); }, []);
  return <p ref={at} role="status" tabIndex={-1} className="text-sm">{children}</p>;
}

export function TryIt({ api }: { api: Api }) {
  const { t } = useT(moduleNamespace('support_guide'));
  const id = useId();
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);

  const ask = async (given?: string) => {
    const question = (given ?? text).trim();
    if (!question || asking) return;
    setAsking(true); setError('');
    const r = await api.ask(question);
    setAsking(false);
    if (!r.ok) { setError(r.errors[0] ?? t('screen.failed')); return; }
    setTurns((was) => [...was, { question, reply: r.value }]);
    setText('');
    if (given !== undefined) box.current?.focus(); // the examples are gone now
  };
  const helped = async (turn: Turn, yes: boolean) => {
    if (turn.reply.id === null) return;
    const r = await api.mark(turn.reply.id, { helped: yes });
    if (r.ok) setTurns((was) => was.map((x) => (x.reply.id === turn.reply.id ? { ...x, helped: yes } : x)));
    else setError(r.errors[0] ?? t('screen.failed'));
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text/80">{t('try.note')}</p>
      {turns.length === 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">{t('try.examples')}</p>
          <div className="flex flex-wrap gap-2">{EXAMPLES.map((k) => <Button key={k} type="button" size="sm" variant="secondary" className="as-written" disabled={asking} onClick={() => void ask(t(`examples.${k}`))}>{t(`examples.${k}`)}</Button>)}</div>
        </div>
      )}
      <ol className="flex flex-col gap-4" aria-live="polite">
        {turns.map((x, i) => (
          <li key={i} className="flex flex-col gap-2">
            <p className="as-written max-w-xl self-end whitespace-pre-line break-words rounded-xl bg-surface-2 px-4 py-2.5 text-text"><span className="sr-only">{t('try.you')}: </span>{x.question}</p>
            <Card className="flex max-w-2xl flex-col gap-3 p-5">
              <p className="text-sm font-semibold text-tungsten">{t('try.name')}</p>
              <p className="as-written whitespace-pre-line break-words text-text">{x.reply.text}</p>
              {x.reply.source && <p className="text-sm text-text/80">{t('try.from')} <a className="font-medium text-tungsten" href={x.reply.source.url} target="_blank" rel="noopener noreferrer">{x.reply.source.label}</a></p>}
              <p className="text-xs text-text/75">{t(`wordsBy.${x.reply.wordsBy}`)}{x.reply.draft ? ` ${t('try.draft')}` : ''}</p>
              {x.reply.action === 'answered' && x.reply.source && (x.helped === undefined
                ? <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" size="sm" onClick={() => void helped(x, true)}>{t('try.yes')}</Button><Button type="button" variant="ghost" size="sm" onClick={() => void helped(x, false)}>{t('try.no')}</Button></div>
                : <Said>{t(x.helped ? 'try.glad' : 'try.sorry')}</Said>)}
            </Card>
          </li>
        ))}
      </ol>
      {/* Whatever went wrong, someone in a crisis still sees where to turn. */}
      {error && <div role="alert" className="flex max-w-2xl flex-col gap-2 text-sm"><p className="text-danger">{error}</p>{!error.includes('988') && <p>{t('try.lines')}</p>}</div>}
      <form className="flex max-w-2xl flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
        <label className="text-sm font-medium" htmlFor={id}>{t('try.label')}</label>
        {/* The example is English on every page: the two marks keep its own reading order, so its question mark stays at its end. */}
        <textarea id={id} ref={box} rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={`\u2068${t('try.example')}\u2069`}
          className="as-written rounded-lg border border-line bg-surface px-3 py-2 text-text" />
        <div><Button type="submit" disabled={asking}>{t(asking ? 'try.asking' : 'try.ask')}</Button></div>
      </form>
    </div>
  );
}
