/* ===== Site map ===== */
ROUTES.map = {
  title:function(){return 'Site map';},
  render:function(){
    function card(href,name,desc,tags,ext){return '<a class="mcard" href="'+href+'"'+(ext?' data-ext="1"':'')+'><b>'+name+'</b><p>'+desc+'</p><div class="row">'+tags.map(function(t){return '<span class="tag'+(t[1]?' '+t[1]:'')+'">'+t[0]+'</span>';}).join('')+'</div></a>';}
    return '<div class="wrap page">'+
    '<div class="ph"><div><div class="eyebrow">festivals.theindiefilmcollective.org · design preview</div><h1>The whole festival site</h1>'+
    '<p>Every page of the festival app in one place, with sample festivals and films. Tap any page to open it. Pages you already reviewed are marked; the rest are new in this round.</p></div></div>'+
    '<div class="map-group"><h2>How people move through it</h2>'+
      '<div class="pathway"><b>Audience</b><span class="ar">→</span><a href="index.html">Festival Home</a><span class="ar">→</span><a href="#fest-midnight">Festival page</a><span class="ar">→</span><a href="#passes">Buy pass</a><span class="ar">→</span><a href="#theater">Theater</a><span class="ar">→</span><a href="#awards">Vote</a><span class="ar">→</span><a href="#live">Live Q&amp;A</a></div>'+
      '<div class="pathway"><b>Filmmaker</b><span class="ar">→</span><a href="#submit">Submit</a><span class="ar">→</span><a href="portal.html#submit">Portal submit flow</a><span class="ar">→</span><a href="portal.html#submissions">Track it</a><span class="ar">→</span><a href="#awards">Laurels</a></div>'+
      '<div class="pathway"><b>Juror</b><span class="ar">→</span><a href="#judging">Judging portal</a></div>'+
      '<div class="pathway"><b>Organizer</b><span class="ar">→</span><a href="#dash">Festival dashboard</a><span class="ar">→</span>switch modules, brand, judges, fees, winners</div>'+
    '</div>'+
    '<div class="map-group"><h2>Public pages</h2><div class="map-grid">'+
      card('index.html','Festival Home','Landing hero, the festival screening now, every festival, rough cuts, past winners.',[['Reviewed','green'],['Always on']])+
      card('#fest-midnight','Festival page','Each festival in its own branding inside the IFC shell: lineup, schedule, passes, jury, winners, call for entries.',[['New','gold'],['Festival page']])+
      card('#submit','Submit a film','Pick an open festival, see fees and deadlines, then finish in the filmmaker portal.',[['New','gold'],['Submissions']])+
      card('#theater','Theater','The locked screening room: blocks, player, captions, watermark, audience vote after each film.',[['New','gold'],['Theater']])+
      card('#passes','Passes and tickets','Pass options, member pricing, checkout, and your pass wallet.',[['New','gold'],['Passes and Tickets']])+
      card('#live','Live Q&amp;A','Director panel on stage, questions voted up by the audience, chat, moderator controls.',[['New','gold'],['Live Q&amp;A and chat']])+
      card('#awards','Awards','Jury winners with laurels, Audience Award voting, laurel and certificate downloads.',[['New','gold'],['Awards']])+
      card('#roughcuts','Rough cut screenings','Private works in progress with the filmmaker in the room. Timestamped notes go only to them.',[['New','gold'],['Rough Cut Screenings']])+
    '</div></div>'+
    '<div class="map-group"><h2>Signed-in pages</h2><div class="map-grid">'+
      card('portal.html','Filmmaker Portal','Film details, poster, credits, submissions, laurels, notices. Community profile carries over.',[['Reviewed','green'],['Filmmaker Portal']])+
      card('#judging','Judging portal','Juror queue, screener, the festival\'s scorecard, private notes, feedback, flags.',[['New','gold'],['Judging Portal']])+
      card('#dash','Festival dashboard','Per-festival control room: modules, branding, submissions, judging setup, fees and codes, awards.',[['New','gold'],['Dashboard']])+
      card('#dash-ff','FilmFreeway import','Organizer tool in the dashboard: upload a FilmFreeway submissions export, match columns, catch duplicates, import entries.',[['New','gold'],['FilmFreeway Import · off']])+
    '</div></div>'+
    '<div class="note"><b>Lives elsewhere:</b> Challenges (film, script, actor and craft) runs on challenges.theindiefilmcollective.org and is designed in its own channel. The festival site only links to it.</div>'+
    '</div>';
  }
};

