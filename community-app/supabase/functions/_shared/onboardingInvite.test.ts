import { describe, expect, it } from 'vitest';
import { inviteLink, renderInviteEmail } from './onboardingInvite';

const token = 'a'.repeat(64);

describe('onboarding invite email', () => {
  it('links to the join page on the first https app address, and only for a real token', () => {
    expect(inviteLink('http://localhost:5173, https://ifc-staging.pages.dev', token)).toBe(`https://ifc-staging.pages.dev/join?invite=${token}`);
    expect(inviteLink('https://ifc-staging.pages.dev', 'nope')).toBeNull();
    expect(inviteLink(undefined, token)).toBeNull();
    expect(inviteLink('javascript:alert(1)', token)).toBeNull();
  });

  it('escapes the name and keeps the link in both versions', () => {
    const link = `https://ifc-staging.pages.dev/join?invite=${token}`;
    const e = renderInviteEmail('<b>Nia</b>', link);
    expect(e.html).toContain('Hi &lt;b&gt;Nia&lt;/b&gt;,');
    expect(e.html).not.toContain('<b>Nia');
    expect(e.html).toContain(`href="${link}"`);
    expect(e.text).toContain(link);
    expect(renderInviteEmail('  ', link).text.startsWith('Hi,')).toBe(true);
  });
});
