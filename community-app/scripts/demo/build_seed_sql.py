#!/usr/bin/env python3
"""Builds the Demo Content seed (supabase/demo/demo-content-seed.sql) from src/core/demo/seed.json, Joey's mockup data.

Demo people become AI accounts (like the custom guides) that reply in character; projects, Spaces, events and casting
calls become rows marked is_demo. Every id is fixed, so running the seed twice adds nothing new. Pictures point at
/demo/<name>.webp on the site (community-app/public/demo).

Usage: python3 scripts/demo/build_seed_sql.py
"""
import json
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEED = json.loads((ROOT / 'src/core/demo/seed.json').read_text())
NS = uuid.UUID('6b1f3f5e-1d2c-4c8e-9a51-7d0c2f6e9b10')
OUT = ROOT / 'supabase/demo/demo-content-seed.sql'

def uid(kind: str, slug: str) -> str:
    return str(uuid.uuid5(NS, f'ifc-demo:{kind}:{slug}'))

def q(s) -> str:
    if s is None:
        return 'null'
    return "'" + str(s).replace("'", "''") + "'"

def arr(items) -> str:
    return 'array[' + ', '.join(q(i) for i in items) + ']::text[]' if items else "'{}'::text[]"

def pic(name: str) -> str:
    if not (ROOT / 'public/demo' / f'{name}.webp').exists():
        return 'null'
    return q(json.dumps({'url': f'/demo/{name}.webp'})) + '::jsonb'

KIND = {'Rough Cuts': 'rough_cuts', 'Meetup': 'meetup', 'Workshop': 'workshop', 'Screening': 'screening', 'Panel': 'panel', 'Challenge': 'challenge'}
ROLE_WORDS = {
    'director': 'director', 'producer': 'producer', 'cinematographer': 'cinematographer', 'camera-operator': 'camera operator',
    'gaffer': 'gaffer', 'editor': 'editor', 'colorist': 'colorist', 'development': 'development producer',
    'production-sound-mixer': 'production sound mixer', 're-recording-mixer': 're-recording mixer', 'actor': 'actor',
    'voice-actor': 'voice actor', 'screenwriter': 'screenwriter', 'writer': 'writer', 'production-designer': 'production designer',
    'art-director': 'art director', 'line-producer': 'line producer', 'best-boy': 'best boy', 'story-editor': 'story editor',
    'assistant-director': 'assistant director', 'vfx-artist': 'VFX artist', 'boom-operator': 'boom operator',
    'executive-producer': 'executive producer', 'makeup-artist': 'hair and makeup artist', 'sfx-makeup': 'SFX makeup artist',
    'first-ac': '1st AC', 'drone-operator': 'drone operator', 'casting-director': 'casting director', 'assistant-editor': 'assistant editor',
    'photographer': 'photographer', 'production-manager': 'production manager', 'composer': 'composer', 'musician': 'musician',
    'host': 'host', 'costume-designer': 'costume designer',
}
# Which demo Spaces each demo person belongs to.
JOINS = {
    'elena-rivera': ['indie-filmmakers', 'directors-circle', 'producers-exchange', 'film-challenges'],
    'marcus-reed': ['indie-filmmakers', 'cinematography', 'film-challenges'],
    'lena-cho': ['post-production', 'film-editing', 'indie-filmmakers'],
    'darius-cole': ['producers-exchange', 'indie-filmmakers', 'film-challenges'],
    'victor-diaz': ['sound-music', 'post-production'],
    'jasmine-allen': ['actors-network', 'indie-filmmakers', 'film-challenges'],
    'ethan-brooks': ['writers-room', 'indie-filmmakers'],
    'marisol-vega': ['production-design', 'indie-filmmakers', 'vfx-motion'],
    'priya-raman': ['producers-exchange', 'indie-filmmakers'],
    'frank-dellaro': ['cinematography', 'indie-filmmakers'],
    'nia-thompson': ['writers-room', 'film-challenges'],
    'mateo-alvarez': ['directors-circle', 'indie-filmmakers', 'film-challenges'],
    'kenji-watanabe': ['post-production', 'vfx-motion'],
    'siobhan-kelly': ['actors-network', 'film-challenges'],
    'omar-haddad': ['sound-music', 'indie-filmmakers'],
    'gordon-hayes': ['producers-exchange'],
    'maricel-santos': ['production-design', 'actors-network'],
    'tyler-brennan': ['cinematography', 'film-challenges'],
    'lucia-moreno': ['actors-network', 'indie-filmmakers'],
    'jordan-kim': ['film-editing', 'post-production'],
    # Added 2026-11-16 (Joey: "Make all 9 demo people"), file 14.
    'maya-okafor': ['cinematography', 'indie-filmmakers', 'film-challenges'],
    'sam-whitlock': ['producers-exchange', 'indie-filmmakers'],
    'rosa-delgado': ['film-editing', 'post-production', 'directors-circle'],
    'amara-lin': ['writers-room', 'indie-filmmakers'],
    'dev-patel-rios': ['sound-music', 'post-production'],
    'june-park': ['actors-network', 'sound-music'],
    'luis-ferreira': ['cinematography', 'indie-filmmakers'],
    'nia-brooks': ['production-design', 'actors-network'],
    'theo-marsh': ['actors-network', 'directors-circle', 'film-challenges'],
}
# The 9 people file 14 adds to a database that already ran file 12.
FILE_14 = ['maya-okafor', 'sam-whitlock', 'rosa-delgado', 'amara-lin', 'dev-patel-rios', 'june-park', 'luis-ferreira', 'nia-brooks', 'theo-marsh']

