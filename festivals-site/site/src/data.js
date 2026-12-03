/* ===== Sample data. Everything here is made up for the sketch. ===== */
var NOW = new Date('2026-11-20T02:00:00Z'); // the sketch's "today": Thu Nov 19, 9 PM ET
var F = {
  midnight:{id:'midnight',cls:'b-midnight',mark:'MR',name:'Midnight Reel Horror Shorts',short:'Midnight Reel',state:'now',stateLabel:'Now screening',color:'#E5383B',
    dates:'Nov 14 – 23, 2026',line:'Twenty-four short horror films in three blocks. Watch any block, any time, until the screening room closes Sunday night.',
    films:'24 shorts · 3 blocks',entry:'Pass $15',closes:'2026-11-23T23:59:00-05:00',font:'Bodoni Moda italic',
    mods:{page:1,submissions:1,judging:1,theater:1,passes:1,live:1,awards:1,roughcuts:0,portal:1}},
  brooklyn:{id:'brooklyn',cls:'b-brooklyn',mark:'BM',name:'Brooklyn Micro-Budget Fest',short:'Brooklyn Micro-Budget',state:'open',stateLabel:'Submissions open',color:'#2EC4B6',
    dates:'Screens Feb 6 – 15, 2027',line:'For films made with whatever you had. Budgets under $10,000, any genre, any length.',
    films:'Shorts and features under $10k',entry:'Fee $25 early · $35 regular',font:'Archivo Black',
    deadlines:[['Opens','Oct 1','',0],['Early','Dec 15','$25 short · $35 feature',1],['Regular','Jan 5','$35 short · $45 feature',0],['Selections','Jan 25','',0],['Festival','Feb 6 – 15','Online',0]],
    cats:[['Micro short','Under 20 min, budget under $10k','$25 / $35'],['Micro feature','Over 40 min, budget under $10k','$35 / $45'],['Phone-shot','Any length, shot on a phone','$15 / $20'],['NYC-made','Any length, shot in the five boroughs','$25 / $35']],
    rules:['Total budget under $10,000 USD, declared on the form.','Completed after Jan 1, 2025.','Non-English films need English subtitles.','Online premiere is fine; no other streaming release.','Screener link or upload, password allowed.','Fees are non-refundable once judging starts.'],
    jury:[['DO','Dana Ortiz','Editor, sample'],['KM','Kwame Mensah','Producer, sample'],['LS','Lena Sato','Programmer, sample']],
    feedback:'after', mods:{page:1,submissions:1,judging:1,theater:0,passes:0,live:0,awards:1,roughcuts:0,portal:1}},
  hudson:{id:'hudson',cls:'b-hudson',mark:'H',name:'Hudson Docs Weekend',short:'Hudson Docs',state:'open',stateLabel:'Submissions open',color:'#86AEE0',
    dates:'Screens Mar 12 – 14, 2027',line:'A weekend of documentary work about people and places along the river, with filmmaker conversations after each block.',
    films:'Documentary, 5 – 60 min',entry:'Fee $30 · waivers available',font:'Fraunces',
    deadlines:[['Opens','Nov 1','',0],['Final','Jan 10','$30, waivers on request',1],['Selections','Feb 10','',0],['Festival','Mar 12 – 14','Online',0]],
    cats:[['Short documentary','5 – 25 min','$30'],['Mid-length documentary','26 – 60 min','$30'],['River Stories','Any length, filmed along the Hudson','$30']],
    rules:['Documentary or hybrid non-fiction only.','Runtime 5 to 60 minutes.','Completed after Jan 1, 2025.','Waivers for students and first-time filmmakers: ask with the code form.','English subtitles required for non-English speech.'],
    jury:[['AR','Ana Ruiz','Documentary director, sample'],['TB','Theo Brandt','Archivist, sample']],
    feedback:'off', mods:{page:1,submissions:1,judging:1,theater:0,passes:0,live:0,awards:0,roughcuts:0,portal:1}},
  garden:{id:'garden',cls:'b-garden',mark:'GS',name:'Garden State Student Film Night',short:'Garden State Student',state:'soon',stateLabel:'Coming soon',color:'#9BD15A',
    dates:'Spring 2027',line:'Student work from across New Jersey. Submissions open in January.',films:'High school and college',entry:'Free to enter',font:'DM Sans ExtraBold',
    mods:{page:1,submissions:0,judging:0,theater:0,passes:0,live:0,awards:0,roughcuts:0,portal:0}}
};
var FEST_ORDER=['midnight','brooklyn','hudson','garden'];

