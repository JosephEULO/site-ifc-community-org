-- Phase 2, milestone 1: starting reference data, generated from the app configuration by
-- scripts/gen-reference-data.ts. Edit the configuration and regenerate rather than editing by hand.
-- Undo: supabase/rollbacks/20261112100300_reference_data.down.sql

insert into public.role_categories (id, label, description, sort_order, active) values
  ('actor', 'Actor', 'Performers on screen, stage and mic.', 1, true),
  ('artist', 'Artist', 'Writers, composers, designers and visual artists.', 2, true),
  ('filmmaker', 'Filmmaker', 'Directors, producers and production crew.', 3, true);

insert into public.departments (id, label, sort_order) values
  ('directing', 'Directing', 1),
  ('producing', 'Producing', 2),
  ('writing', 'Writing', 3),
  ('camera', 'Camera', 4),
  ('lighting-grip', 'Lighting and grip', 5),
  ('sound', 'Sound', 6),
  ('post', 'Post', 7),
  ('art', 'Art, costume and makeup', 8);

insert into public.roles (id, label, category_id, department_id, aliases, display_labels, portfolio_sections, active) values
  ('actor', 'Actor', 'actor', null, array['performer', 'actress']::text[], array['Actor', 'Actress']::text[], array['headshots', 'acting-reel', 'acting-credits', 'special-skills']::text[], true),
  ('voice-actor', 'Voice Actor', 'actor', null, array['voiceover', 'vo']::text[], array[]::text[], array['audio-samples', 'acting-credits', 'special-skills']::text[], true),
  ('stunt-performer', 'Stunt Performer', 'actor', null, array['stunts']::text[], array[]::text[], array['headshots', 'acting-reel', 'special-skills']::text[], true),
  ('dancer', 'Dancer', 'actor', null, array['dance', 'choreography', 'dancer or movement artist']::text[], array[]::text[], array['headshots', 'acting-reel', 'special-skills']::text[], true),
  ('movement-artist', 'Movement Artist', 'actor', null, array['movement', 'physical theatre', 'creature performer', 'dancer or movement artist']::text[], array[]::text[], array['headshots', 'acting-reel', 'special-skills']::text[], true),
  ('host', 'Host or Presenter', 'actor', null, array['presenter', 'mc']::text[], array[]::text[], array['headshots', 'acting-reel']::text[], true),
  ('background', 'Background Performer', 'actor', null, array['extra']::text[], array[]::text[], array['headshots']::text[], true),
  ('screenwriter', 'Screenwriter', 'artist', 'writing', array['writer', 'scriptwriter']::text[], array[]::text[], array['writing-samples', 'filmography']::text[], true),
  ('writer', 'Writer', 'artist', 'writing', array['author', 'playwright']::text[], array[]::text[], array['writing-samples']::text[], true),
  ('composer', 'Composer', 'artist', 'sound', array['score', 'music']::text[], array[]::text[], array['audio-samples', 'production-credits']::text[], true),
  ('musician', 'Musician', 'artist', null, array['music']::text[], array[]::text[], array['audio-samples']::text[], true),
  ('photographer', 'Photographer', 'artist', null, array['stills', 'photography']::text[], array[]::text[], array['gallery', 'equipment']::text[], true),
  ('illustrator', 'Illustrator or Storyboard Artist', 'artist', null, array['storyboards']::text[], array[]::text[], array['gallery']::text[], true),
  ('animator', 'Animator', 'artist', null, array['animation']::text[], array[]::text[], array['demo-reel', 'gallery']::text[], true),
  ('production-designer', 'Production Designer', 'artist', 'art', array['set design']::text[], array[]::text[], array['gallery', 'production-credits']::text[], true),
  ('art-director', 'Art Director', 'artist', 'art', array['art department']::text[], array[]::text[], array['gallery', 'production-credits']::text[], true),
  ('set-decorator', 'Set Decorator', 'artist', 'art', array['set dresser', 'set dec']::text[], array[]::text[], array['gallery', 'production-credits']::text[], true),
  ('props', 'Props', 'artist', 'art', array['prop master', 'props master', 'props maker']::text[], array[]::text[], array['gallery', 'production-credits']::text[], true),
  ('costume-designer', 'Costume Designer', 'artist', 'art', array[]::text[], array[]::text[], array['gallery', 'production-credits']::text[], true),
  ('wardrobe', 'Wardrobe', 'artist', 'art', array['wardrobe supervisor', 'costumer', 'dresser']::text[], array[]::text[], array['gallery', 'production-credits']::text[], true),
  ('makeup-artist', 'Hair & Makeup', 'artist', 'art', array['hair and makeup', 'makeup artist', 'mua', 'hair stylist', 'hmu']::text[], array[]::text[], array['gallery', 'production-credits']::text[], true),
  ('sfx-makeup', 'SFX Makeup', 'artist', 'art', array['special effects makeup', 'prosthetics']::text[], array[]::text[], array['gallery', 'production-credits']::text[], true),
  ('director', 'Director', 'filmmaker', 'directing', array['filmmaker']::text[], array[]::text[], array['filmography', 'demo-reel']::text[], true),
  ('assistant-director', 'Assistant Director', 'filmmaker', 'directing', array['ad', '1st ad', '2nd ad']::text[], array[]::text[], array['production-credits']::text[], true),
  ('casting-director', 'Casting Director', 'filmmaker', 'directing', array['casting']::text[], array[]::text[], array['production-credits']::text[], true),
  ('script-supervisor', 'Script Supervisor', 'filmmaker', 'directing', array['scripty', 'continuity']::text[], array[]::text[], array['production-credits']::text[], true),
  ('producer', 'Producer', 'filmmaker', 'producing', array[]::text[], array[]::text[], array['filmography', 'production-credits']::text[], true),
  ('executive-producer', 'Executive Producer', 'filmmaker', 'producing', array['ep', 'exec producer']::text[], array[]::text[], array['filmography', 'production-credits']::text[], true),
  ('line-producer', 'Line Producer', 'filmmaker', 'producing', array[]::text[], array[]::text[], array['production-credits']::text[], true),
  ('location-manager', 'Location Manager', 'filmmaker', 'producing', array['locations', 'location scout']::text[], array[]::text[], array['production-credits', 'gallery']::text[], true),
  ('production-manager', 'Production Manager', 'filmmaker', 'producing', array['upm', 'pm']::text[], array[]::text[], array['production-credits']::text[], true),
  ('production-coordinator', 'Production Coordinator', 'filmmaker', 'producing', array['poc', 'coordinator']::text[], array[]::text[], array['production-credits']::text[], true),
  ('production-assistant', 'Production Assistant', 'filmmaker', 'producing', array['pa', 'set pa']::text[], array[]::text[], array['production-credits']::text[], true),
  ('story-editor', 'Story Editor', 'filmmaker', 'writing', array['script editor']::text[], array[]::text[], array['writing-samples', 'production-credits']::text[], true),
  ('cinematographer', 'Cinematographer / DP', 'filmmaker', 'camera', array['dp', 'dop', 'director of photography']::text[], array[]::text[], array['demo-reel', 'production-credits', 'equipment']::text[], true),
  ('camera-operator', 'Camera Operator', 'filmmaker', 'camera', array['camera op', 'camera']::text[], array[]::text[], array['demo-reel', 'production-credits', 'equipment']::text[], true),
  ('first-ac', '1st AC', 'filmmaker', 'camera', array['first ac', 'focus puller', '1st assistant camera']::text[], array[]::text[], array['production-credits', 'equipment']::text[], true),
  ('second-ac', '2nd AC', 'filmmaker', 'camera', array['second ac', 'clapper loader', '2nd assistant camera']::text[], array[]::text[], array['production-credits', 'equipment']::text[], true),
  ('dit', 'DIT', 'filmmaker', 'camera', array['digital imaging technician', 'data wrangler']::text[], array[]::text[], array['production-credits', 'equipment']::text[], true),
  ('drone-operator', 'Drone Operator', 'filmmaker', 'camera', array['drone', 'aerial', 'uav']::text[], array[]::text[], array['demo-reel', 'equipment']::text[], true),
  ('steadicam-operator', 'Steadicam Operator', 'filmmaker', 'camera', array['steadicam', 'gimbal']::text[], array[]::text[], array['demo-reel', 'production-credits', 'equipment']::text[], true),
  ('bts-photographer', 'BTS Photographer', 'filmmaker', 'camera', array['bts', 'set photographer', 'unit stills']::text[], array[]::text[], array['gallery', 'production-credits']::text[], true),
  ('gaffer', 'Gaffer', 'filmmaker', 'lighting-grip', array['lighting', 'chief lighting technician']::text[], array[]::text[], array['production-credits', 'equipment']::text[], true),
  ('best-boy', 'Best Boy', 'filmmaker', 'lighting-grip', array['best boy electric', 'best boy grip']::text[], array[]::text[], array['production-credits', 'equipment']::text[], true),
  ('key-grip', 'Key Grip', 'filmmaker', 'lighting-grip', array[]::text[], array[]::text[], array['production-credits', 'equipment']::text[], true),
  ('grip', 'Grip', 'filmmaker', 'lighting-grip', array['dolly grip']::text[], array[]::text[], array['production-credits', 'equipment']::text[], true),
  ('production-sound-mixer', 'Production Sound Mixer', 'filmmaker', 'sound', array['sound mixer', 'location sound', 'mixer']::text[], array[]::text[], array['production-credits', 'equipment', 'audio-samples']::text[], true),
  ('boom-operator', 'Boom Operator', 'filmmaker', 'sound', array['boom', 'boom op']::text[], array[]::text[], array['production-credits', 'equipment']::text[], true),
  ('sound', 'Sound Designer', 'filmmaker', 'sound', array['audio', 'sound design', 'foley']::text[], array[]::text[], array['audio-samples', 'production-credits', 'equipment']::text[], true),
  ('re-recording-mixer', 'Re-recording Mixer', 'filmmaker', 'sound', array['dubbing mixer', 'post mixer']::text[], array[]::text[], array['audio-samples', 'production-credits']::text[], true),
  ('editor', 'Editor', 'filmmaker', 'post', array['post', 'cutter']::text[], array[]::text[], array['demo-reel', 'production-credits']::text[], true),
  ('assistant-editor', 'Assistant Editor', 'filmmaker', 'post', array['ae']::text[], array[]::text[], array['production-credits']::text[], true),
  ('colorist', 'Colorist', 'filmmaker', 'post', array['color grade']::text[], array[]::text[], array['demo-reel', 'production-credits']::text[], true),
  ('vfx-artist', 'VFX Artist', 'filmmaker', 'post', array['visual effects', 'compositor']::text[], array[]::text[], array['demo-reel', 'production-credits']::text[], true),
  ('motion-graphics', 'Motion Graphics', 'filmmaker', 'post', array['motion designer', 'mograph']::text[], array[]::text[], array['demo-reel', 'gallery']::text[], true);

