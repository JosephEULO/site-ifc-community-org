#!/usr/bin/env python3
"""Kinds, end dates, Online and the Lab for the demo events, and the Featured pick (file 17, Events page). Writes
supabase/demo/demo-events-directory.sql. Runs after file 12, so the demo events already exist. Features the demo pick
only while nothing is featured yet. Removing demo content deletes the events, and their Featured rows with them."""
import json, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from build_seed_sql import uid, q, KIND

root = pathlib.Path(__file__).resolve().parents[2]
seed = json.loads((root / 'src/core/demo/seed.json').read_text())
out = ['-- Demo events: Events page details and the Featured pick (built by scripts/demo/build_events_dir_sql.py from seed.json).']
for e in seed['events']:
    ends = q(e['endsAt']) if e.get('endsAt') else 'null'
    space = "(select s.id from public.spaces s where s.kind = 'lab' order by s.created_at limit 1)" if e.get('lab') else 'space_id'
    out.append(f"update public.events set kind = {q(KIND[e['kind']])}, ends_at = {ends}, online = {'true' if e.get('online') else 'false'}, "
               f"space_id = {space} where id = {q(uid('event', e['slug']))} and is_demo;")
picks = [uid('event', slug) for slug in seed.get('featuredEvents', [])]
rows = ', '.join(f"({q(i)}::uuid, {n})" for n, i in enumerate(picks, 1))
out.append("insert into public.event_features (event_id, rank)\n  select v.id, v.rank from (values " + rows + ") v(id, rank)\n"
           "  where exists (select 1 from public.events e where e.id = v.id)\n    and not exists (select 1 from public.event_features);")
dest = root / 'supabase/demo/demo-events-directory.sql'
dest.write_text('\n'.join(out) + '\n')
print(dest)
