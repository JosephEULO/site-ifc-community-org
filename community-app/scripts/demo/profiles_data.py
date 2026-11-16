"""Full demo profiles (Joey, 2026-11-16: "We need to create full bios for each demo member"). Every title, credit and
collaborator here is made up; collaborators are other demo people. Bios stay under 400 characters (the profile limit)."""
C = lambda title, role, year, note='': {'title': title, 'role': role, 'year': str(year), 'note': note}
I = lambda *items: [{'item': x} for x in items]
S = lambda title, fmt, detail, meta: {'title': title, 'format': fmt, 'detail': detail, 'meta': meta}

PROFILES = {
 'elena-rivera': dict(
  bio="I direct and produce small, intimate dramas about family, memory and the places we leave behind. I came up through theater in Elizabeth and still rehearse every scene like a stage play.\n\nI love long takes, honest performances and crews that feel like family. Always happy to talk blocking, casting or how to stretch a micro budget.",
  skills=['Directing', 'Producing', 'Working with actors', 'Script breakdown', 'Rehearsal', 'Micro-budget planning'],
  portfolio={'filmography': [C('Porch Light', 'Director', 2025, 'Short drama'), C('What the River Kept', 'Director, Producer', 2023, 'Short, festival run'), C('Second Floor Walk-Up', 'Director', 2021, 'Short'), C('Night Shift Sundays', 'Producer', 2019, 'Web series, 6 episodes')],
             'production-credits': [C('Salt and Cedar', 'Producer', 2024, 'Feature in development'), C('The Quiet Block', 'Associate Producer', 2020, 'Directed by Mateo Alvarez')]}),
 'marcus-reed': dict(
  bio="Cinematographer based in New York. I shoot narrative shorts, music videos and the occasional indie feature, usually handheld and usually at night.\n\nI started as a camera operator on student films and worked my way up through the grip and electric department. I care about light that tells you how a character feels before they say a word.",
  skills=['Cinematography', 'Camera operating', 'Lighting design', 'Handheld', 'Night exteriors', 'Color pipeline'],
  portfolio={'production-credits': [C('Static Hours', 'Director of Photography', 2025, 'Feature, directed by Elena Rivera'), C('Glass Harbor', 'Director of Photography', 2024, 'Short'), C('Low Tide Blues', 'Director of Photography', 2023, 'Music video'), C('Paper Crowns', 'Camera Operator', 2021, 'Feature'), C('Brick and Mortar', 'Gaffer', 2019, 'Short')],
             'equipment': I('Cinema camera kit with prime set', 'Wireless follow focus', 'Easy rig', '4-light LED kit', 'Matte box and filters')}),
 'lena-cho': dict(
  bio="Editor and colorist working out of Jersey City. I cut narrative shorts, documentaries and branded pieces, and I finish most of them in my own grading suite.\n\nI believe the edit is the last rewrite. I like to be brought in early, talk through the story and find the rhythm of a film together with the director.",
  skills=['Editing', 'Color grading', 'DaVinci Resolve', 'Premiere Pro', 'Story structure', 'Conform and finishing'],
  portfolio={'production-credits': [C('Frame by Frame', 'Editor', 2025, 'Documentary feature'), C('Copper Line', 'Editor, Colorist', 2024, 'Short'), C('Over the Bridge', 'Colorist', 2023, 'Short, directed by Rosa Delgado'), C('Half Past Seven', 'Editor', 2021, 'Web series'), C('Kitchen Table', 'Assistant Editor', 2018, 'Documentary')]}),
 'darius-cole': dict(
  bio="Producer and development lead from Newark. I find stories worth telling, build the team around them and get them made without anyone burning out.\n\nMy slate runs from grounded dramas to genre shorts. I spend a lot of time on budgets, schedules and pitch decks, and even more time making sure first-time directors feel supported.",
  skills=['Producing', 'Development', 'Budgeting', 'Scheduling', 'Pitch decks', 'Crew building'],
  portfolio={'filmography': [C('Corner Store Saints', 'Producer', 2025, 'Short'), C('Running Late', 'Producer', 2023, 'Short comedy'), C('The Weight of Rain', 'Co-Producer', 2021, 'Feature')],
             'production-credits': [C('Static Hours', 'Producer', 2025, 'Feature'), C('Ironbound Nights', 'Development Producer', 2024, 'Series in development'), C('Market Street', 'Line Producer', 2020, 'Short')],
             'writing-samples': [S('Ironbound Nights', 'Pilot', 'A family-run bakery doubles as the neighborhood’s unofficial courthouse.', 'Series pitch, 14 pages')]}),
 'victor-diaz': dict(
  bio="Production sound mixer and re-recording mixer in Brooklyn. I record clean dialogue on location and mix it into something that feels like a real place.\n\nNoisy streets, tiny apartments, rooms full of fridges: I have mixed in all of them. I always ask for five minutes of room tone and I always bring snacks for the boom op.",
  skills=['Location sound', 'Dialogue editing', 'Re-recording mixing', 'Wireless lavs', 'Room tone', 'Pro Tools'],
  portfolio={'production-credits': [C('Static Hours', 'Production Sound Mixer', 2025, 'Feature'), C('Glass Harbor', 'Re-recording Mixer', 2024, 'Short'), C('Bodega Cats', 'Production Sound Mixer', 2023, 'Documentary'), C('Paper Crowns', 'Boom Operator', 2021, 'Feature')],
             'equipment': I('8-channel field recorder', 'Shotgun and interview mics', '4 wireless lav kits', 'Boom poles', 'Timecode boxes'),
             'audio-samples': [S('Rain on Fire Escape', 'Sound design', 'Ambience recorded on a rooftop in Bushwick.', '1:10'), S('Kitchen Scene Mix', 'Mix', 'Before and after of a noisy dialogue scene.', '2:05')]}),
 'jasmine-allen': dict(
  bio="Actor and voice actor in New York. Stage-trained, screen-hungry and happiest in roles with a little mystery to them.\n\nI have done everything from black-box theater to animated shorts and audiobooks. I like directors who give me room to play and scenes that are quieter than they look.",
  skills=['Screen acting', 'Voice acting', 'Improvisation', 'Stage combat', 'Audiobook narration'],
  portfolio={'acting-credits': [C('Static Hours', 'Nora', 2025, 'Feature, directed by Elena Rivera'), C('The Last Tenant', 'Lead', 2024, 'Short thriller'), C('Paper Crowns', 'Supporting', 2021, 'Feature'), C('Sunday Matinee', 'Ensemble', 2019, 'Stage play')],
             'special-skills': I('Stage combat', 'Southern and British accents', 'Conversational Spanish', 'Singing (alto)', 'Horseback riding'),
             'audio-samples': [S('Commercial Read', 'Voice sample', 'Warm, conversational spot read.', '0:30'), S('Character Demo', 'Voice sample', 'Three animated characters back to back.', '1:00')]}),
 'ethan-brooks': dict(
  bio="Screenwriter in Hoboken. I write grounded thrillers and the occasional dark comedy, usually about people who are one bad decision away from trouble.\n\nI started writing sketches with friends and never stopped. Now I am rewriting my second feature, running a weekly writers' group and always looking for a director who likes dialogue as much as I do.",
  skills=['Screenwriting', 'Story development', 'Rewrites', 'Dialogue', 'Script coverage', 'Writers’ rooms'],
  portfolio={'writing-samples': [S('Exit Ramp', 'Feature', 'A tollbooth worker discovers the same car passes through every night at 3:12 a.m.', '98 pages'), S('Sunday Best', 'Short', 'A church usher tries to return a wallet full of cash before the sermon ends.', '12 pages'), S('Unlisted', 'Pilot', 'A landlord inherits a building where nobody is on the lease.', '55 pages')],
             'filmography': [C('Sunday Best', 'Writer', 2024, 'Short'), C('Running Late', 'Writer', 2023, 'Short comedy, produced by Darius Cole')]}),
 'marisol-vega': dict(
  bio="Production designer and art director from Union, New Jersey. I build worlds on small budgets out of thrift stores, borrowed furniture and a lot of paint.\n\nI read every script for the details that tell you who lives in a room. Color palettes, set dressing and hand-made props are where I am happiest.",
  skills=['Production design', 'Art direction', 'Set dressing', 'Prop making', 'Color palettes', 'Location scouting'],
  portfolio={'production-credits': [C('Static Hours', 'Production Designer', 2025, 'Feature'), C('Porch Light', 'Production Designer', 2025, 'Short, directed by Elena Rivera'), C('The Last Tenant', 'Art Director', 2024, 'Short'), C('Paper Crowns', 'Set Dresser', 2021, 'Feature')]}),
 'priya-raman': dict(
  bio="Producer and line producer in Edison. I turn ambitious ideas into schedules, budgets and call sheets that actually work.\n\nI have produced shorts, branded content and two micro-budget features. My favorite day on set is the one where nothing surprises anyone, because we planned for it.",
  skills=['Line producing', 'Budgeting', 'Scheduling', 'Call sheets', 'Permits', 'Vendor relations'],
  portfolio={'filmography': [C('Brick and Mortar', 'Producer', 2019, 'Short'), C('Quiet Hours', 'Producer', 2022, 'Micro-budget feature')],
             'production-credits': [C('Static Hours', 'Line Producer', 2025, 'Feature'), C('Glass Harbor', 'Line Producer', 2024, 'Short'), C('Commuter', 'Production Manager', 2020, 'Short')]}),
 'frank-dellaro': dict(
  bio="Gaffer and best boy from Bayonne with more than fifteen years on sets. I have lit everything from car commercials to backyard indie shorts.\n\nI teach young crew how to wrap cable properly and why safety comes first. Give me a good DP and a reasonable call time and I will make your night exterior look like a feature.",
  skills=['Gaffing', 'Lighting', 'Power distribution', 'Set safety', 'Rigging'],
  portfolio={'production-credits': [C('Static Hours', 'Gaffer', 2025, 'Feature, shot by Marcus Reed'), C('Glass Harbor', 'Gaffer', 2024, 'Short'), C('Paper Crowns', 'Best Boy Electric', 2021, 'Feature'), C('Harbor Lights', 'Gaffer', 2017, 'Short')],
             'equipment': I('Lighting truck package', 'HMI and LED fixtures', 'Distro and cable', 'Grip stands and flags', 'Generator access')}),
 'nia-thompson': dict(
  bio="Screenwriter and story editor in Montclair. I write family dramas with a sense of humor and help other writers find the heart of their scripts.\n\nBefore film, I worked in local radio, which taught me to hear dialogue before I write it. I love notes sessions, index cards and the moment a story finally clicks.",
  skills=['Screenwriting', 'Story editing', 'Script notes', 'Outlining', 'Dialogue'],
  portfolio={'writing-samples': [S('The Good China', 'Feature', 'Three sisters argue over who inherits their late aunt’s dishes, and everything else.', '102 pages'), S('Static', 'Short', 'A late-night DJ realizes one caller is calling from the future.', '10 pages')],
             'production-credits': [C('Porch Light', 'Story Editor', 2025, 'Short'), C('Half Past Seven', 'Story Editor', 2021, 'Web series')]}),
 'mateo-alvarez': dict(
  bio="Director and first assistant director in Union City. I run tight sets as an AD and direct genre-leaning shorts in between.\n\nMy own films mix magical realism with neighborhood stories. As an AD, I believe in clear schedules, calm voices and lunch on time.",
  skills=['Directing', 'Assistant directing', 'Scheduling', 'Shot lists', 'Set management'],
  portfolio={'filmography': [C('The Quiet Block', 'Director', 2020, 'Short'), C('Lucky Numbers', 'Director', 2023, 'Short, magical realism')],
             'production-credits': [C('Static Hours', '1st AD', 2025, 'Feature'), C('Porch Light', '1st AD', 2025, 'Short'), C('Paper Crowns', '2nd AD', 2021, 'Feature')]}),
 'kenji-watanabe': dict(
  bio="Colorist and VFX artist in Queens. I grade narrative and commercial work and handle clean-up, compositing and the small invisible effects nobody notices.\n\nI love giving a film its look and fixing the shot everyone thought was lost. I am always up for talking color science or a stubborn tracking problem.",
  skills=['Color grading', 'Compositing', 'Clean-up', 'DaVinci Resolve', 'Nuke', 'Look development'],
  portfolio={'production-credits': [C('Static Hours', 'Colorist', 2025, 'Feature'), C('Glass Harbor', 'VFX Artist', 2024, 'Short'), C('Low Tide Blues', 'Colorist', 2023, 'Music video'), C('Signal Lost', 'VFX Supervisor', 2022, 'Short sci-fi')]}),
 'siobhan-kelly': dict(
  bio="Actor from Staten Island. I grew up doing community theater and found my way to screen through student films and indie shorts.\n\nI am drawn to strong, complicated characters and comedies with a little heartbreak in them. I take direction well and I always learn my lines early.",
  skills=['Screen acting', 'Comedy', 'Stage acting', 'Improvisation'],
  portfolio={'acting-credits': [C('Lucky Numbers', 'Rosie', 2023, 'Short, directed by Mateo Alvarez'), C('The Last Tenant', 'Supporting', 2024, 'Short'), C('Half Past Seven', 'Recurring', 2021, 'Web series'), C('Ferry Tales', 'Lead', 2019, 'Community theater')],
             'special-skills': I('New York and Southern accents', 'Tap dance', 'Basic guitar', 'Swimming')}),
 'omar-haddad': dict(
  bio="Production sound mixer and boom operator from Paterson. I make sure the dialogue you hear on set is the dialogue you hear in the edit.\n\nI started as a boom op on music videos and now mix shorts, documentaries and branded work. Quiet, prepared and always watching for the boom in frame.",
  skills=['Boom operating', 'Location sound', 'Wireless mics', 'Timecode sync'],
  portfolio={'production-credits': [C('Bodega Cats', 'Boom Operator', 2023, 'Documentary, mixed by Victor Diaz'), C('Copper Line', 'Production Sound Mixer', 2024, 'Short'), C('Running Late', 'Production Sound Mixer', 2023, 'Short')],
             'equipment': I('6-channel recorder', 'Shotgun mic', 'Wireless lav kits', 'Carbon boom pole'),
             'audio-samples': [S('Street Interview', 'Mix', 'Clean dialogue on a busy corner.', '1:20')]}),
 'gordon-hayes': dict(
  bio="Executive producer in Harlem. I have spent two decades helping independent films find financing, partners and audiences.\n\nThese days I mentor emerging producers and back a few projects a year that I believe in. Ask me about packaging, investor decks or how to keep a film alive through a long festival run.",
  skills=['Executive producing', 'Financing', 'Packaging', 'Mentoring', 'Distribution strategy'],
  portfolio={'filmography': [C('The Weight of Rain', 'Executive Producer', 2021, 'Feature'), C('Quiet Hours', 'Executive Producer', 2022, 'Feature'), C('Brownstone Summers', 'Producer', 2014, 'Feature')],
             'production-credits': [C('Static Hours', 'Executive Producer', 2025, 'Feature'), C('Ironbound Nights', 'Executive Producer', 2024, 'Series in development')]}),
 'maricel-santos': dict(
  bio="Hair, makeup and special effects makeup artist in Bergenfield. I do beauty, period looks and the occasional very convincing wound.\n\nI love horror shoots, tight close-ups and keeping actors comfortable through long days. Continuity photos are my love language.",
  skills=['Makeup', 'Hair styling', 'SFX makeup', 'Prosthetics', 'Continuity'],
  portfolio={'production-credits': [C('The Last Tenant', 'Key Makeup Artist', 2024, 'Short'), C('Signal Lost', 'SFX Makeup', 2022, 'Short sci-fi'), C('Static Hours', 'Makeup Artist', 2025, 'Feature'), C('Low Tide Blues', 'Hair and Makeup', 2023, 'Music video')]}),
 'tyler-brennan': dict(
  bio="First AC and licensed drone operator in Asbury Park. I pull focus for narrative and commercial shoots and fly aerials along the shore.\n\nI am obsessed with lens charts, clean slates and safe flights. Happy to talk focus techniques or help plan a drone shot that actually fits the story.",
  skills=['Focus pulling', 'Camera assisting', 'Drone operating', 'Lens prep', 'Aerial planning'],
  portfolio={'production-credits': [C('Static Hours', '1st AC', 2025, 'Feature, shot by Marcus Reed'), C('Glass Harbor', '1st AC', 2024, 'Short'), C('Boardwalk Diaries', 'Drone Operator', 2023, 'Documentary')],
             'equipment': I('Licensed drone with spare batteries', 'Wireless follow focus', 'Monitor and cage', 'AC kit')}),
 'lucia-moreno': dict(
  bio="Casting director in the Bronx. I find actors for shorts, features and web series, with a soft spot for discovering first-timers.\n\nI run open calls in all five boroughs and believe the best casting starts with a clear breakdown and a kind room. Actors: I read every self-tape, I promise.",
  skills=['Casting', 'Breakdowns', 'Self-tape reviews', 'Chemistry reads', 'Talent scouting'],
  portfolio={'production-credits': [C('Static Hours', 'Casting Director', 2025, 'Feature'), C('Lucky Numbers', 'Casting Director', 2023, 'Short'), C('Half Past Seven', 'Casting Director', 2021, 'Web series'), C('The Last Tenant', 'Casting Associate', 2024, 'Short')]}),
 'jordan-kim': dict(
  bio="Editor and assistant editor in Fort Lee. I organize projects so the cut can move fast, and I edit shorts and documentaries of my own.\n\nI am the person who labels every bin and backs up twice. I love the puzzle of finding a story in a pile of footage.",
  skills=['Editing', 'Assistant editing', 'Media management', 'Avid', 'Premiere Pro'],
  portfolio={'production-credits': [C('Frame by Frame', 'Assistant Editor', 2025, 'Documentary, edited by Lena Cho'), C('Corner Store Saints', 'Editor', 2025, 'Short'), C('Boardwalk Diaries', 'Editor', 2023, 'Documentary')]}),
 'maya-okafor': dict(
  bio="Cinematographer and photographer in Newark, chasing available light. Right now I am shooting a short about night-shift nurses.\n\nI work handheld whenever I can and light with whatever the location gives me. I came to film through street photography, and I still carry a stills camera everywhere.",
  skills=['Cinematography', 'Handheld', 'Low-budget lighting', 'Photography', 'Color grading'],
  portfolio={'production-credits': [C('Graveyard Hours', 'Director of Photography', 2026, 'Short in production'), C('Corner Store Saints', 'Director of Photography', 2025, 'Short'), C('Running Late', 'Camera Operator', 2023, 'Short comedy')],
             'equipment': I('Mirrorless cinema camera', 'Vintage prime lenses', 'Gimbal', 'Bi-color LED panels')}),
 'sam-whitlock': dict(
  bio="Producer and production manager in Jersey City. Ask me about budgets, permits and coffee.\n\nI have managed shoots in parking garages, diners and one very patient laundromat. I like solving problems before anyone notices them and making sure the crew goes home on time.",
  skills=['Producing', 'Production management', 'Permits', 'Budgets', 'Locations'],
  portfolio={'filmography': [C('Commuter', 'Producer', 2020, 'Short'), C('Shoreline Stories', 'Producer', 2025, 'Anthology in pre-production')],
             'production-credits': [C('Static Hours', 'Production Manager', 2025, 'Feature'), C('Copper Line', 'Production Manager', 2024, 'Short')]}),
 'rosa-delgado': dict(
  bio="Editor and colorist in Queens. I believe every cut is a decision about memory.\n\nI edit narrative shorts and documentaries and recently directed my first short. I love quiet films, long silences and finding the moment a scene really begins.",
  skills=['Editing', 'Color grading', 'DaVinci Resolve', 'Premiere Pro', 'Directing'],
  portfolio={'filmography': [C('Over the Bridge', 'Director', 2023, 'Short')],
             'production-credits': [C('Glass Harbor', 'Editor', 2024, 'Short'), C('Bodega Cats', 'Editor, Colorist', 2023, 'Documentary'), C('Half Past Seven', 'Editor', 2021, 'Web series')]}),
 'amara-lin': dict(
  bio="Screenwriter of quiet, strange family dramas in Brooklyn. I have two features in development and a drawer full of shorts.\n\nI write about the things families never quite say out loud. I love table reads, long walks to untangle a plot and working with directors who care about subtext.",
  skills=['Screenwriting', 'Story development', 'Rewrites', 'Table reads'],
  portfolio={'writing-samples': [S('The Answering Machine', 'Feature', 'A grief drama told through a mother’s saved voicemails.', '96 pages'), S('Lantern Season', 'Feature', 'A family reunites to sell their late grandfather’s fireworks shop.', '104 pages'), S('Chopsticks', 'Short', 'Two cousins relearn a piano duet before a wedding.', '9 pages')],
             'filmography': [C('Chopsticks', 'Writer', 2022, 'Short')]}),
 'dev-patel-rios': dict(
  bio="Composer for picture in Hoboken. Strings, synths and the occasional kitchen pot.\n\nI score shorts, documentaries and podcasts, and I love finding the one sound that belongs to a film. I like to start early, write to rough cuts and talk about what the music should do, not just how it should sound.",
  skills=['Film scoring', 'Orchestration', 'Synth programming', 'Sound design', 'Music editing'],
  portfolio={'audio-samples': [S('Night Ferry Theme', 'Score', 'Strings and piano for a quiet drama.', '2:10'), S('Glitch Garden', 'Sound design', 'Textures for a sci-fi short.', '1:30'), S('Kitchen Percussion', 'Score', 'A playful cue made from pots and pans.', '0:50')],
             'production-credits': [C('Signal Lost', 'Composer', 2022, 'Short sci-fi'), C('Frame by Frame', 'Composer', 2025, 'Documentary'), C('Running Late', 'Composer', 2023, 'Short comedy')]}),
 'june-park': dict(
  bio="Voice actor and host in Manhattan. Audiobooks by day, horror podcasts by night.\n\nI record from my home studio and love building characters out of breath, pace and a single word. I also host panels and live events and can make a nervous room laugh.",
  skills=['Voice acting', 'Hosting', 'Audiobook narration', 'Character voices', 'Home studio recording'],
  portfolio={'audio-samples': [S('Narration Demo', 'Voice sample', 'Literary fiction, calm and close.', '1:00'), S('Horror Podcast Cold Open', 'Voice sample', 'Whispered and unsettling.', '0:45')],
             'acting-credits': [C('The Hollow Line', 'Host and narrator', 2024, 'Audio drama podcast'), C('Signal Lost', 'Voice of the ship', 2022, 'Short sci-fi')],
             'special-skills': I('Fast cold reads', 'Live event hosting', 'Fast turnaround', 'ADR')}),
 'luis-ferreira': dict(
  bio="Gaffer and DP in Elizabeth. If it can be lit with a china ball, I have done it.\n\nI move between gaffing on bigger shoots and shooting my own small projects. I love practical lighting, smart rigs and showing new crew that great light does not need a huge truck.",
  skills=['Gaffing', 'Lighting', 'Cinematography', 'Practical lighting', 'Rigging'],
  portfolio={'production-credits': [C('Porch Light', 'Gaffer', 2025, 'Short, directed by Elena Rivera'), C('Copper Line', 'Director of Photography', 2024, 'Short'), C('The Quiet Block', 'Gaffer', 2020, 'Short')],
             'equipment': I('China balls and paper lanterns', 'LED tube lights', 'Small grip kit', 'Battery power station')}),
 'nia-brooks': dict(
  bio="Costume designer and makeup artist in Philadelphia, mostly for period shorts and music videos.\n\nI dig through thrift stores and fabric markets to find pieces with history. I love building a character from the shoes up and keeping every look camera-ready from first shot to wrap.",
  skills=['Costume design', 'Makeup', 'Wardrobe styling', 'Period research', 'Sewing'],
  portfolio={'production-credits': [C('Low Tide Blues', 'Costume Designer', 2023, 'Music video'), C('Brownstone Summers', 'Wardrobe Assistant', 2014, 'Feature'), C('Sunday Matinee', 'Costume Designer', 2019, 'Stage play'), C('The Last Tenant', 'Costume Designer', 2024, 'Short')]}),
 'theo-marsh': dict(
  bio="Actor and first-time director in Philadelphia. Stage roots, screen ambitions.\n\nI spent years in regional theater before moving into film, and I am now directing my first short. I love rehearsal, honest scene partners and stories about people trying to start over.",
  skills=['Screen acting', 'Stage acting', 'Directing', 'Script analysis'],
  portfolio={'acting-credits': [C('Paper Crowns', 'Supporting', 2021, 'Feature'), C('Sunday Matinee', 'Lead', 2019, 'Stage play'), C('Lucky Numbers', 'Featured', 2023, 'Short')],
             'special-skills': I('Stage combat', 'Piano', 'Running', 'Philadelphia accent'),
             'filmography': [C('Fresh Start', 'Director', 2026, 'Short in development')]}),
}