insert into public.community_modules (id, enabled) values
  ('lab_applications', true),
  ('members', true),
  ('events', true),
  ('projects', true),
  ('talent', true),
  ('messages', true);

-- Starting tier for each module, approved by Joey on 2026-11-12.
insert into public.module_access (module_id, rule) values
  ('members', '{"kind":"min","tier":"community","below":"locked"}'::jsonb),
  ('events', '{"kind":"min","tier":"community","below":"locked"}'::jsonb),
  ('projects', '{"kind":"min","tier":"storyteller","below":"view"}'::jsonb),
  ('talent', '{"kind":"min","tier":"talent","below":"view"}'::jsonb),
  ('messages', '{"kind":"min","tier":"community","below":"locked"}'::jsonb);

-- The two Spaces every install has. Everyone joins the Lounge; the Lab is application-only.
insert into public.spaces (slug, name, tagline, description, visibility, kind, accent) values
  ('lounge', 'Lounge', 'Everyone in the Collective, in one place.', 'The open room for every member: introductions, questions, wins and what you''re making next.', 'public', 'lounge', 'tungsten'),
  ('lab', 'Indie Film Lab', 'Shoot with what you got.', 'Workshops, monthly challenges and Rough Cuts screenings for approved members.', 'application', 'lab', 'projector');

insert into public.space_modules (space_id, module_id, enabled)
  select s.id, m.module_id, true from public.spaces s cross join (values ('activity'), ('events'), ('members_list')) as m (module_id);
