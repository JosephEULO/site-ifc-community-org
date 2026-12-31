/**
 * Chapters (Joey, Nov 18: "Build it"; Nov 20: ten chapters, each its own site, guest preview): the list, a chapter's
 * page, joining, a coordinator's edit, the Admin panel, events by chapter, and a chapter's own site for members and
 * guests. Off to start, and every chapter closed: only the Super Admin sees them then.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { createReferralLink, getBillingSettings, saveBillingSettings } from '@/core/billing';
import { addCoordinator, draftOf, listChapters, openDemoChapters, saveChapter, setChapterModule } from '@/core/chapters';
import { useLayoutStore } from '@/core/layout';
import { SEEDED_CHAPTERS, TESTVILLE_NAME, TESTVILLE_SLUG, addTestville } from '@/test/chapterFixtures';

const W = { timeout: 8000 };
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const on = (extra: Record<string, boolean> = {}) => { adminStore.replaceModules({ chapters: true, ...extra }); openDemoChapters(); };
const admin = () => buildViewer('m-joseph');
async function linkSpace(slug: string, spaceId: string) {
  const c = (await listChapters(admin())).find((x) => x.slug === slug)!;
  await saveChapter(admin(), c.id, { ...draftOf(c), spaceId });
  return c;
}

describe('chapters', () => {
  it('is hidden from members while off', { timeout: 20000 }, async () => {
    await addTestville();
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters');
    expect(await screen.findByText('Chapters aren’t open yet', undefined, W)).toBeInTheDocument();
    expect(screen.queryByText(TESTVILLE_NAME)).not.toBeInTheDocument();
  });

  it('shows the Super Admin the ten chapters in Joey’s order while off, with a note', { timeout: 20000 }, async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/chapters');
    const list = await screen.findByRole('list', { name: 'All chapters' }, W);
    expect(SEEDED_CHAPTERS).toHaveLength(10);
    expect(within(list).getAllByRole('heading').map((h) => h.textContent)).toEqual(SEEDED_CHAPTERS.map((c) => c.name));
    expect(within(list).getAllByText('Closed')).toHaveLength(10);
    expect(screen.getByText('Chapters are switched off, so only you can see them.')).toBeInTheDocument();
  });

  it('lets a member join and leave a chapter from its page', { timeout: 20000 }, async () => {
    on();
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/chapters/newjersey');
    const join = await screen.findByRole('button', { name: 'Join the New Jersey chapter' }, W);
    expect(join).toHaveAttribute('aria-pressed', 'false');
    await user.click(join);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Leave the New Jersey chapter' })).toHaveAttribute('aria-pressed', 'true'), W);
    expect(within(screen.getByRole('region', { name: 'Members' })).getByText('Maya Okafor')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Leave the New Jersey chapter' }));
    expect(await screen.findByRole('button', { name: 'Join the New Jersey chapter' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit page' })).not.toBeInTheDocument();
  });

  it('lets a member from elsewhere visit, and their coordinator invite them to take part', { timeout: 20000 }, async () => {
    on();
    await addCoordinator(admin(), 'chapter-chi', 'm-sam');
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters/chicago');
    expect(await screen.findByText('For filmmakers in its area', undefined, W)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join the Chicago chapter' })).not.toBeInTheDocument();
    cleanup();
    useSession.setState({ accountId: 'moderator' });
    const user = userEvent.setup();
    renderAt('/chapters/chicago');
    const area = await screen.findByRole('region', { name: 'Who takes part' }, W);
    await user.click(within(area).getByText(/Invites/));
    await waitFor(() => expect(within(area).getAllByRole('option').length).toBeGreaterThan(1), W);
    await user.selectOptions(within(area).getByLabelText('Invite someone from elsewhere'), 'm-maya');
    await user.click(within(area).getByRole('button', { name: 'Invite' }));
    expect(await within(area).findByText(/invited by Sam Whitlock/, undefined, W)).toBeInTheDocument();
    expect(adminStore.audit().map((a) => a.summary)).toContain('Invited Maya Okafor to the Chicago chapter');
    cleanup();
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters/chicago');
    expect(await screen.findByRole('button', { name: 'Join the Chicago chapter' }, W)).toBeInTheDocument();
  });

  it('shows open chapters as cards on the main community, opening each chapter’s site', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ chapters: true });
    useSession.setState({ accountId: 'member' });
    renderAt('/');
    await screen.findByRole('heading', { name: 'Community feed' }, W).catch(() => null);
    expect(screen.queryByRole('list', { name: 'Local chapters' })).not.toBeInTheDocument();
    cleanup();
    on();
    renderAt('/');
    const cards = await screen.findByRole('list', { name: 'Local chapters' }, W);
    expect(within(cards).getAllByRole('link')).toHaveLength(6);
    expect(within(cards).getByRole('link', { name: 'Open the Las Vegas chapter’s site' })).toHaveAttribute('href', '/?site=vegas');
    // Hers first, with Join on the card (moved from her profile, Dec 23, 2026); the rest only open.
    expect(within(cards).getAllByRole('link')[0]).toHaveAccessibleName('Open the New Jersey chapter’s site');
    await userEvent.click(within(cards).getByRole('button', { name: 'Join the New Jersey chapter' }));
    expect(await within(cards).findByRole('button', { name: 'Leave the New Jersey chapter' }, W)).toHaveAttribute('aria-pressed', 'true');
    expect(within(cards).getAllByRole('button')).toHaveLength(1);
    cleanup();
    renderAt('/members/maya-okafor');
    expect(await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New Jersey chapter/ })).not.toBeInTheDocument();
    for (const layout of ['studio'] as const) {
      cleanup();
      useLayoutStore.setState({ choice: layout });
      renderAt('/');
      expect(await screen.findByRole('list', { name: 'Local chapters' }, W)).toBeInTheDocument();
    }
  });

  it('lets a coordinator edit their chapter’s description, and nobody else', { timeout: 20000 }, async () => {
    const testville = await addTestville();
    on();
    await addCoordinator(admin(), testville.id, 'm-maya');
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    await user.click(await screen.findByRole('button', { name: 'Edit page' }, W));
    const dialog = await screen.findByRole('dialog', { name: `Edit the ${TESTVILLE_NAME} page` }, W);
    const box = within(dialog).getByLabelText('Description');
    await user.clear(box);
    await user.type(box, 'Testville and beyond.');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Testville and beyond.', undefined, W)).toBeInTheDocument();
    // Not the New Jersey page.
    cleanup();
    renderAt('/chapters/newjersey');
    await screen.findByRole('button', { name: 'Join the New Jersey chapter' }, W);
    expect(screen.queryByRole('button', { name: 'Edit page' })).not.toBeInTheDocument();
    // And nobody else on the Testville page.
    cleanup();
    useSession.setState({ accountId: 'moderator' });
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    await screen.findByText('For filmmakers in its area', undefined, W);
    expect(screen.queryByRole('button', { name: 'Edit page' })).not.toBeInTheDocument();
  });

  it('lets the Super Admin pick a coordinator in Admin', { timeout: 20000 }, async () => {
    await addTestville();
    on();
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=chapters');
    const panel = await screen.findByRole('region', { name: 'Chapters' }, W);
    const list = await within(panel).findByRole('list', { name: 'Chapters in order' }, W);
    const rows = within(list).getAllByRole('listitem').filter((r) => r.parentElement === list);
    const row = rows.find((r) => within(r).queryByRole('link', { name: TESTVILLE_NAME }))!;
    await waitFor(() => expect(within(row).getAllByRole('option').length).toBeGreaterThan(1), W);
    await user.selectOptions(within(row).getByLabelText('Add a coordinator'), 'm-maya');
    await user.click(within(row).getByRole('button', { name: 'Make coordinator' }));
    expect(await within(panel).findByRole('list', { name: `Coordinators of the ${TESTVILLE_NAME} chapter` }, W)).toHaveTextContent('Maya Okafor');
    expect(adminStore.audit().at(-1)).toMatchObject({ area: 'site', summary: `Made Maya Okafor a coordinator of the ${TESTVILLE_NAME} chapter` });
  });

  for (const who of ['moderator', 'member'] as const) {
    it(`keeps the Admin tab from a ${who}`, { timeout: 20000 }, async () => {
      on();
      useSession.setState({ accountId: who });
      renderAt('/admin?tab=chapters');
      expect(await screen.findByText('Admins only', undefined, W)).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Chapters' })).not.toBeInTheDocument();
    });
  }

  for (const layout of ['classic', 'studio'] as const) {
    it(`filters Events by chapter in the ${layout} layout`, { timeout: 20000 }, async () => {
      on();
      useLayoutStore.setState({ choice: layout });
      await linkSpace('newjersey', 'space-crew');
      useSession.setState({ accountId: 'member' });
      const user = userEvent.setup();
      renderAt('/events?chapter=newjersey');
      expect((await screen.findAllByText('Collective Mixer: Jersey City', undefined, W)).length).toBeGreaterThan(0);
      expect(screen.queryByText('Table Read: Member Shorts')).not.toBeInTheDocument();
      const select = screen.getByLabelText('Chapter');
      expect(select).toHaveValue('newjersey');
      expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['All chapters', 'New Jersey']);
      await user.selectOptions(select, '');
      expect((await screen.findAllByText('Table Read: Member Shorts', undefined, W)).length).toBeGreaterThan(0);
    });
  }
});

/** A chapter's own site: testville.theindiefilmcollective.org, opened here the way staging does (?site=, kept for the tab). */
describe('a chapter’s own site', () => {
  const onSite = (slug: string) => window.sessionStorage.setItem('ifc-chapter-site', slug);
  afterEach(() => window.sessionStorage.clear());
  const JOIN = `https://www.theindiefilmcollective.org/?chapter=${TESTVILLE_SLUG}#join`;

  it('tells a guest a closed chapter isn’t open yet, with the public site’s sign-up', { timeout: 20000 }, async () => {
    await addTestville();
    adminStore.replaceModules({ chapters: true, guest_preview: true });
    onSite(TESTVILLE_SLUG);
    useSession.setState({ accountId: 'visitor' });
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'This chapter isn’t open yet' }, W)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Request an invite' })[0]).toHaveAttribute('href', JOIN);
  });

  it('shows a guest the chapter and the way in while guest preview is off for it', { timeout: 20000 }, async () => {
    await addTestville();
    on({ guest_preview: true });
    onSite(TESTVILLE_SLUG);
    useSession.setState({ accountId: 'visitor' });
    renderAt('/events');
    expect(await screen.findByRole('heading', { name: TESTVILLE_NAME }, W)).toBeInTheDocument();
    expect(screen.getByText('Members see the chapter’s events, Space and people. Request an invite to take part.')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Request an invite' })[0]).toHaveAttribute('href', JOIN);
    expect(screen.queryByText('Table Read: Member Shorts')).not.toBeInTheDocument();
  });

  it('lets a guest look around when guest preview is on for the chapter and in Modules, and every join goes to the sign-up', { timeout: 20000 }, async () => {
    await addTestville();
    on({ guest_preview: true });
    const testville = (await listChapters(admin())).find((c) => c.slug === TESTVILLE_SLUG)!;
    await saveChapter(admin(), testville.id, { ...draftOf(testville), guestPreview: true });
    onSite(TESTVILLE_SLUG);
    useSession.setState({ accountId: 'visitor' });
    renderAt('/events');
    expect(await screen.findByText(/You’re looking around as a guest\./, undefined, W)).toBeInTheDocument();
    expect((await screen.findAllByText('Table Read: Member Shorts', undefined, W)).length).toBeGreaterThan(0);
    for (const link of screen.getAllByRole('link', { name: /Request an invite/ })) expect(link).toHaveAttribute('href', JOIN);
  });

  it('keeps guests out when the Guest preview module is off, even if the chapter allows it', { timeout: 20000 }, async () => {
    await addTestville();
    on();
    const testville = (await listChapters(admin())).find((c) => c.slug === TESTVILLE_SLUG)!;
    await saveChapter(admin(), testville.id, { ...draftOf(testville), guestPreview: true });
    onSite(TESTVILLE_SLUG);
    useSession.setState({ accountId: 'visitor' });
    renderAt('/events');
    expect(await screen.findByText('Members see the chapter’s events, Space and people. Request an invite to take part.', undefined, W)).toBeInTheDocument();
    expect(screen.queryByText(/You’re looking around as a guest\./)).not.toBeInTheDocument();
  });

  it('sends /join on a chapter’s site to the public site’s sign-up', { timeout: 20000 }, async () => {
    await addTestville();
    on();
    onSite(TESTVILLE_SLUG);
    useSession.setState({ accountId: 'visitor' });
    renderAt('/join');
    expect(await screen.findByText(/Taking you to the invite request/, undefined, W)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Request an invite' }).map((a) => a.getAttribute('href'))).toContain(JOIN);
  });

  it('sends a plain Request an invite visit to /join on the community’s site to the invite request while Invite-only joining is on', { timeout: 20000 }, async () => {
    on({ onboarding: true, invite_only_join: true });
    useSession.setState({ accountId: 'visitor' });
    renderAt('/join');
    expect(await screen.findByText(/Taking you to the invite request/, undefined, W)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Request an invite' }).map((a) => a.getAttribute('href'))).toContain('https://www.theindiefilmcollective.org/#join');
  });

  describe('someone who opened a member’s invite link first (REFERRAL-CREDIT-001)', () => {
    const hrefs = () => screen.getAllByRole('link', { name: 'Request an invite' }).map((a) => a.getAttribute('href'));
    /** Opens the member's real link in the preview, as a visitor, and waits for its page. */
    async function openInvite(modules: Record<string, boolean>, slug?: string) {
      on({ onboarding: true, invite_only_join: true, ...modules });
      const s = (await getBillingSettings(admin()))!;
      await saveBillingSettings(admin(), { ...s, referralLinksFor: 'everyone' });
      const made = await createReferralLink(buildViewer('m-theo'));
      if (!made.ok || !made.value.token) throw new Error('no link');
      if (slug) {
        const c = (await listChapters(admin())).find((x) => x.slug === slug)!;
        await saveChapter(admin(), c.id, { ...draftOf(c), guestPreview: true });
        onSite(slug);
      }
      useSession.setState({ accountId: 'visitor' });
      const router = renderAt(`/r/${made.value.token}`);
      expect(await screen.findByRole('heading', { name: 'Theo Marsh invited you to the Indie Film Collective' }, W)).toBeInTheDocument();
      return { token: made.value.token, router };
    }

    it('carries the inviter’s code to the invite request', { timeout: 20000 }, async () => {
      const { token, router } = await openInvite({ invite_to_front_signup: true });
      await userEvent.setup().click(within(screen.getByRole('main')).getByRole('link', { name: 'Request an invite' }));
      expect(await screen.findByText(/Taking you to the invite request/, undefined, W)).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/join');
      expect(hrefs()).toContain(`https://www.theindiefilmcollective.org/?ref=${token}#join`);
    });

    it('sends them without it while the main site’s invite sign-up is off, since it would only send them back here', { timeout: 20000 }, async () => {
      await openInvite({ invite_to_front_signup: false });
      await userEvent.setup().click(within(screen.getByRole('main')).getByRole('link', { name: 'Request an invite' }));
      expect(await screen.findByText(/Taking you to the invite request/, undefined, W)).toBeInTheDocument();
      expect(hrefs()).toContain('https://www.theindiefilmcollective.org/#join');
    });

    it('carries it from every Request an invite link on a chapter’s site too, with the chapter', { timeout: 20000 }, async () => {
      await addTestville();
      const { token } = await openInvite({ invite_to_front_signup: true, guest_preview: true }, TESTVILLE_SLUG);
      const outside = await waitFor(() => { const all = hrefs().filter((h) => h!.startsWith('https:')); expect(all.length).toBeGreaterThanOrEqual(2); return all; }, W);
      for (const h of outside) expect(h).toBe(`https://www.theindiefilmcollective.org/?chapter=${TESTVILLE_SLUG}&ref=${token}#join`);
    });
  });

  it('keeps the Join page on the community’s site for an invite link, and while Invite-only joining is off', { timeout: 20000 }, async () => {
    on({ onboarding: true, invite_only_join: true });
    useSession.setState({ accountId: 'visitor' });
    renderAt('/join?invite=not-a-real-token-but-present');
    expect(await screen.findByRole('heading', { name: 'Join the Collective' }, W)).toBeInTheDocument();
    expect(screen.queryByText(/Taking you to the invite request/)).not.toBeInTheDocument();
    cleanup();
    on({ onboarding: true });
    renderAt('/join');
    expect(await screen.findByRole('heading', { name: 'Join the Collective' }, W)).toBeInTheDocument();
    expect(screen.queryByText(/Taking you to the invite request/)).not.toBeInTheDocument();
  });

  it('opens on the chapter’s home for a member, with only its switched-on pages in the menu', { timeout: 20000 }, async () => {
    const testville = await addTestville();
    on();
    await setChapterModule(admin(), testville.id, 'jobs', false);
    onSite(TESTVILLE_SLUG);
    useSession.setState({ accountId: 'member' });
    renderAt('/');
    expect(await screen.findByRole('heading', { name: TESTVILLE_NAME, level: 1 }, W)).toBeInTheDocument();
    const nav = screen.getAllByRole('navigation')[0]!;
    expect(within(nav).queryByRole('link', { name: 'Job board' })).not.toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Events' })).toBeInTheDocument();
  });
});
