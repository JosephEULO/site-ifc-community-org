import { useT } from '@/core/i18n';
import { glowLabel, groupLabel, type RoleColorSettings } from '@/core/roleColors';
import { bandStyle } from './BackstagePass';

/**
 * A printable card for the dark-room test (plan, section 12): one tile per group with its color, pattern, code and
 * necklace name, to hold beside each glow necklace and check which pairs people mix up.
 */
export function GlowTestCard({ settings, paper }: { settings: RoleColorSettings; paper: 'letter' | 'a4' }) {
  const { t } = useT('networking');
  const groups = settings.groups.filter((g) => !g.retired);
  const page = paper === 'a4' ? { w: 8.27, h: 11.69 } : { w: 8.5, h: 11 };
  return (
    <div className="ifc-sheet" style={{ width: `${page.w}in`, height: `${page.h}in`, color: '#111', fontFamily: 'var(--font-sans)' }}>
      <div style={{ position: 'absolute', inset: '0.5in', display: 'grid', gridTemplateRows: 'auto 1fr auto', gap: '0.2in' }}>
        <div>
          <div style={{ fontWeight: 900, fontSize: '20pt', textTransform: 'uppercase' }}>{t('Glow.title')}</div>
          <div style={{ fontSize: '10pt', color: '#444', marginTop: '0.05in' }}>{t('Glow.howTo')}</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.12in' }}>
          {groups.map((g) => (
            <div key={g.id} className="ifc-glow-tile" style={{ ...bandStyle(g), minHeight: '1.1in' }}>
              <span style={{ fontWeight: 800, fontSize: '11pt' }}>{g.code} · {groupLabel(g)}{glowLabel(g) ? ` · ${glowLabel(g)}` : ''}</span>
            </div>
          ))}
        </div>
        <div style={{ fontSize: '9pt', color: '#555' }}>{t('Glow.footer')}</div>
      </div>
    </div>
  );
}