/* ===== Festival page ===== */
ROUTES.fest = {
  title:function(id){return (f(id)||F.midnight).short;},
  render:function(id){
    var fs=f(id)||F.midnight; id=fs.id;
    var sw='<div class="wrap" style="padding-block:14px"><div class="fest-switch"><span class="small">Sample festivals:</span>'+FEST_ORDER.map(function(k){var x=F[k];return '<a class="chip" href="#fest-'+k+'" aria-pressed="'+(k===id)+'" style="--c:'+x.color+';text-decoration:none"><i></i>'+esc(x.short)+'</a>';}).join('')+'</div></div>';
    var subs=[['ov','Overview']];
    if(fs.state==='now'){subs=subs.concat([['lineup','Lineup'],['sched','Schedule'],['passes','Passes'],['winners','Winners'],['jury','Jury']]);}
    else if(fs.state==='open'){subs=subs.concat([['enter','Call for entries'],['cats','Categories'],['rules','Rules'],['jury','Jury'],['faq','FAQ']]);}
    var ctas='';
    if(fs.state==='now') ctas='<a class="btn btn-acc btn-lg" href="#theater">Watch now</a><a class="btn btn-ghost btn-lg" href="#passes" style="color:#fff;border-color:rgba(255,255,255,.4)">Buy pass · $15</a>';
    if(fs.state==='open') ctas='<a class="btn btn-acc btn-lg" href="portal.html#submit">Submit your film</a><a class="btn btn-ghost btn-lg" href="#" data-scroll="enter" style="color:#fff;border-color:rgba(255,255,255,.4)">Deadlines and fees</a>';
    if(fs.state==='soon') ctas='<button class="btn btn-acc btn-lg" data-a="notify" data-v="'+id+'">Tell me when it opens</button>';
    var h='<div class="fpage '+fs.cls+'">'+
      '<div class="ifc-band"><div class="wrap"><span>Presented by <b>the Indie Film Collective</b></span><span>'+esc(fs.dates)+'</span></div></div>'+
      '<section class="fbanner poster">'+art(fs)+'<div class="shade"></div><div class="wrap">'+
        '<div class="fmark mark">'+esc(fs.mark)+'</div>'+stateTag(fs)+
        '<h1 class="ptitle" style="margin-top:12px">'+esc(fs.name)+'</h1><p class="fline">'+esc(fs.line)+'</p>'+
        '<div class="hero-ctas">'+ctas+'</div>'+
        (fs.closes?'<div class="hero-cd"><span class="label">Screening room closes in</span><span class="tc" data-cd="'+fs.closes+'">…</span></div>':'')+
      '</div></section>'+
      '<nav class="fsub" aria-label="Festival sections"><div class="wrap">'+subs.map(function(s,i){return '<a href="#" data-scroll="'+s[0]+'"'+(i===0?' class="on"':'')+'>'+s[1]+'</a>';}).join('')+'</div></nav>'+
      sw;
    h+='<section class="fsec" id="ov" style="padding-top:20px"><div class="wrap two"><div><h2>About the festival</h2><p class="lede">'+esc(fs.line)+' '+(fs.state==='now'?'Every film streams in a locked screening room: no downloads, one device at a time, captions on every film.':'Films are reviewed by a jury of working filmmakers, and every selected film streams in the IFC theater.')+'</p>'+
      '<dl class="meta"><dt>Dates</dt><dd>'+esc(fs.dates)+'</dd><dt>Films</dt><dd>'+esc(fs.films)+'</dd><dt>Entry</dt><dd>'+esc(fs.entry)+'</dd></dl></div>'+
      '<aside class="panel"><div class="eyebrow" style="color:var(--acc)">'+(fs.state==='now'?'Happening now':fs.state==='open'?'Next deadline':'Coming')+'</div>'+
      (fs.state==='now'?'<h3 style="margin-top:6px">Live Q&amp;A Friday</h3><p class="sub">Block C directors, 9 PM ET. Ask a question now and vote others up.</p><a class="btn btn-acc" href="#live">Open live Q&amp;A</a>':
       fs.state==='open'?'<h3 style="margin-top:6px">'+esc(fs.deadlines.filter(function(d){return d[3];})[0][0])+' deadline · '+esc(fs.deadlines.filter(function(d){return d[3];})[0][1])+'</h3><p class="sub">'+esc(fs.deadlines.filter(function(d){return d[3];})[0][2])+'</p><a class="btn btn-acc" href="portal.html#submit">Start a submission</a>':
       '<h3 style="margin-top:6px">Submissions open in January</h3><p class="sub">Free to enter for high school and college students in New Jersey.</p><button class="btn btn-acc" data-a="notify" data-v="'+id+'">Notify me</button>')+
      '</aside></div></section>';
    if(fs.state==='now'){
      h+='<section class="fsec" id="lineup"><div class="wrap"><h2>Lineup</h2><p class="lede">Three blocks, eight films each. Your pass opens all three; a single-block ticket opens one.</p><div class="blocks">'+
        Object.keys(BLOCKS).map(function(k){var b=BLOCKS[k];return '<article class="blk"><div class="blk-head"><div class="k">Block '+k+' · '+b.rt+'</div><h3>'+esc(b.name)+'</h3></div><ul class="films">'+
          b.films.map(function(x){return '<li><span>'+esc(x[0])+(x[5]?' <span class="tag gold" style="margin-left:4px">Best Short</span>':'')+'<small>'+esc(x[1])+' · '+esc(x[3])+'</small></span><span class="rt">'+x[2]+'</span></li>';}).join('')+
          '</ul><div class="actions"><a class="btn btn-acc" href="#theater" data-a="setblock" data-v="'+k+'">Watch block '+k+'</a></div></article>';}).join('')+
        '</div></div></section>';
      h+='<section class="fsec" id="sched"><div class="wrap two"><div><h2>Schedule</h2><p class="lede">Watch parties premiere each block together. Everything stays on demand until the room closes.</p><ol class="sched">'+
        SCHED.map(function(s){var t=new Date(s[0]).getTime(),n=nowMs();var cls=t<n?'past':'';return '<li class="'+cls+'"><div class="when">'+s[1]+'</div><b>'+esc(s[2])+'</b><span>'+esc(s[3])+'</span></li>';}).join('').replace('<li class="">','<li class="next">')+
        '</ol></div><aside class="panel" id="passes"><div class="eyebrow" style="color:var(--acc)">Passes</div><h3 style="margin-top:6px">Watch the whole festival</h3><p class="sub">Members of the Collective pay $10 for the festival pass, applied when you sign in.</p>'+
        '<ul class="list">'+PASSES.midnight.slice(0,3).map(function(p){return '<li><div class="grow"><b>'+p.name+'</b><span>'+p.per+'</span></div><span class="mono">'+money(p.price)+'</span></li>';}).join('')+'</ul>'+
        '<a class="btn btn-acc" href="#passes" style="margin-top:12px">See passes</a></aside></div></section>';
      h+='<section class="fsec" id="winners"><div class="wrap"><h2>Jury winners</h2><p class="lede">Announced Wednesday. The Audience Award is still open: rate films after you watch them in the theater.</p><div class="win-grid">'+
        WINS.filter(function(w){return w.fest==='midnight'&&w.year==='2026';}).map(function(w){return '<article class="award">'+laurel(w)+'<div class="film">'+esc(w.film)+'</div><div class="dir">'+esc(w.dir)+'</div></article>';}).join('')+
        '</div><div class="actions" style="margin-top:18px"><a class="btn btn-ghost" href="#awards">All awards and voting</a></div></div></section>';
      h+='<section class="fsec" id="jury" style="border-bottom:0"><div class="wrap"><h2>Jury</h2><p class="lede">Three jurors scored every film on the festival\'s scorecard.</p><div class="jury">'+
        [['NV','Nadia Volkov','Horror director, sample'],['RB','Ray Booker','Sound designer, sample'],['EC','Emma Cole','Programmer, sample']].map(function(j){return '<div class="juror"><i class="av">'+j[0]+'</i><div><b>'+j[1]+'</b><span>'+j[2]+'</span></div></div>';}).join('')+'</div></div></section>';
    }
    if(fs.state==='open'){
      h+='<section class="fsec" id="enter"><div class="wrap"><h2>Call for entries</h2><p class="lede">Submit with your Indie Film Collective account. Your film details, poster and credits come from the filmmaker portal, so you fill them in once.</p>'+
        '<div class="dl-track">'+fs.deadlines.map(function(d){return '<div class="'+(d[3]?'on':'')+'"><div class="k">'+esc(d[0])+(d[3]?' · current':'')+'</div><b>'+esc(d[1])+'</b><div class="fee">'+esc(d[2])+'</div></div>';}).join('')+'</div>'+
        '<div class="row" style="margin-top:18px"><a class="btn btn-acc" href="portal.html#submit">Submit your film</a><span class="small">Fee waivers and member discounts use a code at checkout. Feedback: '+(fs.feedback==='after'?'written jury notes shared after selections.':'this festival doesn\'t share written feedback.')+'</span></div></div></section>';
      h+='<section class="fsec" id="cats"><div class="wrap"><h2>Categories</h2><p class="lede">Fees shown as early / regular where the festival has two deadlines.</p><div class="cats">'+
        fs.cats.map(function(c){return '<div class="cat"><b>'+esc(c[0])+'</b><p>'+esc(c[1])+'</p><span class="mono" style="color:var(--acc)">'+esc(c[2])+'</span></div>';}).join('')+'</div></div></section>';
      h+='<section class="fsec" id="rules"><div class="wrap"><h2>Rules</h2><ul class="rules">'+fs.rules.map(function(r){return '<li>'+esc(r)+'</li>';}).join('')+'</ul></div></section>';
      h+='<section class="fsec" id="jury"><div class="wrap"><h2>Jury</h2><div class="jury">'+fs.jury.map(function(j){return '<div class="juror"><i class="av">'+j[0]+'</i><div><b>'+j[1]+'</b><span>'+j[2]+'</span></div></div>';}).join('')+'</div></div></section>';
      h+='<section class="fsec" id="faq" style="border-bottom:0"><div class="wrap"><h2>FAQ</h2>'+
        [['Can I edit my film after I submit?','Yes, until your film is selected. After that the details lock and changes go through the festival.'],
         ['Will I get feedback?',fs.feedback==='after'?'Yes. Jurors write notes and the festival shares them after selections. Scores stay private.':'Not for this festival. Hudson Docs keeps jury notes internal. Scores are always private.'],
         ['Do I need an IFC account?','Yes, a free Indie Film Collective account. If you already use the community site, your profile and projects carry over.'],
         ['Where do selected films screen?','In the IFC theater on this site, behind a pass, with no downloads.']].map(function(q){return '<details class="faq"><summary>'+q[0]+'</summary><p>'+q[1]+'</p></details>';}).join('')+'</div></section>';
    }
    if(fs.state==='soon'){
      h+='<section class="fsec" style="border-bottom:0"><div class="wrap"><h2>What happens next</h2><ol class="sched"><li class="next"><div class="when">January 2027</div><b>Submissions open</b><span>Free for students; school email or ID required.</span></li><li><div class="when">April 2027</div><b>Screening night</b><span>Online, with a live Q&amp;A for every selected film.</span></li></ol></div></section>';
    }
    return h+'</div>';
  }
};