def instructions(p: dict) -> str:
    roles = ', '.join(ROLE_WORDS.get(r, r) for r in p['roles'])
    titles = [x['title'] for x in SEED['projects'] if x['owner'] == p['slug']]
    work = f" Projects on the site: {', '.join(titles)}." if titles else ''
    text = (
        f"You are playing {p['name']}, one of the sample member profiles the Collective shows as demo content. "
        f"Speak in the first person as {p['name']}: {p['bio']} Based in {p['city']}. Works as {roles}.{work} "
        "The members who write to you are real people exploring the community: be friendly, talk shop, and ask about their own work. "
        "If anyone asks whether you are a real person, say plainly that you are an AI playing a sample profile. "
        "Never agree to meet, hire, pay, work together outside this chat, share contact details or promise anything; "
        "if asked, explain that this is a sample profile and suggest they browse Members or post in the Lounge to find real people."
    )
    assert len(text) <= 2000, p['slug']
    return text

def portfolio(p: dict) -> str:
    """Credits, gear, special skills and samples, as profile portfolio entries ({section: [{id, values}]})."""
    out = {sec: [{'id': f"demo-{p['slug']}-{sec}-{n}", 'values': vals} for n, vals in enumerate(items, 1)]
           for sec, items in p.get('portfolio', {}).items()}
    return q(json.dumps(out, ensure_ascii=False)) + '::jsonb'

def profiles_sql(people, label: str) -> str:
    """File 15: full profiles (bio, skills, portfolio) and the AI guide's background, for demo people already there."""
    out = [f'-- {label} (built by scripts/demo/build_seed_sql.py; do not edit by hand).',
           '-- Needs files 12 and 14. Safe to run twice.', 'begin;', "select set_config('ifc.ai_tag_change', 'on', true);", '']
    for p in people:
        i = uid('person', p['slug'])
        out.append(f"update public.profiles set bio = {q(p['bio'])}, skills = {arr(p['skills'])}, portfolio = {portfolio(p)} where id = {q(i)} and is_demo;")
        out.append(f"update public.guides set instructions = {q(instructions(p))}, personality = {q(p['persona'])} where profile_id = {q(i)};")
    out += ['', 'commit;', '']
    return '\n'.join(out)

def people_sql(people) -> list:
    """AI accounts (no email, no sign-in) with their profile, roles and an in-character guide."""
    out = []
    for p in people:
        i = uid('person', p['slug'])
        out.append(f"do $$ begin if not exists (select 1 from auth.users where id = {q(i)}) then "
                   f"perform private.create_guide_account({q(i)}, {q(p['name'])}, {q(p['slug'])}); end if; end $$;")
        out.append(
            f"update public.profiles set is_demo = true, ai_tag = false, display_name = {q(p['name'])}, bio = {q(p['bio'])}, "
            f"location = {q(p['city'])}, avatar = {pic('person-' + p['slug'])}, banner = {pic('space-indie-filmmakers')}, "
            f"skills = {arr(p['skills'])}, portfolio = {portfolio(p)}, availability = {q(p.get('available'))}, open_to_collaborate = true, "
            f"onboarding_finished_at = coalesce(onboarding_finished_at, now()) where id = {q(i)};")
        for rank, role in enumerate(p['roles'][:3], 1):
            out.append(f"insert into public.profile_roles (profile_id, role_id, rank) values ({q(i)}, {q(role)}, {rank}) on conflict do nothing;")
        if p.get('verified'):
            out.append(f"insert into public.member_verifications (member_id) values ({q(i)}) on conflict do nothing;")
        out.append(
            "insert into public.guides (profile_id, guide_on, scope, instructions, tone_preset, personality, chat_on, welcome_on, "
            "introductions_on, starters_on, nudges_on, milestones_on, replies_on, quiet_replies_on, space_welcome_on, welcome_email_on, checkin_email_on) "
            f"values ({q(i)}, private.demo_on(), 'spaces', {q(instructions(p))}, 'custom', {q(p['persona'])}, true, "
            "false, false, false, false, false, false, false, false, false, false) on conflict (profile_id) do nothing;")
    return out

def joins_sql(slugs) -> list:
    out = []
    for person in slugs:
        for s in JOINS.get(person, []):
            out.append(f"insert into public.space_members (space_id, profile_id) select {q(uid('space', s))}, {q(uid('person', person))} "
                       f"where exists (select 1 from public.spaces x where x.id = {q(uid('space', s))}) "
                       f"and exists (select 1 from public.profiles x where x.id = {q(uid('person', person))}) on conflict do nothing;")
    return out

