// Made by scripts/sync-from-community.mjs from the website's made-up demo members. Don't edit by hand: run `npm run sync`.
import mayaOkafor from '@/assets/sample/maya-okafor.webp';
import elenaRivera from '@/assets/sample/elena-rivera.webp';
import marcusReed from '@/assets/sample/marcus-reed.webp';
import lenaCho from '@/assets/sample/lena-cho.webp';
import dariusCole from '@/assets/sample/darius-cole.webp';
import jasmineAllen from '@/assets/sample/jasmine-allen.webp';
import ethanBrooks from '@/assets/sample/ethan-brooks.webp';
import marisolVega from '@/assets/sample/marisol-vega.webp';
import victorDiaz from '@/assets/sample/victor-diaz.webp';
import priyaRaman from '@/assets/sample/priya-raman.webp';
import samWhitlock from '@/assets/sample/sam-whitlock.webp';
import rosaDelgado from '@/assets/sample/rosa-delgado.webp';
import amaraLin from '@/assets/sample/amara-lin.webp';
import devPatelRios from '@/assets/sample/dev-patel-rios.webp';
import junePark from '@/assets/sample/june-park.webp';
import niaBrooks from '@/assets/sample/nia-brooks.webp';
import theoMarsh from '@/assets/sample/theo-marsh.webp';
import kenjiWatanabe from '@/assets/sample/kenji-watanabe.webp';
import roomIndieFilmmakers from '@/assets/sample/room-indie-filmmakers.webp';
import roomActorsNetwork from '@/assets/sample/room-actors-network.webp';
import roomWritersRoom from '@/assets/sample/room-writers-room.webp';
import roomPostProduction from '@/assets/sample/room-post-production.webp';
import roomDirectorsCircle from '@/assets/sample/room-directors-circle.webp';
import roomCinematography from '@/assets/sample/room-cinematography.webp';
import roomProducersExchange from '@/assets/sample/room-producers-exchange.webp';
import roomSoundMusic from '@/assets/sample/room-sound-music.webp';
import roomFilmEditing from '@/assets/sample/room-film-editing.webp';
import roomVfxMotion from '@/assets/sample/room-vfx-motion.webp';
import roomProductionDesign from '@/assets/sample/room-production-design.webp';
import roomFilmChallenges from '@/assets/sample/room-film-challenges.webp';
import stillCity from '@/assets/sample/still-city.webp';
import stillScreening from '@/assets/sample/still-screening.webp';
import stillLens from '@/assets/sample/still-lens.webp';
import stillCrew from '@/assets/sample/still-crew.webp';