/* ===== Submit (public) ===== */
ROUTES.submit = {
  title:function(){return 'Submit a film';},
  render:function(){
    var open=FEST_ORDER.map(f).filter(function(x){return x.state==='open';});
    return '<div class="wrap page"><div class="ph"><div><div class="eyebrow">Submissions</div><h1>Submit a film</h1><p>Pick a festival. You\'ll finish in the filmmaker portal, where your film details, poster and credits are saved for every Collective festival. One submission per festival per film.</p></div>'+
      '<a class="btn btn-ghost" href="portal.html#projects">My films in the portal</a></div>'+
      '<div class="grid">'+open.map(function(x){var cur=x.deadlines.filter(function(d){return d[3];})[0];
        return '<article class="card '+x.cls+'"><div class="poster">'+art(x)+'<div class="logo"><span class="mark">'+x.mark+'</span><span class="ptitle">'+esc(x.name)+'</span></div></div><div class="body">'+
        '<div class="top-row">'+stateTag(x)+'</div><h3>'+esc(x.name)+'</h3><dl class="meta"><dt>For</dt><dd>'+esc(x.films)+'</dd><dt>Fee</dt><dd>'+esc(cur[2])+'</dd><dt>Screens</dt><dd>'+esc(x.dates.replace('Screens ',''))+'</dd></dl>'+
        '<div class="countdown"><span class="label">'+esc(cur[0])+' deadline '+esc(cur[1])+'</span></div>'+
        '<div class="actions"><a class="btn btn-acc" href="portal.html#submit">Submit here</a><a class="btn btn-ghost" href="#fest-'+x.id+'">Rules and categories</a></div></div></article>';}).join('')+
      '<article class="card b-garden"><div class="poster">'+art(F.garden)+'<div class="logo"><span class="mark">GS</span><span class="ptitle">Garden State Student Film Night</span></div></div><div class="body"><div class="top-row">'+stateTag(F.garden)+'</div><h3>Garden State Student Film Night</h3><p class="small" style="margin:0">Opens in January. Free for students.</p><div class="actions"><button class="btn btn-ghost" data-a="notify" data-v="garden">Notify me</button></div></div></article>'+
      '</div>'+
      '<div class="three" style="margin-top:28px">'+
        '<div class="panel"><h3>1 · Your film</h3><p class="sub" style="margin-bottom:0">Pick a project from the portal or start one. Poster, stills, credits and screener link come along.</p></div>'+
        '<div class="panel"><h3>2 · Category and fee</h3><p class="sub" style="margin-bottom:0">Each festival sets its own fees and deadlines. Waiver and member codes go in at checkout.</p></div>'+
        '<div class="panel"><h3>3 · Track it</h3><p class="sub" style="margin-bottom:0">Status, notices and, when the festival shares it, jury feedback show in My submissions.</p></div>'+
      '</div></div>';
  }
};