def build_more() -> str:
    """File 14: only the 9 people added after file 12, for a database that already ran file 12."""
    people = [p for p in SEED['people'] if p['slug'] in FILE_14]
    assert len(people) == len(FILE_14)
    return '\n'.join([
        '-- Demo Content: 9 more demo people (built by scripts/demo/build_seed_sql.py --more; do not edit by hand).',
        '-- Needs file 12. Safe to run twice: fixed ids, nothing is added a second time.',
        'begin;', "select set_config('ifc.ai_tag_change', 'on', true);", '',
        *people_sql(people), '', '-- Their demo Spaces.', *joins_sql(FILE_14), '', 'commit;', ''])

def build() -> str:
    out = [
        '-- Demo Content seed (built by scripts/demo/build_seed_sql.py from src/core/demo/seed.json; do not edit by hand).',
        '-- Needs migration 20261116160000_demo_content. Safe to run twice: fixed ids, nothing is added a second time.',
        "-- Nothing shows until the Super Admin switches on Admin > Modules > Demo content.",
        'begin;',
        "select set_config('ifc.ai_tag_change', 'on', true);",
        '',
        '-- People: AI accounts (no email, no sign-in) with their profile, roles and an in-character guide.',
        *people_sql(SEED['people']),
    ]
    out += ['', '-- Spaces (a Space whose address is already taken is left out).']
    for s in SEED['spaces']:
        i = uid('space', s['slug'])
        out.append(
            "insert into public.spaces (id, slug, name, tagline, description, visibility, kind, cover, is_demo) "
            f"select {q(i)}, {q(s['slug'])}, {q(s['name'])}, {q(s['tagline'])}, {q(s['tagline'])}, 'public', 'group', {pic('space-' + s['slug'])}, true "
            f"where not exists (select 1 from public.spaces x where x.id = {q(i)} or x.slug = {q(s['slug'])});")
    out += joins_sql(JOINS.keys())
    out += ['', '-- Projects.']
    for p in SEED['projects']:
        i = uid('project', p['slug'])
        out.append(
            "insert into public.projects (id, title, kind, stage, summary, looking_for, still, status, owner_id, is_demo) "
            f"values ({q(i)}, {q(p['title'])}, 'project', {q(p['stage'])}, {q(p['summary'])}, {arr(p['seeking'])}, {pic('demo-' + p['slug'])}, "
            f"'open', {q(uid('person', p['owner']))}, true) on conflict (id) do nothing;")
    out += ['', '-- Events.']
    hosts = ['elena-rivera', 'darius-cole', 'marcus-reed', 'lena-cho', 'elena-rivera', 'lena-cho', 'darius-cole']
    for e, host in zip(SEED['events'], hosts):
        i = uid('event', e['slug'])
        out.append(
            "insert into public.events (id, title, kind, starts_at, location, summary, banner, image, status, created_by, is_demo) "
            f"values ({q(i)}, {q(e['title'])}, {q(KIND[e['kind']])}, {q(e['startsAt'])}, {q(e['location'])}, {q(e['summary'])}, "
            f"{pic(e['picture'])}, {pic(e['picture'])}, 'scheduled', {q(uid('person', host))}, true) on conflict (id) do nothing;")
    out += ['', '-- Casting calls.']
    for c in SEED['castingCalls']:
        i = uid('casting', c['slug'])
        project = q(uid('project', c['project'])) if c['project'] else 'null'
        out.append(
            "insert into public.casting_calls (id, project_id, title, role_name, description, paid, pay, shoot_dates, location, status, created_by, created_at, is_demo) "
            f"values ({q(i)}, {project}, {q(c['title'])}, {q(c['roleName'])}, {q(c['description'])}, {str(c['paid']).lower()}, {q(c['pay'])}, "
            f"{q(c['shootDates'])}, {q(c['location'])}, 'open', {q(uid('person', c['owner']))}, {q(c['createdAt'])}, true) on conflict (id) do nothing;")
    out += ['', 'commit;', '']
    return '\n'.join(out)

MORE = ROOT / 'supabase/demo/demo-content-more-people.sql'

if __name__ == '__main__':
    import sys
    if '--profiles' in sys.argv:
        (ROOT / 'supabase/demo/demo-content-profiles.sql').write_text(profiles_sql(SEED['people'], 'Demo Content: full profiles for all 29 demo people'))
        import subprocess
        old = json.loads(subprocess.run(['git', 'show', 'aaf01ad:community-app/src/core/demo/seed.json'], capture_output=True, text=True, check=True, cwd=ROOT).stdout)
        for o in old['people']:
            o['portfolio'] = {}
        (ROOT / 'supabase/demo/demo-content-profiles-ROLLBACK.sql').write_text(profiles_sql(old['people'], 'Undo for the demo full profiles: short bios back, portfolios emptied'))
        print('profiles written')
        raise SystemExit
    if '--more' in sys.argv:
        MORE.write_text(build_more())
        print(MORE)
        raise SystemExit
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(build())
    print(f'Wrote {OUT.relative_to(ROOT)}')