var BLOCKS = {
  A:{name:'Things in the Walls',rt:'62 min',premiere:'Fri Nov 14, 8 PM ET',films:[
    ['Crawlspace','Sample director K','7:40','Minnesota','A renter hears breathing under the floor and decides to answer it.'],
    ['Lath and Plaster','Sample director L','9:12','Ohio','Renovating a farmhouse, a couple keeps finding notes inside the walls.'],
    ['Hum','Sample director M','6:05','New Jersey','A sound only one sister can hear starts to spell words.'],
    ['Settling','Sample director N','8:30','Oregon','Old houses settle. This one is moving in.'],
    ['Do Not Paint Over','Sample director O','5:50','New York','A landlord paints over a mural. The mural paints back.'],
    ['Wallpaper Mouth','Sample director P','8:44','Texas','A child draws a door on the wall. Something knocks.'],
    ['The Draft','Sample director Q','7:18','Ontario','Every window is shut and the candle still bends.'],
    ['Studs','Sample director R','8:01','Georgia','A contractor finds a second hallway that isn\'t on the plans.']]},
  B:{name:'Night Shift',rt:'58 min',premiere:'Sat Nov 15, 8 PM ET',films:[
    ['Graveyard Shift','Sample director S','8:20','Illinois','A night nurse counts one more patient than the chart.'],
    ['Last Stop Laundromat','Sample director T','6:45','New York','The dryers keep running after closing.'],
    ['Overnight Guard','Sample director U','9:02','Arizona','A mall guard watches a mannequin move one aisle per hour.'],
    ['Drive-Thru','Sample director V','5:30','Florida','The 3 AM order is for someone who died in 1998.'],
    ['Dispatch','Sample director W','7:55','Colorado','A 911 call comes from inside the dispatch center.'],
    ['Toll','Sample director X','6:10','Pennsylvania','A toll booth worker is short one coin every night.'],
    ['Cold Storage','Sample director Y','7:38','Wisconsin','Inventory night at the meat plant runs long.'],
    ['Ghost Kitchen','Sample director Z','6:40','California','Delivery orders arrive for a restaurant that closed.']]},
  C:{name:'Final Girls',rt:'71 min',premiere:'Sun Nov 16, 8 PM ET',films:[
    ['Static Lullaby','Rosa Vellani','11:30','New York','A night-shift radio host plays a lullaby a caller swears she wrote as a child.',1],
    ['She Runs at Dawn','Sample director AA','9:10','Maine','The survivor of a camp massacre trains for the sequel.'],
    ['Scream Queen','Sample director BB','8:48','New Jersey','A retired horror actress gets one more script, addressed to her real name.'],
    ['Babysitter Rules','Sample director CC','7:25','Michigan','Rule one: never answer the landline. Rule two is missing.'],
    ['The Last One Up','Sample director DD','9:40','Kentucky','A slumber party game nobody remembers agreeing to.'],
    ['Exit Wound','Sample director EE','8:15','Louisiana','The final girl wakes up in the ambulance, and the driver smiles.'],
    ['Red Lake','Sample director FF','8:52','Quebec','A lifeguard counts swimmers. The number keeps rising.'],
    ['Encore','Sample director GG','7:20','New York','The curtain call lasts all night.']]}
};

var SCHED = [
  ['2026-11-14T20:00:00-05:00','Fri Nov 14 · 8 PM ET','Opening night watch party','Block A premieres together, with live chat.'],
  ['2026-11-15T20:00:00-05:00','Sat Nov 15 · 8 PM ET','Block B watch party','Night Shift premieres; on demand after.'],
  ['2026-11-16T20:00:00-05:00','Sun Nov 16 · 8 PM ET','Block C watch party','Final Girls premieres; on demand after.'],
  ['2026-11-19T12:00:00-05:00','Wed Nov 19 · noon ET','Jury awards announced','Best Short, Best Director, runner-up and honorable mention.'],
  ['2026-11-21T21:00:00-05:00','Fri Nov 21 · 9 PM ET','Live Q&A: Block C directors','Moderated by the Collective. Questions open now.'],
  ['2026-11-23T23:59:00-05:00','Sun Nov 23 · 11:59 PM ET','Screening room closes','Audience Award voting closes at the same time.'],
  ['2026-11-24T19:00:00-05:00','Mon Nov 24 · 7 PM ET','Audience Award revealed','Posted here and in the filmmaker portal.']
];