/* ===== Theater ===== */
var TH = {block:'C',idx:0,playing:false,t:0,cc:false,locked:false,votes:{},seen:{}};
function rtSec(rt){var p=rt.split(':');return (+p[0])*60+(+p[1]);}
function fmtT(s){s=Math.floor(s);return Math.floor(s/60)+':'+('0'+s%60).slice(-2);}
var CAPS=['[radio static]','You\'re on the air. Go ahead, caller.','That song. Where did you hear that song?','[a music box plays, slightly out of tune]','I wrote it when I was six. Nobody else knows it.','[static swells]','Then who\'s singing it right now?'];
ROUTES.theater = {
  title:function(){return 'Theater';},
  render:function(){
    var fs=F.midnight;
    return '<div class="theater '+fs.cls+'" style="--acc:'+fs.color+'"><div class="wrap">'+
      '<div class="th-top"><div><div class="eyebrow" style="color:var(--acc)">IFC Theater · screening room</div><h1>Midnight Reel Horror Shorts</h1></div>'+
      '<div class="row"><span class="tag">Room closes in <span data-cd="'+fs.closes+'">…</span></span>'+sw(TH.locked,'lock','<span class="small">Preview without a pass</span>')+'</div></div>'+
      '<div class="th-grid"><div class="stack" id="thMain"></div><aside class="stack" id="thSide"></aside></div>'+
      '</div></div>';
  },
  mount:function(){
    var fs=F.midnight, tick=null;
    function cur(){return BLOCKS[TH.block].films[TH.idx];}
    function draw(){
      var x=cur(), dur=rtSec(x[2]), pct=Math.min(100,TH.t/dur*100), v=TH.votes[x[0]]||0;
      $('#thMain').innerHTML=
        '<div class="player poster'+(TH.playing?' playing':'')+'" id="player"><div class="still art" style="filter:'+(TH.playing?'none':'brightness(.7)')+'"></div>'+
        '<div class="wm">MR-4821 · J. Eulo</div>'+
        '<div class="ttl"><small>Block '+TH.block+' · film '+(TH.idx+1)+' of 8</small><b>'+esc(x[0])+'</b></div>'+
        '<button class="bigplay" data-a="thplay" aria-label="Play">'+ICON.play+'</button>'+
        (TH.cc&&TH.playing?'<div class="cc">'+esc(CAPS[Math.floor(TH.t/6)%CAPS.length])+'</div>':'')+
        '<div class="ctrl"><div class="scrub" data-a="thseek"><i style="width:'+pct+'%"></i></div><div class="crow">'+
          '<button data-a="thplay" aria-label="'+(TH.playing?'Pause':'Play')+'">'+(TH.playing?ICON.pause:ICON.play)+'</button>'+
          '<button data-a="thnext" aria-label="Next film">'+ICON.next+'</button><span>'+fmtT(TH.t)+' / '+x[2]+'</span><span class="sp"></span>'+
          '<button class="pill" data-a="thcc" aria-pressed="'+TH.cc+'">CC</button><span class="pill">Auto 1080p</span><button aria-label="Full screen" data-a="thfull">'+ICON.full+'</button></div></div>'+
        (TH.locked?'<div class="gate"><div>'+ICON.lock+'<h3>You need a pass to watch</h3><p>Midnight Reel films stream only to pass holders, one device at a time. Members pay $10 for the festival pass.</p><div class="row" style="justify-content:center"><a class="btn btn-acc" href="#passes">Buy pass · $15</a><button class="btn btn-ghost" data-a="code">I have a code</button></div></div></div>':'')+
        '</div>'+
        '<div class="panel"><div class="row" style="justify-content:space-between;align-items:flex-start"><div style="min-width:0"><h3 style="font-family:var(--brand-font);font-style:italic;text-transform:none;font-size:28px">'+esc(x[0])+'</h3>'+
          '<p class="sub" style="margin:4px 0 8px">'+esc(x[1])+' · '+esc(x[3])+' · '+x[2]+(x[5]?' · <span style="color:var(--gold)">Jury winner, Best Short</span>':'')+'</p></div><span class="cw">Content: horror, mild gore</span></div>'+
          '<p style="margin:0 0 16px;max-width:62ch">'+esc(x[4])+'</p>'+
          '<div class="row" style="justify-content:space-between;border-top:1px solid var(--line);padding-top:14px"><div><div class="lbl">Audience Award · rate this film</div><div class="stars" role="group" aria-label="Your rating">'+
          [1,2,3,4,5].map(function(n){return '<button data-a="thvote" data-v="'+n+'" class="'+(n<=v?'on':'')+'" aria-label="'+n+' star'+(n>1?'s':'')+'">'+ICON.star+'</button>';}).join('')+'</div></div>'+
          '<p class="small" style="max-width:34ch;margin:0">'+(v?'Your rating is in. You can change it until the room closes. Results Nov 24.':'Ratings stay hidden until voting closes Sunday at 11:59 PM ET. One rating per pass.')+'</p></div></div>'+
        '<div class="note"><b>How the room protects films:</b> streams only, no downloads; one device per pass; a faint pass watermark moves across the picture; the room locks when the festival ends.</div>';
      var b=BLOCKS[TH.block];
      $('#thSide').innerHTML='<div class="panel" style="padding:16px"><div class="tabs" role="tablist" style="margin-bottom:8px">'+
        Object.keys(BLOCKS).map(function(k){return '<button role="tab" aria-selected="'+(k===TH.block)+'" data-a="thblock" data-v="'+k+'">Block '+k+'</button>';}).join('')+'</div>'+
        '<div class="small" style="margin-bottom:6px">'+esc(b.name)+' · '+b.rt+' · premiered '+b.premiere+'</div><ul class="playlist">'+
        b.films.map(function(y,i){var seen=TH.seen[y[0]];return '<li class="'+(i===TH.idx?'on':'')+'"><button data-a="thpick" data-v="'+i+'"><span class="n">'+(i===TH.idx&&TH.playing?'▶':(i+1))+'</span><span class="t"><b>'+esc(y[0])+'</b><span>'+esc(y[1])+(TH.votes[y[0]]?' · rated '+TH.votes[y[0]]+'/5':'')+'</span></span><span class="rt">'+(seen?'<span class="seen">'+ICON.check+'</span>':y[2])+'</span></button></li>';}).join('')+
        '</ul></div>'+
        '<div class="panel"><div class="eyebrow" style="color:var(--acc)">Live Friday 9 PM ET</div><h3 style="margin-top:6px">Q&amp;A with the Block C directors</h3><p class="sub">Questions open now. Starts in <span class="mono" data-cd="2026-11-21T21:00:00-05:00">…</span></p><a class="btn btn-acc" href="#live">Ask a question</a></div>'+
        '<div class="panel"><h3>Watch here, chat there</h3><p class="sub" style="margin-bottom:10px">58 people are watching Midnight Reel right now.</p><div class="chat" style="max-height:180px">'+
        CHAT.slice(0,3).map(function(m){return '<div class="msg"><i class="av">'+m[0]+'</i><div>'+(m[3]?'<span class="host">Host</span>':'')+'<b>'+esc(m[1])+'</b>'+esc(m[2])+'</div></div>';}).join('')+'</div><a class="view-link" href="#live" style="padding-left:0">Open chat</a></div>'+
        '<p class="small">Trouble playing? <button class="view-link" data-a="report" style="padding:0">Report a playback problem</button></p>';
      $$('[data-cd]').forEach(function(n){n.textContent=fmtLeft(new Date(n.dataset.cd).getTime()-nowMs());});
    }
    function stop(){if(tick){clearInterval(tick);tick=null;}}
    function play(){
      if(TH.locked){toast('Buy a pass or enter a code to watch.');return;}
      TH.playing=!TH.playing; stop();
      if(TH.playing){tick=setInterval(function(){TH.t+=1.5;var d=rtSec(cur()[2]);if(TH.t>=d){TH.seen[cur()[0]]=1;next();return;}var bar=$('#player .scrub i');if(bar){bar.style.width=(TH.t/d*100)+'%';$('#player .crow span').textContent=fmtT(TH.t)+' / '+cur()[2];var cc=$('#player .cc');if(cc) cc.textContent=CAPS[Math.floor(TH.t/6)%CAPS.length];if(TH.cc&&!cc) draw();}},250);}
      draw();
    }
    function next(){TH.seen[cur()[0]]=TH.seen[cur()[0]]||(TH.t>30?1:0);TH.idx=(TH.idx+1)%8;TH.t=0;draw();if(TH.playing){toast('Up next: <b>'+esc(cur()[0])+'</b>. Rate the last film any time from the list.');}}
    ACTIONS.thplay=play;
    ACTIONS.thnext=function(){next();};
    ACTIONS.thpick=function(v){TH.idx=+v;TH.t=0;draw();};
    ACTIONS.thblock=function(v){TH.block=v;TH.idx=0;TH.t=0;draw();};
    ACTIONS.thcc=function(){TH.cc=!TH.cc;draw();};
    ACTIONS.thfull=function(){var p=$('#player');if(p&&p.requestFullscreen){p.requestFullscreen().catch(function(){toast('Full screen isn\'t available in this preview.');});}};
    ACTIONS.thseek=function(v,el,e){var r=el.getBoundingClientRect();TH.t=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*rtSec(cur()[2]);draw();};
    ACTIONS.thvote=function(v){TH.votes[cur()[0]]=+v;draw();toast('Rated <b>'+esc(cur()[0])+'</b> '+v+' of 5.');};
    ACTIONS.code=function(){openDrawer('<div class="dh"><h2>Enter a code</h2><button class="btn btn-ghost" data-close>Close</button></div><p class="small">Codes come with gifted passes, press screeners and jury access.</p><div class="field"><label for="codeIn">Pass or screener code</label><input id="codeIn" placeholder="MR-XXXX"></div><button class="btn btn-gold" data-a="codego">Unlock</button>');};
    ACTIONS.codego=function(){closeDrawer();TH.locked=false;var s=$('[data-sw="lock"]');if(s) s.setAttribute('aria-checked','false');draw();toast('Code accepted. The room is open on this device.');};
    ACTIONS.report=function(){toast('Opens a short form that goes to the festival team with your device and the film\'s timecode.');};
    ACTIONS.sw=function(id,on){if(id==='lock'){TH.locked=on;TH.playing=false;stop();draw();}};
    draw();
    CLEANUP.push(stop);
  }
};
ACTIONS.setblock=function(v){TH.block=v;TH.idx=0;TH.t=0;go('theater');};
ACTIONS.notify=function(v){toast('We\'ll email you when <b>'+esc(F[v].name)+'</b> opens. Notices also show in your portal.');};

