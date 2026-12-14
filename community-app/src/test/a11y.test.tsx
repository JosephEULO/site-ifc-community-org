import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import axe from 'axe-core';
import { adminStore } from '@/core/api/adminStore';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { useSettingsStore } from '@/core/settings/settingsStore';
import { useLayoutStore } from '@/core/layout';
import { currentAccount } from '@/core/auth/session';
import { createDemoAccount } from '@/core/api/mockApi';
import { addHeroSlide, buildViewer, setHeroSettings } from '@/core/api/mockApi';
import { DEFAULT_HERO_SETTINGS } from '@/core/hero';
import { saveGuideSettings } from '@/core/guide';
import { resetDemoLive, saveLiveSettings, scheduleMeeting, startSession } from '@/core/live';

/**
 * Automated accessibility check (axe-core, WCAG 2.2 A/AA rules) on every screen, as each kind of account.
 * Colour contrast can't be measured in jsdom; contrast is checked against the design tokens in contrast.test.ts.
 */
// Radix menus measure themselves; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const SCREENS: [string, string][] = [
  ['/', 'visitor'], ['/', 'member'], ['/spaces', 'member'], ['/spaces/crew-call', 'member'], ['/spaces/lab', 'lab'],
  ['/lab', 'visitor'], ['/lab', 'applicant'], ['/lab/apply', 'member'], ['/lab/apply', 'applicant'],
  ['/members', 'member'], ['/members/maya-okafor', 'member'], ['/me/edit', 'member'], ['/join', 'visitor'],
  ['/events', 'member'], ['/projects', 'member'], ['/talent', 'member'], ['/messages', 'member'],
  ['/admin', 'admin'], ['/admin?tab=modules', 'admin'], ['/admin?tab=spaces', 'admin'], ['/admin?tab=roles', 'admin'],
  ['/admin?tab=audit', 'admin'], ['/admin?tab=members', 'admin'], ['/admin?tab=events', 'admin'], ['/events', 'admin'], ['/members/joseph', 'member'], ['/admin', 'member'], ['/nowhere', 'member'],
  ['/settings', 'member'], ['/settings', 'visitor'], ['/settings', 'admin'],
  ['/sign-in', 'visitor'], ['/sign-in', 'member'], ['/forgot-password', 'visitor'], ['/reset-password', 'visitor'], ['/auth/callback', 'visitor'],
  ['/welcome', 'member'], ['/welcome', 'visitor'], ['/members/maya-okafor', 'visitor'], ['/members', 'visitor'],
  // Milestone 3: notifications, the moderation queue, a post's own page, invite links.
  ['/notifications', 'member'], ['/notifications', 'visitor'], ['/moderation', 'moderator'], ['/moderation', 'member'], ['/posts/p1', 'member'],
  ['/spaces/crew-call?tab=invites', 'moderator'], ['/invite/not-a-code', 'member'],
  // Milestone 5: the Lab page with its invite links (Super Admin), and the review queue with emails and history.
  ['/lab', 'admin'], ['/lab/apply', 'lab'],
  // Milestone 8: search, saved posts, Actors & Crew (searching as a Filmmaker), the library, Discover and discussions.
  ['/talent', 'lab'], ['/search?q=lens', 'member'], ['/search', 'visitor'], ['/saved', 'member'], ['/resources', 'member'], ['/resources', 'admin'],
  ['/discover', 'member'], ['/discover', 'admin'], ['/spaces/crew-call?tab=discussions', 'member'],
  ['/messages/conv-theo-maya', 'member'], ['/challenges', 'member'], ['/challenges/pr1', 'member'], ['/projects/pr2', 'member'], ['/projects/pr2', 'lab'],
  ['/casting', 'member'], ['/casting/cc-marisol', 'member'], ['/casting/cc-marisol', 'lab'], ['/jobs', 'lab'], ['/jobs/job-gaffer', 'member'],
  ['/screening', 'member'], ['/screening', 'moderator'], ['/screening/film-late-shift', 'member'], ['/screening/film-pending', 'moderator'], ['/screening/film-late-shift', 'admin'],
  ['/rough-cuts', 'lab'], ['/rough-cuts/film-rough', 'lab'], ['/rough-cuts/film-rough', 'member'], ['/members/theo-marsh', 'member'],
  // Milestone 9b: the AI guide and Live settings, a Live watch page (with and without Live's tier), the Lounge with Live,
  // and the unsubscribe page from a guide email.
  ['/admin?tab=guide', 'admin'], ['/admin?tab=live', 'admin'], ['/admin?tab=keys', 'admin'], ['/admin?tab=keys', 'moderator'], ['/live/live-lounge', 'lab'], ['/live/live-lounge', 'applicant'],
  ['/live/live-lounge', 'moderator'], ['/spaces/lounge', 'lab'], ['/unsubscribe?token=0123456789abcdef', 'visitor'],
  // Custom guides: Admin, Guides, a guide's profile (members only).
  ['/admin?tab=guides', 'admin'], ['/guides/guide', 'member'], ['/guides/engagement-guide', 'member'], ['/guides/guide', 'visitor'],
  // Legal policies (2026-11-20): switched off (the Super Admin's review copy, and the visitor's "not yet" page).
  ['/terms-of-service', 'admin'], ['/privacy-policy', 'visitor'], ['/account-deletion', 'admin'],
];