var PASSES = {
  midnight:[
    {id:'block',name:'Single block',price:6,per:'one block',items:['Any one block, on demand','Watch until Nov 23','Vote for the Audience Award']},
    {id:'fest',name:'Festival pass',price:15,per:'all 3 blocks',best:1,items:['All 24 films, on demand','Live Q&A with the Block C directors','Vote for the Audience Award','Members pay $10']},
    {id:'season',name:'Season pass',price:49,per:'every IFC festival',items:['Every Collective festival through Aug 2027','Rough cut screenings included','Priority seats at live Q&As']},
    {id:'forward',name:'Pay it forward',price:15,per:'gift a pass',items:['Send a festival pass to a student filmmaker','We match the first 50','Recipient picked by the Collective']}
  ]
};

var WINS = [
  {fest:'midnight',year:'2026',cat:'Best Short',film:'Static Lullaby',dir:'Rosa Vellani',kicker:'WINNER',lines:['BEST','SHORT'],fl:'MIDNIGHT REEL',metal:'gold'},
  {fest:'midnight',year:'2026',cat:'Best of Fest',film:'Scream Queen',dir:'Sample director BB',kicker:'',lines:['BEST','OF FEST'],fl:'MIDNIGHT REEL',style:'crest',metal:'gold'},
  {fest:'midnight',year:'2026',cat:'Runner-up',film:'Graveyard Shift',dir:'Sample director S',kicker:'',lines:['RUNNER-UP'],fl:'MIDNIGHT REEL',metal:'silver'},
  {fest:'midnight',year:'2026',cat:'Honorable Mention',film:'Hum',dir:'Sample director M',kicker:'',lines:['HONORABLE','MENTION'],fl:'MIDNIGHT REEL',metal:'bronze'},
  {fest:'brooklyn',year:'2026',cat:'Best of Fest',film:'Two Rooms, One Lamp',dir:'Sample director B',kicker:'',lines:['BEST','OF FEST'],fl:'BROOKLYN MICRO-BUDGET',style:'crest',metal:'gold'},
  {fest:'hudson',year:'2026',cat:'Runner-up',film:'The Ferry Keeper',dir:'Sample director C',kicker:'',lines:['RUNNER-UP'],fl:'HUDSON DOCS',metal:'silver'},
  {fest:'midnight',year:'2025',cat:'Official Selection',film:'Night Bus',dir:'Sample director F',kicker:'',lines:['OFFICIAL','SELECTION'],fl:'MIDNIGHT REEL',metal:'gold'},
  {fest:'hudson',year:'2025',cat:'Audience Award',film:'Corner Store',dir:'Sample director G',kicker:'WINNER',lines:['AUDIENCE','AWARD'],fl:'HUDSON DOCS',metal:'gold'},
  {fest:'ifc',year:'2025',cat:'Honorable Mention',film:'Paper Kites',dir:'Rosa Vellani',kicker:'',lines:['HONORABLE','MENTION'],fl:'IFC SHORTS',metal:'bronze'}
];

var RC = [
  {id:'diner',d:'02',m:'Dec',dow:'Wed',title:'Untitled Diner Project',who:'Sample director H',kind:'Drama feature',cut:'Cut 2 of 3',rt:'94 min',time:'7:30 PM ET',seats:40,taken:28,
    asks:['Does the second act drag between the fire and the trial?','Is it clear who called the police?','Which diner scene would you cut first?'],tags:['Picture lock in Jan','Members free']},
  {id:'salt',d:'09',m:'Dec',dow:'Wed',title:'Salt Season',who:'Sample director I',kind:'Documentary short',cut:'First assembly',rt:'28 min',time:'7:30 PM ET',seats:60,taken:21,
    asks:['Do you understand why the family stays?','Where did you lose interest?'],tags:['Temp music','Open to all']},
  {id:'proj',d:'16',m:'Dec',dow:'Wed',title:'The Last Projectionist',who:'Sample director J',kind:'Drama short',cut:'Fine cut',rt:'17 min',time:'8 PM ET',seats:40,taken:10,
    asks:['Does the ending land without the voice-over?','Is the color too dark to follow?'],tags:['Color not final','Members free']}
];