export const SAMPLE_PICTURES = {
  'maya-okafor': mayaOkafor,
  'elena-rivera': elenaRivera,
  'marcus-reed': marcusReed,
  'lena-cho': lenaCho,
  'darius-cole': dariusCole,
  'jasmine-allen': jasmineAllen,
  'ethan-brooks': ethanBrooks,
  'marisol-vega': marisolVega,
  'victor-diaz': victorDiaz,
  'priya-raman': priyaRaman,
  'sam-whitlock': samWhitlock,
  'rosa-delgado': rosaDelgado,
  'amara-lin': amaraLin,
  'dev-patel-rios': devPatelRios,
  'june-park': junePark,
  'nia-brooks': niaBrooks,
  'theo-marsh': theoMarsh,
  'kenji-watanabe': kenjiWatanabe,
  'room-indie-filmmakers': roomIndieFilmmakers,
  'room-actors-network': roomActorsNetwork,
  'room-writers-room': roomWritersRoom,
  'room-post-production': roomPostProduction,
  'room-directors-circle': roomDirectorsCircle,
  'room-cinematography': roomCinematography,
  'room-producers-exchange': roomProducersExchange,
  'room-sound-music': roomSoundMusic,
  'room-film-editing': roomFilmEditing,
  'room-vfx-motion': roomVfxMotion,
  'room-production-design': roomProductionDesign,
  'room-film-challenges': roomFilmChallenges,
  'still-city': stillCity,
  'still-screening': stillScreening,
  'still-lens': stillLens,
  'still-crew': stillCrew,
};
export type SamplePicture = keyof typeof SAMPLE_PICTURES;
export const SAMPLE_PEOPLE: { slug: string; name: string; role: string; city: string; bio: string; skills: string[]; verified: boolean }[] = [
  {
    "slug": "maya-okafor",
    "name": "Maya Okafor",
    "role": "cinematographer",
    "city": "Newark, NJ",
    "bio": "Cinematographer and photographer in Newark, chasing available light. Right now I'm shooting Graveyard Hours, a short about night-shift nurses, mostly between midnight and dawn.\n\nI came to film through street photography, and I still carry a stills camera everywhere. That habit taught me to see light before I touch it: a window, a streetlight, the glow from a vending machine. I work handheld whenever I can and light with whatever the location gives me, adding only what the story needs.\n\nCorner Store Saints and Running Late were both shot fast with tiny crews, and those are the sets I love most, where everybody carries something and everybody has a say.\n\nTell me what look you're going for and I'll tell you how I'd get it on a small budget.",
    "skills": [
      "Cinematography",
      "Handheld",
      "Low-budget lighting",
      "Photography",
      "Color grading"
    ],
    "verified": false
  },
  {
    "slug": "elena-rivera",
    "name": "Elena Rivera",
    "role": "director",
    "city": "Elizabeth, NJ",
    "bio": "I direct and produce small, intimate dramas about family, memory and the places we leave behind. I came up through community theater in Elizabeth, and I still rehearse every scene like a stage play before a camera ever rolls.\n\nMy shorts Porch Light and What the River Kept were both shot in under a week with crews I would trust with anything. I love long takes, honest performances and the quiet moment right after a line lands. Right now I'm developing Eternal, a psychological thriller series about memory and identity, and prepping Uninvited, a dinner party that goes very wrong.\n\nOn set I protect rehearsal time, feed people well and keep the monitor crowd small so actors can breathe. I'm always happy to talk blocking, casting, or how to stretch a micro budget without stretching the crew.",
    "skills": [
      "Directing",
      "Producing",
      "Working with actors",
      "Script breakdown",
      "Rehearsal",
      "Micro-budget planning"
    ],
    "verified": true
  },
  {
    "slug": "marcus-reed",
    "name": "Marcus Reed",
    "role": "cinematographer",
    "city": "New York, NY",
    "bio": "Cinematographer based in New York. I shoot narrative shorts, music videos and the occasional indie feature, usually handheld and usually at night.\n\nI started as a camera operator on student films and worked my way up through the grip and electric department, so I know what every light costs in time and sweat. That shapes how I plan: fewer setups, stronger choices. Static Hours, the feature I shot with Elena Rivera, was almost all night exteriors lit with practicals and one big bounce.\n\nI care about light that tells you how a character feels before they say a word. These days I'm also producing The Help Next Door, a community short about second chances, which has taught me a lot about the other side of the call sheet.\n\nHappy to talk lenses, night work or how to light a tiny apartment so it doesn't look tiny.",
    "skills": [
      "Cinematography",
      "Camera operating",
      "Lighting design",
      "Handheld",
      "Night exteriors",
      "Color pipeline"
    ],
    "verified": true
  },
  {
    "slug": "lena-cho",
    "name": "Lena Cho",
    "role": "editor",
    "city": "Jersey City, NJ",
    "bio": "Editor and colorist working out of Jersey City. I cut narrative shorts, documentaries and branded pieces, and I finish most of them in my own grading suite.\n\nI believe the edit is the last rewrite. I like to be brought in early, read the script before the shoot and talk through the story with the director, so the footage arrives with a plan behind it. Frame by Frame, a documentary feature, took eight months in the room and taught me patience with a capital P.\n\nI'm developing two projects of my own: BLINK, a series about an editor whose cuts start changing reality, and In the Loop, about a sound editor who hears tomorrow in her headphones. Both are love letters to post-production.\n\nAsk me about assemblies versus fine cuts, grading for mood, or how to let go of the scene you love most.",
    "skills": [
      "Editing",
      "Color grading",
      "DaVinci Resolve",
      "Premiere Pro",
      "Story structure",
      "Conform and finishing"
    ],
    "verified": false
  },
  {
    "slug": "darius-cole",
    "name": "Darius Cole",
    "role": "producer",
    "city": "Newark, NJ",
    "bio": "Producer and development lead from Newark. I find stories worth telling, build the team around them and get them made without anyone burning out.\n\nMy slate runs from grounded dramas to genre shorts. I spend a lot of time on budgets, schedules and pitch decks, and even more time making sure first-time directors feel supported. Corner Store Saints and Running Late both started as one-page pitches over coffee and ended up as finished films with crews who still talk to each other.\n\nRight now I have two shorts in production. It's Okay is a quiet film about healing and moving forward, and Baggage follows two sisters sharing one suitcase over a long weekend. Both are shooting in and around the Ironbound.\n\nIf you have an idea and no idea where to start, I'm the person to talk to. I'll help you break it into next steps.",
    "skills": [
      "Producing",
      "Development",
      "Budgeting",
      "Scheduling",
      "Pitch decks",
      "Crew building"
    ],
    "verified": false
  },
  {
    "slug": "jasmine-allen",
    "name": "Jasmine Allen",
    "role": "actor",
    "city": "New York, NY",
    "bio": "Actor and voice actor in New York. Stage-trained, screen-hungry and happiest in roles with a little mystery to them.\n\nI have done everything from black-box theater to animated shorts and audiobooks. On stage I learned to hold a room; on screen I'm learning to hold a close-up, which is a completely different muscle. My role in Static Hours was almost entirely silent, and it's still the work I'm proudest of.\n\nI like directors who give me room to play and scenes that are quieter than they look. I come to set with my lines learned, a few choices ready and an open mind about all of them. In the booth I love building a character out of one strange vocal habit.\n\nAlways happy to swap self-tape tips or talk about what actors need from a director on the day.",
    "skills": [
      "Screen acting",
      "Voice acting",
      "Improvisation",
      "Stage combat",
      "Audiobook narration"
    ],
    "verified": false
  },
  {
    "slug": "ethan-brooks",
    "name": "Ethan Brooks",
    "role": "screenwriter",
    "city": "Hoboken, NJ",
    "bio": "Screenwriter in Hoboken. I write grounded thrillers and the occasional dark comedy, usually about people who are one bad decision away from trouble.\n\nI started writing sketches with friends and never stopped. My first spec script, Exit Ramp, got me my first real notes meeting, and I've been chasing that feeling of a script finally clicking ever since. Now I'm rewriting my second feature and running a weekly writers' group where the only rule is that everybody brings pages.\n\nOn the site I'm developing Daemons, an anthology of stories about the unseen and the unresolved, and Persona, about an actor who loses track of where her character ends and she begins.\n\nI'm always looking for a director who likes dialogue as much as I do. And if you want to talk loglines, I'll ask you the only question that matters: what does your character want?",
    "skills": [
      "Screenwriting",
      "Story development",
      "Rewrites",
      "Dialogue",
      "Script coverage",
      "Writers’ rooms"
    ],
    "verified": false
  },
  {
    "slug": "marisol-vega",
    "name": "Marisol Vega",
    "role": "production-designer",
    "city": "Union, NJ",
    "bio": "Production designer and art director from Union, New Jersey. I build worlds on small budgets out of thrift stores, borrowed furniture and a lot of paint.\n\nI read every script for the details that tell you who lives in a room: the mug nobody washes, the calendar stuck on the wrong month. Color palettes, set dressing and hand-made props are where I'm happiest. For Static Hours we turned an empty storefront into three different apartments in one weekend.\n\nI work closely with the DP from the start, because a wall color is a lighting decision too. I keep a storage unit of props, fabric and frames that has saved more than one shoot at the last minute.\n\nAsk me how to make a cheap location feel like a world, or how far a gallon of paint can really go.",
    "skills": [
      "Production design",
      "Art direction",
      "Set dressing",
      "Prop making",
      "Color palettes",
      "Location scouting"
    ],
    "verified": false
  },
  {
    "slug": "victor-diaz",
    "name": "Victor Diaz",
    "role": "production-sound-mixer",
    "city": "Brooklyn, NY",
    "bio": "Production sound mixer and re-recording mixer in Brooklyn. I record clean dialogue on location and then mix it into something that feels like a real place.\n\nNoisy streets, tiny apartments, rooms full of fridges: I have mixed in all of them. On set I'm the person asking for five minutes of room tone and politely turning off the air conditioner. I always bring snacks for the boom op, because a happy boom op is a quiet boom op.\n\nIn post I love building a world out of small sounds, like the hum of a bodega cooler or rain on a fire escape. Static Hours and Glass Harbor both came to me as production mixes and left as full mixes, which is my favorite way to work.\n\nAsk me about mic placement, wild lines, or why sound is half the picture.",
    "skills": [
      "Location sound",
      "Dialogue editing",
      "Re-recording mixing",
      "Wireless lavs",
      "Room tone",
      "Pro Tools"
    ],
    "verified": false
  },
  {
    "slug": "priya-raman",
    "name": "Priya Raman",
    "role": "producer",
    "city": "Edison, NJ",
    "bio": "Producer and line producer in Edison. I turn ambitious ideas into schedules, budgets and call sheets that actually work.\n\nI have produced shorts, branded content and the micro-budget feature Quiet Hours. It came in on schedule, and so did the short Brick and Mortar, and I'm still a little smug about it. My favorite day on set is the one where nothing surprises anyone, because we planned for it.\n\nI believe a good budget is a creative document. It shows what the film cares about. I spend real time with directors early on, working out where the money should go so the things that matter on screen get protected.\n\nAsk me about permits, call sheets, scheduling around child actors, or how to keep a crew happy on a long week. I love a good spreadsheet and I'm not ashamed of it.",
    "skills": [
      "Line producing",
      "Budgeting",
      "Scheduling",
      "Call sheets",
      "Permits",
      "Vendor relations"
    ],
    "verified": false
  },
  {
    "slug": "sam-whitlock",
    "name": "Sam Whitlock",
    "role": "producer",
    "city": "Jersey City, NJ",
    "bio": "Producer and production manager in Jersey City. Ask me about budgets, permits and coffee.\n\nI have managed shoots in parking garages, diners and one very patient laundromat. Commuter was shot on a moving train over three weekends, and it's still the most complicated schedule I've ever built. I like solving problems before anyone notices them and making sure the crew goes home on time.\n\nMy approach is simple: know what the shoot actually needs, say no early to what it doesn't, and keep everyone informed. A crew that knows the plan works faster and complains less.\n\nAsk me about schedules, location permits, insurance basics or how to feed twenty people on a short-film budget.",
    "skills": [
      "Producing",
      "Production management",
      "Permits",
      "Budgets",
      "Locations"
    ],
    "verified": false
  },
  {
    "slug": "rosa-delgado",
    "name": "Rosa Delgado",
    "role": "editor",
    "city": "Queens, NY",
    "bio": "Editor and colorist in Queens. I believe every cut is a decision about memory.\n\nI edit narrative shorts and documentaries, and I recently directed my first short, Over the Bridge, about two neighbors who only talk on the train home. Directing made me a better editor; I finally understand what it costs to get every shot I've ever trimmed.\n\nI love quiet films, long silences and finding the moment a scene really begins, which is usually a few seconds later than everyone thinks. When I grade, I treat color as emotion: warmth for what a character remembers, cooler tones for what they're avoiding.\n\nAsk me about pacing, finding the story in the edit, or what feeling a scene should leave behind.",
    "skills": [
      "Editing",
      "Color grading",
      "DaVinci Resolve",
      "Premiere Pro",
      "Directing"
    ],
    "verified": false
  },
  {
    "slug": "amara-lin",
    "name": "Amara Lin",
    "role": "screenwriter",
    "city": "Brooklyn, NY",
    "bio": "Screenwriter of quiet, strange family dramas in Brooklyn. I have two features in development and a drawer full of shorts.\n\nI write about the things families never quite say out loud. The Answering Machine is a family drama told through a box of saved voicemails, and Lantern Season follows a family that reunites to sell their old fireworks shop and can't agree on anything except the food.\n\nI love table reads, long walks to untangle a plot and working with directors who care about subtext. My first drafts are always too long; my favorite part of writing is the cutting.\n\nAsk me about character, structure, or writing your way through a fifth rewrite. And tell me what your story is really about. I mean the thing underneath.",
    "skills": [
      "Screenwriting",
      "Story development",
      "Rewrites",
      "Table reads"
    ],
    "verified": false
  },
  {
    "slug": "dev-patel-rios",
    "name": "Dev Patel-Rios",
    "role": "composer",
    "city": "Hoboken, NJ",
    "bio": "Composer for picture in Hoboken. Strings, synths and the occasional kitchen pot.\n\nI score shorts, documentaries and podcasts, and I love finding the one sound that belongs to a film. For Signal Lost it was a detuned music box; for Frame by Frame it was a cello played with a pencil. Once I find that sound, the rest of the score grows out of it.\n\nI like to start early, write to rough cuts and talk about what the music should do, not just how it should sound. A good spotting session is half the score. I'm also happy to help with temp tracks, so the edit doesn't fall in love with a song we can't use.\n\nAsk me about scoring on a budget, working with live players, or what your scene needs the audience to feel.",
    "skills": [
      "Film scoring",
      "Orchestration",
      "Synth programming",
      "Sound design",
      "Music editing"
    ],
    "verified": false
  },
  {
    "slug": "june-park",
    "name": "June Park",
    "role": "voice-actor",
    "city": "Manhattan, NY",
    "bio": "Voice actor and host in Manhattan. Audiobooks by day, horror podcasts by night.\n\nI record from my home studio and love building characters out of breath, pace and a single word. The Hollow Line, a horror audio drama, had me voicing nine characters in one episode, and the sound team still can't tell which one was hardest. That's a compliment, I've decided.\n\nI also host panels and live events, and I can make a nervous room laugh. I prepare like crazy for every event, so on the day it feels like a conversation rather than a script.\n\nAsk me about home studios, mic technique or finding a character in the voice. And if your project needs a voice, tell me about it.",
    "skills": [
      "Voice acting",
      "Hosting",
      "Audiobook narration",
      "Character voices",
      "Home studio recording"
    ],
    "verified": false
  },
  {
    "slug": "nia-brooks",
    "name": "Nia Brooks",
    "role": "costume-designer",
    "city": "Philadelphia, PA",
    "bio": "Costume designer and makeup artist in Philadelphia, mostly for period shorts and music videos.\n\nI dig through thrift stores and fabric markets to find pieces with history. A worn cuff or a collar that's been mended tells the audience more than any line of dialogue. As a wardrobe assistant on Brownstone Summers I helped dress a whole block party in clothes that looked lived-in for decades.\n\nI love building a character from the shoes up and keeping every look camera-ready from first shot to wrap. I work closely with hair and makeup and with the production designer, so the costumes belong in the world instead of standing out from it.\n\nAsk me about wardrobe on a budget, period looks or continuity, and tell me about the world your characters live in.",
    "skills": [
      "Costume design",
      "Makeup",
      "Wardrobe styling",
      "Period research",
      "Sewing"
    ],
    "verified": false
  },
  {
    "slug": "theo-marsh",
    "name": "Theo Marsh",
    "role": "actor",
    "city": "Philadelphia, PA",
    "bio": "Actor and first-time director in Philadelphia. Stage roots, screen ambitions.\n\nI spent years in regional theater before moving into film, and roles in Paper Crowns and Sunday Matinee taught me how small a performance can be and still fill a screen. Now I'm developing my first short as a director, Fresh Start, about a new owner taking over a neighborhood barbershop and trying to win over the regulars.\n\nDirecting has made me a better scene partner. I love rehearsal, honest scene partners and stories about people trying to start over.\n\nAsk me about auditions, moving from stage to screen, or what I'm learning about preparing a first short one mistake at a time.",
    "skills": [
      "Screen acting",
      "Stage acting",
      "Directing",
      "Script analysis"
    ],
    "verified": false
  },
  {
    "slug": "kenji-watanabe",
    "name": "Kenji Watanabe",
    "role": "colorist",
    "city": "Queens, NY",
    "bio": "Colorist and VFX artist in Queens. I grade narrative and commercial work and handle cleanup, compositing and the small invisible effects nobody notices.\n\nI love giving a film its look, and I love fixing the shot everyone thought was lost even more. A boom in frame, a modern sign in a period scene, a sky that went flat halfway through the take: these are my favorite puzzles. On Signal Lost I added a whole storm without anyone on set getting wet.\n\nI like to see a project before the shoot when I can, so we can plan the look together and capture what the grade will need. A few test frames save a lot of time later.\n\nAlways up for talking color science, LUTs, a stubborn tracking problem, or before-and-after examples.",
    "skills": [
      "Color grading",
      "Compositing",
      "Clean-up",
      "DaVinci Resolve",
      "Nuke",
      "Look development"
    ],
    "verified": false
  }
];
export const SAMPLE_ROOMS: { slug: string; name: string; tagline: string; topics: string[] }[] = [
  {
    "slug": "indie-filmmakers",
    "name": "Indie Filmmakers",
    "tagline": "A community for independent filmmakers at any stage.",
    "topics": [
      "Community",
      "Indie"
    ]
  },
  {
    "slug": "actors-network",
    "name": "Actors Network",
    "tagline": "Acting, casting, and performance for film, TV, and new media.",
    "topics": [
      "Acting",
      "Casting"
    ]
  },
  {
    "slug": "writers-room",
    "name": "Writers Room",
    "tagline": "Develop ideas, share scripts, and get creative feedback.",
    "topics": [
      "Screenwriting",
      "Feedback"
    ]
  },
  {
    "slug": "post-production",
    "name": "Post Production",
    "tagline": "Editing, color, sound, VFX, and finishing.",
    "topics": [
      "Editing",
      "Color",
      "Sound"
    ]
  },
  {
    "slug": "directors-circle",
    "name": "Directors Circle",
    "tagline": "Craft, leadership, and the director’s process.",
    "topics": [
      "Directing",
      "Craft"
    ]
  },
  {
    "slug": "cinematography",
    "name": "Cinematography",
    "tagline": "Camera, lighting, and cinematic storytelling.",
    "topics": [
      "Camera",
      "Lighting"
    ]
  },
  {
    "slug": "producers-exchange",
    "name": "Producers Exchange",
    "tagline": "Development, financing, and getting it made.",
    "topics": [
      "Producing",
      "Financing"
    ]
  },
  {
    "slug": "sound-music",
    "name": "Sound & Music",
    "tagline": "Location sound, post sound, and music for film.",
    "topics": [
      "Sound",
      "Music"
    ]
  },
  {
    "slug": "film-editing",
    "name": "Film Editing",
    "tagline": "Workflow, tools, and the art of the cut.",
    "topics": [
      "Editing",
      "Workflow"
    ]
  },
  {
    "slug": "vfx-motion",
    "name": "VFX & Motion",
    "tagline": "Visual effects, motion graphics, and virtual production.",
    "topics": [
      "VFX",
      "Motion"
    ]
  },
  {
    "slug": "production-design",
    "name": "Production Design",
    "tagline": "Art, sets, props, locations, and world building.",
    "topics": [
      "Art Department",
      "Locations"
    ]
  },
  {
    "slug": "film-challenges",
    "name": "Film Challenges",
    "tagline": "Creative prompts, short film challenges, and collaborations.",
    "topics": [
      "Challenges",
      "Collaboration"
    ]
  }
];
