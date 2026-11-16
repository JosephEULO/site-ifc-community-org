#!/usr/bin/env python3
"""Stage, genre, format, place and needs for the demo projects, and Featured picks (file 16, Projects page). Writes
supabase/demo/demo-projects-directory.sql. Runs after file 12, so the demo projects already exist. Features the demo
projects only while nothing is featured yet. Removing demo content deletes them, and their Featured rows with them."""
import json, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from build_seed_sql import uid, q, arr

STAGE = {'development': 'In Development', 'pre_production': 'Pre-Production', 'production': 'In Production',
         'post_production': 'Post-Production', 'completed': 'Completed'}
root = pathlib.Path(__file__).resolve().parents[2]
seed = json.loads((root / 'src/core/demo/seed.json').read_text())
out = ['-- Demo projects: Projects page details and Featured picks (built by scripts/demo/build_projects_dir_sql.py from seed.json).']
for p in seed['projects']:
    out.append(f"update public.projects set stage_key = {q(p['stageKey'])}, stage = {q(STAGE[p['stageKey']])}, summary = {q(p['summary'])}, "
               f"genre = {q(p['genre'])}, format = {q(p['format'])}, location = {q(p['location'])}, needs = {arr(p['needs'])} "
               f"where id = {q(uid('project', p['slug']))} and is_demo;")
    out.append(f"insert into public.project_members (project_id, profile_id, role) select {q(uid('project', p['slug']))}, {q(uid('person', p['owner']))}, 'Creator' "
               f"where exists (select 1 from public.projects x where x.id = {q(uid('project', p['slug']))}) "
               f"and exists (select 1 from public.profiles x where x.id = {q(uid('person', p['owner']))}) on conflict do nothing;")
picks = [uid('project', slug) for slug in seed.get('featuredProjects', [])]
rows = ', '.join(f"({q(i)}::uuid, {n})" for n, i in enumerate(picks, 1))
out.append("insert into public.project_features (project_id, rank)\n  select v.id, v.rank from (values " + rows + ") v(id, rank)\n"
           "  where exists (select 1 from public.projects p where p.id = v.id)\n    and not exists (select 1 from public.project_features);")
dest = root / 'supabase/demo/demo-projects-directory.sql'
dest.write_text('\n'.join(out) + '\n')
print(dest)