var SUBS = [
  ['Two Rooms, One Lamp','Sample filmmaker 1','Micro feature','Oct 4','$35','',8.6,3,'Selected'],
  ['The Lantern Hours','Rosa Vellani','Micro short','Nov 2','$25','IFCMEMBER10',7.9,3,'In consideration'],
  ['Basement Tapes','Sample filmmaker 2','Phone-shot','Nov 6','$15','',7.2,2,'In consideration'],
  ['Laundry Day','Sample filmmaker 3','NYC-made','Nov 9','$0','STUDENT50 + waiver',6.4,3,'In consideration'],
  ['Brownstone Ghosts','Sample filmmaker 4','Micro short','Nov 11','$25','',null,1,'In consideration'],
  ['Corner of 5th','Sample filmmaker 5','NYC-made','Nov 12','$25','',5.1,3,'Not selected'],
  ['Small Engine','Sample filmmaker 6','Micro feature','Nov 14','$35','',null,0,'In consideration'],
  ['The Super','Sample filmmaker 7','Micro short','Nov 16','$12.50','STUDENT50',null,0,'In consideration']
];

var JQUEUE = [
  {t:'The Lantern Hours',cat:'Micro short',rt:'16 min',bud:'$6,800',st:'progress',log:'A lighthouse keeper\'s daughter keeps the lamp lit for a ship that sank in 1962.'},
  {t:'Basement Tapes',cat:'Phone-shot',rt:'12 min',bud:'$900',st:'new',log:'Two cousins find a box of VHS tapes labeled with their own names.'},
  {t:'Brownstone Ghosts',cat:'Micro short',rt:'19 min',bud:'$4,200',st:'new',log:'A real estate agent stages haunted apartments to raise the price.'},
  {t:'Small Engine',cat:'Micro feature',rt:'82 min',bud:'$9,700',st:'new',log:'A lawnmower repair shop is the last business on a dying block.'},
  {t:'Laundry Day',cat:'NYC-made',rt:'9 min',bud:'$350',st:'done',score:6.4,log:'Two strangers fold the wrong load and decide to keep it.'},
  {t:'Corner of 5th',cat:'NYC-made',rt:'14 min',bud:'$2,000',st:'done',score:5.1,log:'A street vendor and a cop share one winter.'},
  {t:'Two Rooms, One Lamp',cat:'Micro feature',rt:'71 min',bud:'$8,900',st:'done',score:8.6,log:'A couple splits their apartment down the middle with tape.'}
];
var CRIT = [['Story','Is it clear, and does it hold?',30],['Craft','Picture, edit, how it\'s made',25],['Performance','Do we believe them?',20],['Sound','Mix, music, dialogue',10],['Resourcefulness','What they did with what they had',15]];

var QS = [
  {q:'Rosa, was the lullaby in Static Lullaby written for the film or found?',by:'Marcus T.',up:41},
  {q:'How did you light the slumber party scene with no budget?',by:'Jae P.',up:28},
  {q:'Scream Queen felt personal. Is the actress based on someone you know?',by:'Priya S.',up:22},
  {q:'What camera did Red Lake shoot on?',by:'Sam W.',up:17},
  {q:'Any plans to turn Exit Wound into a feature?',by:'Lou F.',up:9}
];
var CHAT = [
  ['MT','Marcus T.','Block C is the strongest block, not even close'],
  ['IFC','Collective host','Welcome in. Questions for Friday go in the Questions tab and get voted up.',1],
  ['PS','Priya S.','The radio call in Static Lullaby got me'],
  ['JP','Jae P.','Babysitter Rules rule two had me yelling'],
  ['LF','Lou F.','Anyone else watching from London? 2 AM here and scared']
];