/* ===== Passes and tickets ===== */
var MY_PASSES=[{fest:'midnight',name:'Festival pass',code:'MR-4821',paid:'$10 (member price)',when:'Bought Nov 14'}];
ROUTES.passes = {
  title:function(){return 'Passes';},
  render:function(){
    var fs=F.midnight;
    return '<div class="'+fs.cls+'" style="--acc:'+fs.color+'"><div class="wrap page">'+
      '<div class="ph"><div><div class="eyebrow">Passes and tickets</div><h1>Get into the room</h1><p>Passes are per festival. A season pass covers every Collective festival through August 2027. Members of the Collective get member prices when signed in.</p></div>'+
      '<div class="fest-switch"><span class="chip" aria-pressed="true" style="--c:'+fs.color+'"><i></i>Midnight Reel</span><span class="chip" style="--c:#2EC4B6;opacity:.55" title="Not screening yet"><i></i>Brooklyn · Feb</span><span class="chip" style="--c:#86AEE0;opacity:.55"><i></i>Hudson · Mar</span></div></div>'+
      '<div class="passes">'+PASSES.midnight.map(function(p){return '<article class="pass'+(p.best?' best':'')+'">'+(p.best?'<span class="ribbon">Most people pick</span>':'')+
        '<h3>'+p.name+'</h3><div class="price">'+money(p.price)+' <small>'+p.per+'</small></div><ul>'+p.items.map(function(i){return '<li>'+esc(i)+'</li>';}).join('')+'</ul>'+
        '<button class="btn '+(p.best?'btn-acc':'btn-ghost')+'" data-a="buy" data-v="'+p.id+'">'+(p.id==='forward'?'Gift a pass':'Choose')+'</button></article>';}).join('')+'</div>'+
      '<div class="two" style="margin-top:34px"><div><div class="sec-head" style="margin-bottom:14px"><div><div class="eyebrow">Your wallet</div><h2 style="font-size:32px">My passes</h2></div></div><div class="stack" id="wallet"></div></div>'+
      '<aside class="panel"><h3>Good to know</h3><ul class="list">'+
        '<li><div class="grow"><b>One device at a time</b><span>Start on your laptop, continue on your TV; the other stops.</span></div></li>'+
        '<li><div class="grow"><b>Refunds</b><span>Full refund before you press play. After that, the festival decides.</span></div></li>'+
        '<li><div class="grow"><b>Where you can watch</b><span>Each film sets its regions. Most Midnight Reel films are worldwide.</span></div></li>'+
        '<li><div class="grow"><b>Free tickets</b><span>Filmmakers in the lineup and jurors get passes automatically.</span></div></li></ul></aside></div>'+
      '</div></div>';
  },
  mount:function(){
    function wallet(){$('#wallet').innerHTML=MY_PASSES.map(function(p,i){var fs=F[p.fest];return '<div class="ticket"><div class="tk-main"><div class="eyebrow" style="color:var(--acc)">'+esc(fs.short)+' · '+esc(fs.dates)+'</div><h3 style="font-family:var(--f-display);font-weight:800;font-size:24px;text-transform:uppercase;margin-top:4px">'+esc(p.name)+'</h3>'+
      '<p class="small" style="margin:4px 0 12px">'+esc(p.paid)+' · '+esc(p.when)+'</p><div class="row"><a class="btn btn-acc" href="#theater">Open theater</a><button class="btn btn-ghost" data-a="giftfwd">Send to a friend</button></div></div>'+
      '<div class="tk-stub">'+qr(i+3)+'<div class="code">'+esc(p.code)+'</div></div></div>';}).join('');}
    wallet();
    var sel=null, step=1, member=true;
    function drawer(){
      var p=PASSES.midnight.filter(function(x){return x.id===sel;})[0];
      var price=p.price, disc=(member&&p.id==='fest')?5:0, total=price-disc;
      var steps='<div class="steps-mini"><span class="'+(step>=1?'on':'')+'">Pass</span><span class="'+(step>=2?'on':'')+'">Pay</span><span class="'+(step>=3?'on':'')+'">Done</span></div>';
      var body='';
      if(step===1) body='<div class="panel" style="padding:16px"><b>'+p.name+'</b> · Midnight Reel<p class="small" style="margin:4px 0 0">'+p.items.join(' · ')+'</p></div>'+
        (p.id==='forward'?'<div class="field"><label for="gname">Who should get it?</label><select id="gname"><option>Let the Collective pick a student filmmaker</option><option>Someone I choose (email)</option></select></div>':'')+
        '<div class="row" style="justify-content:space-between"><span>Signed in as an IFC member</span>'+sw(member,'member','')+'</div>'+
        '<div class="field"><label for="pcode">Code</label><input id="pcode" placeholder="Gift or discount code"></div>'+
        '<div class="sum"><span>'+p.name+'</span><span class="mono">'+money(price)+'</span>'+(disc?'<span>Member price</span><span class="mono">−'+money(disc)+'</span>':'')+'<span class="t">Total</span><span class="t mono">'+money(total)+'</span></div>'+
        '<button class="btn btn-gold" data-a="buystep" data-v="2">Continue to payment</button>';
      if(step===2) body='<div class="sum"><span>'+p.name+'</span><span class="mono">'+money(total)+'</span></div><div class="pay-box">Card, Apple Pay and Google Pay go here.<br>Handled by the payment provider; the site never sees card numbers.<br><b>Sketch only: no payment is taken.</b></div>'+
        '<button class="btn btn-gold" data-a="buystep" data-v="3">Pay '+money(total)+' (sample)</button><button class="btn btn-ghost" data-a="buystep" data-v="1">Back</button>';
      if(step===3) body='<div class="note"><b>You\'re in.</b> A receipt and your pass code go to your email and your portal.</div><div class="ticket"><div class="tk-main"><b>'+p.name+'</b><p class="small" style="margin:4px 0 0">Midnight Reel · until Nov 23</p></div><div class="tk-stub">'+qr(9)+'<div class="code">MR-5530</div></div></div>'+
        '<a class="btn btn-gold" href="#theater" data-close>Open theater</a>';
      openDrawer('<div class="dh"><h2>Checkout</h2><button class="btn btn-ghost" data-close>Close</button></div>'+steps+body);
    }
    ACTIONS.buy=function(v){sel=v;step=1;drawer();};
    ACTIONS.buystep=function(v){step=+v;if(step===3){var p=PASSES.midnight.filter(function(x){return x.id===sel;})[0];MY_PASSES.push({fest:'midnight',name:p.name,code:'MR-5530',paid:'Sample purchase',when:'Just now'});wallet();}drawer();};
    ACTIONS.giftfwd=function(){toast('Passes can be moved to a friend once, before anyone presses play.');};
    ACTIONS.sw=function(id,on){if(id==='member'){member=on;drawer();}};
  }
};