/** Screens checked again in the light theme. */
const LIGHT_SCREENS: [string, string][] = [['/', 'member'], ['/lab', 'applicant'], ['/members', 'member'], ['/settings', 'member'], ['/admin', 'admin'], ['/spaces/lounge', 'member'], ['/join', 'visitor']];

async function violations(path: string, accountId: string, act?: (user: ReturnType<typeof userEvent.setup>) => Promise<void>, theme: 'dark' | 'light' = 'dark') {
  useSession.setState({ accountId });
  const memberKey = currentAccount(accountId).memberId ?? 'visitor';
  useSettingsStore.getState().update(memberKey, (st) => ({ ...st, theme }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const { unmount } = render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  // Routes load lazily; under a busy CI runner the first heading can take longer than Testing Library's 1 s default.
  await screen.findAllByRole('heading', { level: 1 }, { timeout: 5000 });
  // Let queries settle so lists and panels are on screen.
  await new Promise((r) => setTimeout(r, 400));
  if (act) { await act(userEvent.setup()); await new Promise((r) => setTimeout(r, 300)); }
  // The whole page, so dialogs rendered in a portal are checked too.
  const result = await axe.run(document.body, {
    // Video players are cross-site frames axe can't look inside (and jsdom can't run).
    iframes: false,
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  unmount();
  return result.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}

describe('accessibility (axe-core)', () => {
  for (const [path, account] of SCREENS) {
    it(`${path} as ${account} has no violations`, async () => {
      expect(await violations(path, account)).toEqual([]);
    }, 15000);
  }

  // The Studio layout (Joey's mockups): every page it redesigns, as a visitor, a member and the Super Admin.
  for (const [path, account] of [['/', 'visitor'], ['/', 'member'], ['/', 'admin'], ['/spaces/lounge', 'member'], ['/discover', 'member'], ['/discover', 'visitor'], ['/members/maya-okafor', 'member'], ['/members/maya-okafor', 'admin'], ['/members/joseph', 'member'], ['/events', 'member'], ['/events', 'admin'], ['/settings', 'member']] as const) {
    it(`${path} as ${account} in the Studio layout has no violations`, async () => {
      useLayoutStore.setState({ choice: 'studio', openGroups: {} });
      expect(await violations(path, account)).toEqual([]);
    }, 20000);
  }

  // The calm layout (layout module): the screens it changes most, as a member and as the Super Admin.
  for (const [path, account] of [['/', 'member'], ['/', 'admin'], ['/members/maya-okafor', 'admin'], ['/events', 'member'], ['/jobs', 'member'], ['/settings', 'member']] as const) {
    it(`${path} as ${account} in the calm layout has no violations`, async () => {
      useLayoutStore.setState({ choice: 'calm', openGroups: { community: true, create: true, learn: true, staff: true } });
      expect(await violations(path, account)).toEqual([]);
    }, 15000);
  }

  // Legal policies switched on: the public pages, and the Terms box on Join and on the Lab application.
  for (const [path, account] of [['/terms-of-service', 'visitor'], ['/account-deletion', 'member'], ['/join', 'visitor'], ['/lab/apply', 'member']] as const) {
    it(`${path} as ${account} with Legal policies on has no violations`, async () => {
      adminStore.setModule('legal_policies', true);
      try { expect(await violations(path, account)).toEqual([]); } finally { adminStore.setModule('legal_policies', false); }
    }, 15000);
  }

  for (const [path, account] of LIGHT_SCREENS) {
    it(`${path} as ${account} in the light theme has no violations`, async () => {
      expect(await violations(path, account, async () => {
        expect(document.documentElement.dataset.theme).toBe('light');
      }, 'light')).toEqual([]);
    }, 15000);
  }

  it('the chat dock tabs, an application and a film submission have no violations', async () => {
    expect(await violations('/', 'member', async (user) => {
      await user.click(await screen.findByRole('button', { name: /^Open chats/ }));
      await screen.findByText(/Anyone shooting this weekend/);
    })).toEqual([]);
    expect(await violations('/', 'member', async (user) => {
      await user.click(await screen.findByRole('button', { name: /^Open chats/ }));
      await user.click(await screen.findByRole('tab', { name: /Messages/ }));
      await screen.findByRole('list', { name: 'Your conversations' });
    })).toEqual([]);
    expect(await violations('/casting/cc-marisol', 'lab', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Apply' }));
      await screen.findByRole('dialog');
    })).toEqual([]);
    expect(await violations('/rough-cuts', 'lab', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Share a rough cut' }));
      await screen.findByRole('dialog');
    })).toEqual([]);
  }, 30000);

  it('the guide editor and a chat with a guide have no violations', async () => {
    expect(await violations('/admin?tab=guides', 'admin', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Edit Engagement guide' }));
      await screen.findByRole('region', { name: 'Edit Engagement guide' });
    })).toEqual([]);
    expect(await violations('/admin?tab=guides', 'admin', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'New guide' }));
      await screen.findByRole('region', { name: 'New guide' });
    })).toEqual([]);
    await saveGuideSettings(buildViewer('m-joseph'), { guideOn: true });
    expect(await violations('/guides/guide', 'member', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Chat' }));
      await user.type(screen.getByLabelText('Your first message to Community guide'), 'Hello');
      await user.click(screen.getByRole('button', { name: 'Send' }));
      await screen.findByRole('list', { name: 'Messages with Community guide' });
    })).toEqual([]);
    await saveGuideSettings(buildViewer('m-joseph'), { guideOn: false });
  }, 30000);

  it('the Go live and End session dialogs have no violations', async () => {
    expect(await violations('/spaces/crew-call', 'admin', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Go live' }));
      await screen.findByRole('dialog');
    })).toEqual([]);
    expect(await violations('/live/live-lounge', 'moderator', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'End session' }));
      await screen.findByRole('dialog');
    })).toEqual([]);
  }, 30000);

  it('Meetings, the meeting dialog, an Other link and a link that plays in the page have no violations', async () => {
    const admin = buildViewer('m-joseph');
    await saveLiveSettings(admin, { meetingsOn: true, cameraProvider: 'other', cameraOn: true });
    const later = await scheduleMeeting(admin, { spaceId: 'space-crew', title: 'Budget clinic', description: 'Bring numbers.', startsAt: new Date(Date.now() + 86_400_000).toISOString() });
    const now = await scheduleMeeting(admin, { spaceId: 'space-crew', title: 'Crew huddle', description: '', startsAt: null });
    expect(await violations('/spaces/crew-call', 'admin', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Start a meeting' }));
      await screen.findByRole('dialog');
    })).toEqual([]);
    expect(await violations('/spaces/crew-call', 'admin', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Go live' }));
      await user.click(await screen.findByRole('radio', { name: /Another link/ }));
      await user.type(screen.getByLabelText(/^Link/), 'https://restream.example.tv/room/42');
    })).toEqual([]);
    expect(await violations(`/meetings/${later.ok ? later.value : ''}`, 'lab')).toEqual([]);
    expect(await violations(`/meetings/${now.ok ? now.value : ''}`, 'admin', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Join meeting' }));
      await screen.findByRole('button', { name: 'Leave' });
    })).toEqual([]);
    const join = await startSession(admin, { spaceId: 'space-crew', kind: 'other', link: 'https://restream.example.tv/room/42', title: 'Elsewhere', description: '' });
    expect(await violations(`/live/${join.ok ? join.value : ''}`, 'admin')).toEqual([]);
    resetDemoLive();
    await saveLiveSettings(admin, { cameraProvider: 'other', cameraOn: true });
    const video = await startSession(admin, { spaceId: 'space-crew', kind: 'other', link: 'https://files.example.org/talk.mp4', title: 'A recorded talk', description: '' });
    expect(await violations(`/live/${video.ok ? video.value : ''}`, 'lab')).toEqual([]);
    resetDemoLive();
  }, 40000);

  it('the report dialog and a made invite link have no violations', async () => {
    expect(await violations('/posts/p5', 'member', async (user) => {
      const trigger = await screen.findByRole('button', { name: "Options for Nia Brooks's post" });
      trigger.focus();
      await user.keyboard('{Enter}');
      await user.click(await screen.findByRole('menuitem', { name: 'Report post' }));
      await screen.findByRole('dialog', { name: 'Report this post' });
    })).toEqual([]);
    expect(await violations('/spaces/crew-call?tab=invites', 'moderator', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Make a link' }));
      await screen.findByRole('textbox', { name: /Your new link/ });
    })).toEqual([]);
  }, 20000);

  it('the post composer dialog has no violations', async () => {
    expect(await violations('/lab', 'lab', async (user) => {
      await user.click(await screen.findByRole('button', { name: /Share with Lab members/ }));
      await screen.findByRole('dialog');
    })).toEqual([]);
  }, 15000);

  it('the Lab decision dialog (message and internal note) and the email list have no violations', async () => {
    expect(await violations('/admin', 'admin', async (user) => {
      const summary = (await screen.findAllByText(/^Emails to /))[0]!;
      await user.click(summary);
      await user.click(await screen.findByRole('button', { name: 'Decline Theo Marsh' }));
      await screen.findByRole('dialog', { name: 'Decline this application?' });
    })).toEqual([]);
  }, 15000);

  it('the Lab application form with errors has no violations', async () => {
    expect(await violations('/lab/apply', 'member', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Send application' }));
      await screen.findAllByRole('alert');
    })).toEqual([]);
  }, 15000);

  it('the approval dialog has no violations', async () => {
    expect(await violations('/admin', 'admin', async (user) => {
      await user.click((await screen.findAllByRole('button', { name: /^Approve / }))[0]!);
      await screen.findByRole('alertdialog').catch(() => screen.findByRole('dialog'));
    })).toEqual([]);
  }, 15000);

  it('a Room banner with slides, and its Edit slides dialog, have no violations', async () => {
    const sam = buildViewer('m-sam');
    const owner = { kind: 'space' as const, id: 'space-crew' };
    await addHeroSlide(sam, owner, { kind: 'picture', picture: { from: '#c9a24a', to: '#2a1f0a', alt: 'Light stands', src: 'blob:test/1' }, headline: 'Crew call Friday', buttonLabel: 'See events', buttonHref: '/events' });
    await addHeroSlide(sam, owner, { kind: 'video', videoUrl: 'https://vimeo.com/123456789', headline: 'Behind the scenes' });
    await setHeroSettings(sam, owner, { ...DEFAULT_HERO_SETTINGS, showText: true });
    expect(await violations('/spaces/crew-call', 'member')).toEqual([]);
    expect(await violations('/spaces/crew-call?tab=admin', 'moderator', async (user) => {
      await user.click(await screen.findByRole('button', { name: /^Edit slides/ }));
      await screen.findByRole('dialog', { name: 'Banner slides' });
    })).toEqual([]);
  }, 20000);

  it('an event card’s Admin section and About editor, and the Home Admin section, have no violations', async () => {
    expect(await violations('/events', 'moderator', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Admin: Self-Tape Clinic' }));
      await user.click(await screen.findByRole('button', { name: 'Edit About for Self-Tape Clinic' }));
      await screen.findByRole('textbox', { name: 'About Self-Tape Clinic' });
    })).toEqual([]);
    expect(await violations('/', 'admin', async (user) => {
      await user.click(await screen.findByRole('button', { name: /^Admin: the Home page/ }));
      await screen.findByRole('button', { name: /^Edit slides/ });
    })).toEqual([]);
  }, 20000);

  it('a profile’s Admin tab has no violations', async () => {
    expect(await violations('/members/maya-okafor?tab=admin', 'member', async () => {
      await screen.findByRole('switch', { name: 'Show the profile picture over the banner' });
    })).toEqual([]);
  }, 20000);

  it('the Room editor dialog has no violations', async () => {
    expect(await violations('/admin?tab=spaces', 'admin', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Edit Crew Call' }));
      await screen.findByRole('dialog');
    })).toEqual([]);
  }, 15000);

  it('the join form with errors has no violations', async () => {
    expect(await violations('/join', 'visitor', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Create my account' }));
      await screen.findByText('Add your first name.');
    })).toEqual([]);
  }, 15000);

  it('the sign-in form with the preview note has no violations', async () => {
    expect(await violations('/sign-in', 'visitor', async (user) => {
      await user.type(await screen.findByLabelText('Email'), 'maya@example.com');
      await user.type(screen.getByLabelText('Password'), 'whatever123');
      await user.click(screen.getByRole('button', { name: 'Sign in' }));
      await screen.findByText(/This preview uses demo accounts/);
    })).toEqual([]);
  }, 15000);

  it('a guided setup step has no violations', async () => {
    const r = await createDemoAccount({ firstName: 'Ana', lastName: 'Ruiz', email: 'ana@example.com', password: 'lights-camera-2026' });
    if (!r.ok) throw new Error('no account');
    useSession.setState({ joinedMemberId: r.value.id });
    expect(await violations('/welcome?step=roles', 'joined')).toEqual([]);
    expect(await violations('/welcome?step=photo', 'joined')).toEqual([]);
    expect(await violations('/', 'joined')).toEqual([]);
  }, 20000);

  it('the delete-account dialog has no violations', async () => {
    expect(await violations('/settings', 'member', async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Delete my account' }));
      await screen.findByRole('alertdialog');
    })).toEqual([]);
  }, 15000);
});
