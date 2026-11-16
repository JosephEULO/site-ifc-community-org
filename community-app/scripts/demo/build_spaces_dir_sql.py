#!/usr/bin/env python3
"""Topics and Featured picks for the demo Spaces (file 13, Spaces page). Writes supabase/demo/demo-spaces-directory.sql.
Runs after file 12, so the demo Spaces already exist. Fills only topics nobody has set, and features the demo Spaces
only while nothing is featured yet. Removing demo content deletes the demo Spaces, and their Featured rows with them."""
import json, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from build_seed_sql import uid, q  # same fixed ids as the demo seed

root = pathlib.Path(__file__).resolve().parents[2]
seed = json.loads((root / 'src/core/demo/seed.json').read_text())
out = ['-- Demo Spaces: topics and Featured picks (built by scripts/demo/build_spaces_dir_sql.py from seed.json).']
for s in seed['spaces']:
    if not s.get('topics'):
        continue
    arr = 'array[' + ', '.join(q(t) for t in s['topics'][:5]) + ']::text[]'
    out.append(f"update public.spaces set topics = {arr} where id = {q(uid('space', s['slug']))} and topics = '{{}}';")
picks = [uid('space', slug) for slug in seed.get('featuredSpaces', [])]
if picks:
    rows = ', '.join(f"({q(i)}::uuid, {n})" for n, i in enumerate(picks, 1))
    out.append("insert into public.space_features (space_id, rank)\n  select v.id, v.rank from (values " + rows + ") v(id, rank)\n"
               "  where exists (select 1 from public.spaces s where s.id = v.id)\n"
               "    and not exists (select 1 from public.space_features);")
dest = root / 'supabase/demo/demo-spaces-directory.sql'
dest.write_text('\n'.join(out) + '\n')
print(dest)