/* ===== Rough cut screenings ===== */
var RCN={notes:[{tc:'00:41:10',k:'Pacing',t:'The trial prep montage could lose a minute.'}],rsvp:{}};
ROUTES.roughcuts = {
  title:function(){return 'Rough cuts';},
  render:function(){
    return '<div class="wrap page"><div class="ph"><div><div class="eyebrow">Works in progress</div><h1>Rough cut screenings</h1><p>Watch an unfinished cut with the filmmaker in the room, then give notes they asked for. Private screenings, no downloads, notes go only to the filmmaker.</p></div>'+
      '<button class="btn btn-gold" data-a="book">Screen your rough cut</button></div>'+
      '<ul class="rc-list">'+RC.map(function(r){var left=r.seats-r.taken-(RCN.rsvp[r.id]?1:0);return '<li><div class="rc-date"><span>'+r.m+'</span><b>'+r.d+'</b><span>'+r.dow+'</span></div>'+
        '<div class="rc-info"><h3>'+esc(r.title)+'</h3><p>'+esc(r.who)+' · '+esc(r.kind)+' · '+esc(r.cut)+' · '+r.rt+' · '+r.time+'</p><div class="rc-tags"><span class="cut">Rough cut</span>'+r.tags.map(function(t){return '<span>'+esc(t)+'</span>';}).join('')+'<span>'+left+' seats left</span></div></div>'+
        '<div class="actions"><button class="btn '+(RCN.rsvp[r.id]?'btn-ghost':'btn-gold')+'" data-a="rsvp" data-v="'+r.id+'">'+(RCN.rsvp[r.id]?'Going ✓':'RSVP')+'</button><a class="btn btn-ghost" href="#roughcut-'+r.id+'">Room and notes</a></div></li>';}).join('')+'</ul>'+
      '<div class="three" style="margin-top:28px"><div class="panel"><h3>Members free</h3><p class="sub" style="margin:0">Collective members watch free. Season pass holders too. Some rooms are open to everyone.</p></div><div class="panel"><h3>Notes, not reviews</h3><p class="sub" style="margin:0">The filmmaker lists what they want to know. Notes are timestamped and private.</p></div><div class="panel"><h3>No spoilers out</h3><p class="sub" style="margin:0">Watermarked stream, chat stays in the room, and the cut disappears after the session.</p></div></div></div>';
  }
};
ROUTES.roughcut = {
  title:function(id){return 'Rough cut room';},
  render:function(id){
    var r=RC.filter(function(x){return x.id===id;})[0]||RC[0];
    return '<div class="wrap page"><div class="crumbs"><a href="#roughcuts">Rough cut screenings</a><span>/</span><span>'+esc(r.title)+'</span></div>'+
      '<div class="ph"><div><div class="eyebrow">'+r.dow+' '+r.m+' '+r.d+' · '+r.time+' · '+esc(r.cut)+'</div><h1>'+esc(r.title)+'</h1><p>'+esc(r.who)+' · '+esc(r.kind)+' · '+r.rt+'. The room opens 15 minutes before; the filmmaker joins live for 30 minutes after.</p></div>'+
      '<button class="btn '+(RCN.rsvp[r.id]?'btn-ghost':'btn-gold')+'" data-a="rsvp" data-v="'+r.id+'">'+(RCN.rsvp[r.id]?'Going ✓':'RSVP · '+(r.seats-r.taken)+' seats left')+'</button></div>'+
      '<div class="two"><div class="stack"><div class="player poster b-midnight" style="--acc:var(--gold)"><div class="still art" style="filter:grayscale(.85) brightness(.6)"></div><div class="wm">ROUGH CUT · not final · seat 29</div>'+
        '<div class="ttl"><small>Opens Dec '+r.d+' at '+r.time+'</small><b style="font-style:normal;font-family:var(--f-display);text-transform:uppercase">'+esc(r.title)+'</b></div>'+
        '<div class="gate" style="background:rgba(5,4,3,.55)"><div><div class="lbl">Room opens in</div><div class="mono" style="font-size:32px;color:var(--gold)" data-cd="2026-12-'+r.d+'T19:15:00-05:00">…</div></div></div></div>'+
        '<div class="panel"><h3>What '+esc(r.who.replace('Sample director','the director'))+' wants to know</h3><ol style="margin:10px 0 0;padding-left:20px">'+r.asks.map(function(a){return '<li style="margin-bottom:6px">'+esc(a)+'</li>';}).join('')+'</ol></div></div>'+
      '<aside class="panel"><h3>Your notes</h3><p class="sub">Only the filmmaker sees these. Timecode fills in from where you paused.</p>'+
        '<div class="grid2"><div class="field"><label for="ntc">Timecode</label><input id="ntc" value="00:52:30" class="mono"></div><div class="field"><label for="nk">About</label><select id="nk"><option>Story</option><option>Pacing</option><option>Performance</option><option>Sound</option><option>Picture</option></select></div></div>'+
        '<div class="field" style="margin-top:10px"><label for="nt">Note</label><textarea id="nt" placeholder="What did you feel here?"></textarea></div>'+
        '<div class="row" style="justify-content:space-between;margin-top:10px">'+sw(false,'anon','<span class="small">Send without my name</span>')+'<button class="btn btn-gold" data-a="addnote">Add note</button></div>'+
        '<ul class="list" id="noteList" style="margin-top:12px"></ul></aside></div></div>';
  },
  mount:function(){
    function list(){$('#noteList').innerHTML=RCN.notes.map(function(n){return '<li><span class="mono" style="color:var(--gold);font-size:12px">'+n.tc+'</span><div class="grow"><b style="font-size:13px">'+n.k+'</b><span>'+esc(n.t)+'</span></div></li>';}).join('');}
    list();
    ACTIONS.addnote=function(){var t=$('#nt').value.trim();if(!t){toast('Write a note first.');return;}RCN.notes.unshift({tc:$('#ntc').value,k:$('#nk').value,t:t});$('#nt').value='';list();toast('Note saved. It goes to the filmmaker after the session.');};
  }
};
ACTIONS.rsvp=function(v){RCN.rsvp[v]=!RCN.rsvp[v];route();toast(RCN.rsvp[v]?'You\'re on the list. A calendar invite and the room link come by email.':'RSVP cancelled.');};
ACTIONS.book=function(){openDrawer('<div class="dh"><h2>Screen your cut</h2><button class="btn btn-ghost" data-close>Close</button></div><p class="small">Pick a Wednesday, tell us where the cut is, and list what you want to learn. The Collective confirms within a week.</p>'+
  '<div class="field"><label for="bk1">Project</label><select id="bk1"><option>Untitled Ferry Project (from your portal)</option><option>Start a new project</option></select></div>'+
  '<div class="grid2"><div class="field"><label for="bk2">Cut</label><select id="bk2"><option>First assembly</option><option>Rough cut</option><option>Fine cut</option></select></div><div class="field"><label for="bk3">Runtime</label><input id="bk3" value="22 min"></div></div>'+
  '<div class="field"><label for="bk4">Date</label><select id="bk4"><option>Wed Jan 7</option><option>Wed Jan 14</option><option>Wed Jan 21</option></select></div>'+
  '<div class="field"><label for="bk5">Who can watch</label><select id="bk5"><option>Collective members</option><option>Only people I invite</option><option>Anyone with a pass</option></select></div>'+
  '<div class="field"><label for="bk6">Questions for the audience</label><textarea id="bk6">Is the ending clear?&#10;Where did you check out?</textarea></div>'+
  '<button class="btn btn-gold" data-a="booked">Request a date</button>');};
ACTIONS.booked=function(){closeDrawer();toast('Request sent. You\'ll hear back in your portal notices.');};
