/* ===== Judging portal ===== */
var JG={sel:0,scores:{},rec:{},notes:{},fb:{},flags:{}};
ROUTES.judging = {
  title:function(){return 'Judging portal';},
  render:function(){
    var fs=F.brooklyn, done=JQUEUE.filter(function(q){return q.st==='done';}).length;
    return '<div class="'+fs.cls+'" style="--acc:var(--gold)"><div class="wrap page">'+
      '<div class="ph"><div><div class="eyebrow">Judging portal · juror view</div><h1>Brooklyn Micro-Budget</h1><p>You\'re judging round one as <b>Dana Ortiz</b>. The festival set the scorecard. Scores are private: filmmakers never see them, and other jurors don\'t see yours until the round closes.</p></div>'+
      '<div class="kpi" style="min-width:220px"><div class="k">Your progress · round 1</div><div class="v">'+done+' / '+JQUEUE.length+'</div><div class="bar-track" style="margin-top:8px"><i style="width:'+(done/JQUEUE.length*100)+'%"></i></div><div class="d" style="margin-top:6px">Round closes Jan 12 · <span data-cd="2027-01-12T23:59:00-05:00">…</span></div></div></div>'+
      '<div class="dash dash-j"><aside class="panel" style="padding:12px"><div class="row" style="justify-content:space-between;padding:4px 6px 8px"><span class="lbl">Assigned to you</span><span class="tag violet">Blind judging</span></div><ul class="jq" id="jq"></ul></aside>'+
      '<div class="stack" id="jmain"></div></div></div></div>';
  },
  mount:function(){
    function q(){return JQUEUE[JG.sel];}
    function stTag(x){return x.st==='done'?'<span class="tag green">Scored '+x.score.toFixed(1)+'</span>':x.st==='progress'?'<span class="tag gold">In progress</span>':'<span class="tag">New</span>';}
    function weighted(){var s=JG.scores[JG.sel]||{};var tot=0,w=0;CRIT.forEach(function(c,i){if(s[i]!=null){tot+=s[i]*c[2];w+=c[2];}});return w?tot/w:null;}
    function queue(){$('#jq').innerHTML=JQUEUE.map(function(x,i){return '<li class="'+(i===JG.sel?'on':'')+'"><button data-a="jpick" data-v="'+i+'"><span style="min-width:0"><b>'+esc(x.t)+'</b><span>'+esc(x.cat)+' · '+x.rt+'</span></span>'+stTag(x)+'</button></li>';}).join('');}
    function main(){
      var x=q(), s=JG.scores[JG.sel]||(x.st==='done'?{0:Math.round(x.score),1:Math.round(x.score),2:Math.round(x.score),3:Math.round(x.score),4:Math.round(x.score)}:{0:7,1:6});
      JG.scores[JG.sel]=s;
      var w=weighted(), rec=JG.rec[JG.sel]||'', fl=JG.flags[JG.sel]||{};
      $('#jmain').innerHTML=
        '<div class="two two-even"><div class="mini-player poster b-brooklyn"><div class="art"></div><div class="wm" style="position:absolute;font-family:var(--f-mono);font-size:11px;color:rgba(255,255,255,.3);left:30%;top:40%">JUROR DO · screener</div><button class="bigplay" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:62px;height:62px;border-radius:50%;border:2px solid rgba(255,255,255,.8);background:rgba(0,0,0,.45);color:#fff;display:grid;place-items:center" data-a="jplay" aria-label="Play screener">'+ICON.play+'</button><span class="lab">Screener · '+x.rt+' · password handled for you</span></div>'+
        '<div class="panel"><div class="lbl">'+esc(x.cat)+'</div><h3 style="font-size:28px;margin-top:4px">'+esc(x.t)+'</h3><p class="small" style="margin:8px 0">'+esc(x.log)+'</p><dl class="meta"><dt>Runtime</dt><dd>'+x.rt+'</dd><dt>Budget</dt><dd>'+x.bud+' (declared)</dd><dt>Filmmaker</dt><dd>Hidden for blind judging</dd></dl>'+
        '<div class="row" style="margin-top:12px"><button class="btn btn-ghost" data-a="jdocs">Press kit and stills</button></div></div></div>'+
        '<div class="panel"><div class="row" style="justify-content:space-between"><div><h3>Scorecard</h3><p class="sub" style="margin-bottom:4px">Brooklyn\'s criteria and weights. 1 is weak, 10 is exceptional.</p></div><span class="lock">'+ICON.lock+' Private score</span></div>'+
        CRIT.map(function(c,i){var v=s[i]!=null?s[i]:'';return '<div class="crit"><div><b>'+c[0]+' <span class="mono" style="color:var(--muted);font-size:11px">'+c[2]+'%</span></b><span>'+c[1]+'</span></div><input type="range" min="1" max="10" step="1" value="'+(v||5)+'" data-crit="'+i+'" aria-label="'+c[0]+'" id="crit'+i+'"><output id="out'+i+'">'+(v===''?'–':v)+'</output></div>';}).join('')+
        '<div class="total"><div><div class="lbl">Weighted score</div><div class="small">Rounded to one decimal</div></div><div class="v" id="wv">'+(w==null?'–':w.toFixed(1))+'</div></div></div>'+
        '<div class="panel"><div class="lbl" style="margin-bottom:8px">Recommendation</div><div class="seg" role="group">'+['Advance','Maybe','Pass'].map(function(r){return '<button data-a="jrec" data-v="'+r+'" aria-pressed="'+(rec===r)+'">'+r+'</button>';}).join('')+'</div>'+
        '<div class="grid2" style="margin-top:16px"><div class="field"><label for="jn">Private notes · festival team only</label><textarea id="jn" placeholder="For the programmers. Never shared.">'+esc(JG.notes[JG.sel]||'')+'</textarea></div>'+
        '<div class="field"><label for="jf">Feedback to the filmmaker</label><textarea id="jf" placeholder="Kind, specific, useful.">'+esc(JG.fb[JG.sel]||'')+'</textarea><span class="small">Brooklyn shares written feedback after selections, without your name. Scores never go out.</span></div></div>'+
        '<div class="lbl" style="margin:16px 0 8px">Flag for the festival</div><div class="flags">'+['Conflict of interest','Playback problem','Rules question','Content warning needed'].map(function(t){return '<button data-a="jflag" data-v="'+t+'" aria-pressed="'+(!!fl[t])+'">'+t+'</button>';}).join('')+'</div>'+
        '<div class="row" style="justify-content:flex-end;margin-top:18px;border-top:1px solid var(--line);padding-top:14px"><button class="btn btn-ghost" data-a="jsave">Save draft</button><button class="btn btn-gold" data-a="jsubmit">Submit score and next</button></div></div>';
      $$('[data-crit]').forEach(function(r){r.addEventListener('input',function(){s[r.dataset.crit]=+r.value;$('#out'+r.dataset.crit).textContent=r.value;var w2=weighted();$('#wv').textContent=w2==null?'–':w2.toFixed(1);});});
      $('#jn').addEventListener('input',function(e){JG.notes[JG.sel]=e.target.value;});
      $('#jf').addEventListener('input',function(e){JG.fb[JG.sel]=e.target.value;});
      $$('[data-cd]').forEach(function(n){n.textContent=fmtLeft(new Date(n.dataset.cd).getTime()-nowMs());});
    }
    ACTIONS.jpick=function(v){JG.sel=+v;queue();main();};
    ACTIONS.jrec=function(v){JG.rec[JG.sel]=v;main();};
    ACTIONS.jflag=function(v){var fl=JG.flags[JG.sel]=JG.flags[JG.sel]||{};fl[v]=!fl[v];main();if(fl[v]&&v==='Conflict of interest') toast('The festival will reassign this film. You won\'t score it.');};
    ACTIONS.jplay=function(){toast('Plays the screener here, watermarked with your juror code.');};
    ACTIONS.jdocs=function(){toast('Opens the press kit, poster and stills the filmmaker added in the portal.');};
    ACTIONS.jsave=function(){if(q().st==='new') q().st='progress';queue();toast('Draft saved.');};
    ACTIONS.jsubmit=function(){var w=weighted();if(w==null){toast('Score every criterion first.');return;}if(!JG.rec[JG.sel]){toast('Pick a recommendation first.');return;}
      var x=q();x.st='done';x.score=w;var nx=JQUEUE.findIndex(function(y){return y.st!=='done';});toast('Score submitted for <b>'+esc(x.t)+'</b>.');if(nx>=0) JG.sel=nx;route();};
    queue();main();
  }
};

/* ===== Awards ===== */
var AW={fest:'all',year:'2026',lauMode:'gold',lauIdx:0};
ROUTES.awards = {
  title:function(){return 'Awards';},
  render:function(){
    return '<div class="wrap page"><div class="ph"><div><div class="eyebrow">Awards · jury, audience and laurels</div><h1>Awards</h1><p>Jury winners for every Collective festival, the Audience Award while voting is open, and laurels winners can download. Classic IFC laurel: gold for wins and selections, silver for runner-up, bronze for honorable mention, the crest for each festival\'s top prize.</p></div></div>'+
      '<div class="panel b-midnight" style="--acc:#E5383B;margin-bottom:28px;border-color:rgba(229,56,59,.4)"><div class="two two-even"><div><div class="eyebrow" style="color:var(--acc)"><span class="live" style="font-size:inherit"><i></i>Voting open</span></div><h3 style="font-size:30px;margin-top:8px">Midnight Reel Audience Award</h3>'+
        '<p class="sub">Rate films in the theater after you watch them. Standings stay hidden until voting closes, so early votes don\'t steer later ones.</p>'+
        '<div class="kpis" style="grid-template-columns:repeat(2,1fr);margin:0 0 14px"><div class="kpi"><div class="k">Ratings so far</div><div class="v">1,284</div></div><div class="kpi"><div class="k">Closes in</div><div class="v mono" style="font-size:24px" data-cd="'+F.midnight.closes+'">…</div></div></div>'+
        '<a class="btn btn-acc" href="#theater">Watch and rate</a></div>'+
        '<div><div class="lbl" style="margin-bottom:6px">Your ratings</div><div id="myVotes"></div></div></div></div>'+
      '<div class="sec-head"><div><div class="eyebrow">Jury awards</div><h2>Winners</h2></div><div class="filters">'+
        [['all','All festivals'],['midnight','Midnight Reel'],['brooklyn','Brooklyn'],['hudson','Hudson Docs']].map(function(x){return '<button class="chip" data-a="awf" data-v="'+x[0]+'" aria-pressed="'+(AW.fest===x[0])+'">'+x[1]+'</button>';}).join('')+
        '<span style="width:10px"></span>'+['2026','2025'].map(function(y){return '<button class="chip" data-a="awy" data-v="'+y+'" aria-pressed="'+(AW.year===y)+'">'+y+'</button>';}).join('')+'</div></div>'+
      '<div class="win-grid" id="winGrid"></div>'+
      '<div class="sec-head" style="margin-top:44px"><div><div class="eyebrow">For winners</div><h2>Your laurel</h2></div><span class="small">Signed in as Rosa Vellani · 2 laurels</span></div>'+
      '<div class="two"><div class="stack"><div class="lau-big" id="lauBig"></div><div class="row"><div class="seg">'+
        '<button data-a="laum" data-v="gold" aria-pressed="true">Gold on black</button><button data-a="laum" data-v="black" aria-pressed="false">Black for print</button></div>'+
        '<div class="seg"><button data-a="laui" data-v="0" aria-pressed="true">Static Lullaby</button><button data-a="laui" data-v="1" aria-pressed="false">Paper Kites</button></div></div></div>'+
      '<aside class="stack"><div class="panel"><h3>Download</h3><p class="sub">Files for posters, trailers and your site. Use the laurel as given; don\'t recolor or redraw it.</p><ul class="list">'+
        [['PNG, transparent','3000 px wide'],['SVG','Any size, for print'],['Trailer end card','1920 × 1080, 5 sec'],['Certificate','PDF, signed by the jury']].map(function(d){return '<li><div class="grow"><b>'+d[0]+'</b><span>'+d[1]+'</span></div><button class="btn btn-ghost" data-a="dl" data-v="'+d[0]+'">Get</button></li>';}).join('')+'</ul></div>'+
      '<div class="cert"><div class="k">INDIE FILM COLLECTIVE</div><h4>Best Short</h4><p>awarded to</p><h4 style="font-size:22px">Static Lullaby</h4><p>Rosa Vellani · Midnight Reel Horror Shorts 2026</p><p style="font-size:11px;margin-top:12px">Jury: Nadia Volkov · Ray Booker · Emma Cole</p></div></aside></div></div>';
  },
  mount:function(){
    function grid(){
      var ws=WINS.filter(function(w){return w.year===AW.year&&(AW.fest==='all'||w.fest===AW.fest);});
      $('#winGrid').innerHTML=ws.length?ws.map(function(w){return '<article class="award">'+laurel(w)+'<div class="film">'+esc(w.film)+'</div><div class="dir">'+esc(w.dir)+' · '+esc(w.cat)+'</div></article>';}).join(''):'<div class="empty" style="grid-column:1/-1">No winners for this festival in '+AW.year+' yet.</div>';
    }
    function lau(){var w=[WINS[0],WINS[8]][AW.lauIdx];var b=$('#lauBig');b.classList.toggle('light',AW.lauMode==='black');b.innerHTML=laurel(w,AW.lauMode);}
    function votes(){var ks=Object.keys(TH.votes);$('#myVotes').innerHTML=ks.length?'<ul class="list">'+ks.map(function(k){return '<li><div class="grow"><b>'+esc(k)+'</b></div><span class="mono" style="color:var(--acc)">'+TH.votes[k]+' / 5</span></li>';}).join('')+'</ul>':'<div class="empty" style="padding:18px">No ratings yet. Rate a film in the theater and it shows here.</div>';}
    grid();lau();votes();
    ACTIONS.awf=function(v,el){AW.fest=v;$$('[data-a="awf"]').forEach(function(b){b.setAttribute('aria-pressed',b===el);});grid();};
    ACTIONS.awy=function(v,el){AW.year=v;$$('[data-a="awy"]').forEach(function(b){b.setAttribute('aria-pressed',b===el);});grid();};
    ACTIONS.laum=function(v,el){AW.lauMode=v;$$('[data-a="laum"]').forEach(function(b){b.setAttribute('aria-pressed',b===el);});lau();};
    ACTIONS.laui=function(v,el){AW.lauIdx=+v;$$('[data-a="laui"]').forEach(function(b){b.setAttribute('aria-pressed',b===el);});lau();};
    ACTIONS.dl=function(v){toast('On the live site this downloads the '+esc(v)+'. Downloads are switched off in the preview.');};
  }
};

/* ===== Live Q&A ===== */
var LV={phase:'live',tab:'q',mod:false,mine:{},qs:QS.map(function(q){return {q:q.q,by:q.by,up:q.up,st:'open'};}),chat:CHAT.slice(),rx:{Applause:212,Scream:96,Chills:58}};
ROUTES.live = {
  title:function(){return 'Live Q&A';},
  render:function(){
    var fs=F.midnight;
    return '<div class="'+fs.cls+'" style="--acc:'+fs.color+'"><div class="wrap page">'+
      '<div class="ph"><div><div class="eyebrow" style="color:var(--acc)">Midnight Reel · Live Q&amp;A and chat</div><h1>Block C directors</h1><p>Friday Nov 21, 9 PM ET. Moderated by the Collective. Ask now, vote questions up, and the moderator brings the top ones to the panel.</p></div>'+
      '<div class="row"><span class="small">Preview as</span><div class="seg">'+[['before','Before'],['live','Live'],['replay','Replay']].map(function(p){return '<button data-a="lvphase" data-v="'+p[0]+'" aria-pressed="'+(LV.phase===p[0])+'">'+p[1]+'</button>';}).join('')+'</div>'+sw(LV.mod,'mod','<span class="small">Moderator view</span>')+'</div></div>'+
      '<div class="two"><div class="stack"><div id="stage"></div><div class="row" style="justify-content:space-between"><div class="reacts" id="reacts"></div><span class="small">Captions on · Q&amp;A recorded for pass holders</span></div>'+
      '<div class="panel"><h3>On the panel</h3><div class="jury" style="margin-top:12px">'+[['RV','Rosa Vellani','Static Lullaby'],['BB','Sample director BB','Scream Queen'],['CC','Sample director CC','Babysitter Rules'],['IFC','Joseph Eulo','Moderator, the Collective']].map(function(p){return '<div class="juror"><i class="av">'+p[0]+'</i><div><b>'+p[1]+'</b><span>'+p[2]+'</span></div></div>';}).join('')+'</div></div></div>'+
      '<aside class="panel" style="padding:16px"><div class="tabs" role="tablist" style="margin-bottom:6px"><button role="tab" data-a="lvtab" data-v="q" aria-selected="'+(LV.tab==='q')+'">Questions</button><button role="tab" data-a="lvtab" data-v="c" aria-selected="'+(LV.tab==='c')+'">Chat</button></div><div id="lvside"></div></aside></div></div></div>';
  },
  mount:function(){
    function stage(){
      var tiles=[['RV','Rosa Vellani',1,1],['BB','Sample director BB',0,1],['CC','Sample director CC',0,0],['IFC','Moderator',0,1]];
      var pre='';
      if(LV.phase==='before') pre='<div class="pre"><div><div class="lbl">Starts in</div><div class="tc" data-cd="2026-11-21T21:00:00-05:00">…</div><p class="small" style="margin:10px 0 14px">Questions are open now. Pass holders get a reminder 15 minutes before.</p><button class="btn btn-acc" data-a="remind">Remind me</button></div></div>';
      if(LV.phase==='replay') pre='<div class="pre" style="background:rgba(5,4,3,.55)"><div><button class="bigplay" style="position:static;transform:none;width:70px;height:70px;border-radius:50%;border:2px solid #fff;background:rgba(0,0,0,.4);color:#fff;display:grid;place-items:center;margin:0 auto 10px" data-a="lvreplay">'+ICON.play+'</button><div class="small">Replay · 47 min · chapters for every question</div></div></div>';
      $('#stage').innerHTML='<div class="stage">'+(LV.phase==='live'?'<span class="badge state now"><i></i>Live · 312 watching</span>':'')+
        tiles.map(function(t){return '<div class="tile'+(t[2]&&LV.phase==='live'?' speaking':'')+'"><i class="av">'+t[0]+'</i><span class="nm">'+t[1]+'</span><span class="mic">'+(t[3]?ICON.mic:ICON.micoff)+'</span></div>';}).join('')+pre+'</div>';
      $('#reacts').innerHTML=Object.keys(LV.rx).map(function(k){return '<button data-a="react" data-v="'+k+'">'+k+'<b>'+LV.rx[k]+'</b></button>';}).join('');
      $$('[data-cd]').forEach(function(n){n.textContent=fmtLeft(new Date(n.dataset.cd).getTime()-nowMs());});
    }
    function side(){
      if(LV.tab==='q'){
        var qs=LV.qs.filter(function(q){return LV.mod||q.st!=='hidden';}).sort(function(a,b){var o={live:0,open:1,answered:2,hidden:3};return (o[a.st]-o[b.st])||(b.up-a.up);});
        $('#lvside').innerHTML='<p class="small" style="margin:4px 0 6px">'+(LV.mod?'You see every question, including hidden ones. Mark one Live to put it on screen.':'Top questions rise. The moderator picks from the top.')+'</p>'+
          qs.map(function(q){var i=LV.qs.indexOf(q);return '<div class="qa-q'+(q.st==='answered'?' answered':'')+'"><button class="up" data-a="upvote" data-v="'+i+'" aria-pressed="'+(!!LV.mine[i])+'" aria-label="Vote up">'+ICON.up+q.up+'</button><div><p>'+esc(q.q)+'</p><div class="by">'+esc(q.by)+(q.st==='live'?' <span class="tag red">On screen now</span>':'')+(q.st==='answered'?' <span class="tag">Answered</span>':'')+(q.st==='hidden'?' <span class="tag">Hidden</span>':'')+'</div>'+
          (LV.mod?'<div class="mod-btns"><button data-a="qst" data-v="'+i+':live">Live</button><button data-a="qst" data-v="'+i+':answered">Answered</button><button data-a="qst" data-v="'+i+':'+(q.st==='hidden'?'open':'hidden')+'">'+(q.st==='hidden'?'Show':'Hide')+'</button></div>':'')+'</div></div>';}).join('')+
          '<div class="composer"><input class="inp" id="qin" placeholder="Ask the directors a question" maxlength="200"><button class="btn btn-acc" data-a="ask">Ask</button></div>';
      } else {
        $('#lvside').innerHTML='<div class="chat" id="chatBox">'+LV.chat.map(function(m){return '<div class="msg"><i class="av">'+m[0]+'</i><div>'+(m[3]?'<span class="host">Host</span>':'')+'<b>'+esc(m[1])+'</b>'+esc(m[2])+'</div></div>';}).join('')+'</div>'+
          '<div class="composer"><input class="inp" id="cin" placeholder="Say something to the room"><button class="btn btn-acc" data-a="say">Send</button></div><p class="small">Be kind. The filmmakers read this. '+(LV.mod?'<b>Slow mode:</b> one message every 10 sec.':'')+'</p>';
        var cb=$('#chatBox');cb.scrollTop=cb.scrollHeight;
      }
      var inp=$('#qin')||$('#cin');if(inp) inp.addEventListener('keydown',function(e){if(e.key==='Enter'){ACTIONS[LV.tab==='q'?'ask':'say']();}});
    }
    ACTIONS.lvphase=function(v,el){LV.phase=v;$$('[data-a="lvphase"]').forEach(function(b){b.setAttribute('aria-pressed',b===el);});stage();};
    ACTIONS.lvtab=function(v,el){LV.tab=v;$$('[data-a="lvtab"]').forEach(function(b){b.setAttribute('aria-selected',b===el);});side();};
    ACTIONS.upvote=function(v){var q=LV.qs[+v];LV.mine[v]=!LV.mine[v];q.up+=LV.mine[v]?1:-1;side();};
    ACTIONS.qst=function(v){var p=v.split(':');if(p[1]==='live') LV.qs.forEach(function(q){if(q.st==='live') q.st='answered';});LV.qs[+p[0]].st=p[1];side();};
    ACTIONS.ask=function(){var i=$('#qin');var t=i.value.trim();if(!t) return;LV.qs.push({q:t,by:'You',up:1,st:'open'});LV.mine[LV.qs.length-1]=1;side();toast('Question posted. Others can vote it up.');};
    ACTIONS.say=function(){var i=$('#cin');var t=i.value.trim();if(!t) return;LV.chat.push(['JE','You',t]);side();};
    ACTIONS.react=function(v){LV.rx[v]++;stage();};
    ACTIONS.remind=function(){toast('Reminder set for 8:45 PM ET Friday.');};
    ACTIONS.lvreplay=function(){toast('Plays the recording with a chapter for each question.');};
    ACTIONS.sw=function(id,on){if(id==='mod'){LV.mod=on;side();}};
    stage();side();
    var live=setInterval(function(){if(LV.phase!=='live') return;var lines=[['SW','Sam W.','the sound design on Red Lake though'],['KD','Kai D.','Rosa is so calm about this lol'],['MT','Marcus T.','ask about the radio set!'],['AN','Ana N.','first time watching an IFC fest, this rules']];LV.chat.push(lines[Math.floor(Math.random()*lines.length)]);if(LV.tab==='c') side();},6000);
    CLEANUP.push(function(){clearInterval(live);});
  }
};

/* ===== Festival dashboard ===== */
var DB={fest:'brooklyn',tab:'overview',isNew:false,brand:{},crit:CRIT.map(function(c){return [c[0],c[2]];}),fbMode:{brooklyn:'after',hudson:'off',midnight:'after'},blind:true,perFilm:3,
  codes:[['IFCMEMBER10','10% off','Collective members',41,'No limit','Jan 5'],['STUDENT50','50% off','Students with school email',18,'200','Jan 5'],['BKFEEWAIVE','Full waiver','Hand-picked by the team',6,'25','Jan 5']],
  decisions:SUBS.map(function(s){return s[8];}),
  awards:[['Best of Fest','crest','Two Rooms, One Lamp'],['Best Micro Short','gold',''],['Best Phone-Shot','gold',''],['Runner-up','silver',''],['Honorable Mention','bronze','']],published:false};
var MODS=[['page','Festival page','Public page in the festival\'s branding. Needed for everything else.',''],['submissions','Submissions','Call for entries, categories, fees, deadlines, waiver codes.','Needs Filmmaker Portal'],['portal','Filmmaker Portal','Filmmakers keep film details, poster, credits; track status.',''],['judging','Judging Portal','Juror accounts, your scorecard, private notes, flags.','Needs Submissions'],['theater','Theater','Locked screening room with blocks, captions, watermark.','Needs Passes, or set the festival to free'],['passes','Passes and Tickets','Pass types, member pricing, codes, checkout, wallet.',''],['live','Live Q&A and chat','Panel stage, voted questions, moderated chat, replays.',''],['awards','Awards','Jury awards, Audience Award voting, laurels, certificates.',''],['roughcuts','Rough Cut Screenings','Works-in-progress rooms with private notes.',''],['ffimport','FilmFreeway Import','Bring entries from a festival run on FilmFreeway: upload its CSV export, match columns, check duplicates. Organizers only.','Needs Submissions']];
ROUTES.dash = {
  title:function(){return 'Festival dashboard';},
  render:function(){
    var fs=F[DB.fest];
    return '<div class="'+fs.cls+'"><div class="wrap page">'+
      '<div class="ph"><div><div class="eyebrow">Festival dashboard · organizer view</div><h1>'+esc(DB.isNew?'New festival':fs.name)+'</h1><p>Each festival gets its own dashboard. The IFC black and gold shell stays the same everywhere; the festival\'s own branding lives inside it.</p></div>'+
      '<div class="field" style="min-width:240px"><label for="dfest">Festival</label><select id="dfest">'+FEST_ORDER.map(function(k){return '<option value="'+k+'"'+(k===DB.fest&&!DB.isNew?' selected':'')+'>'+esc(F[k].name)+'</option>';}).join('')+'<option value="new"'+(DB.isNew?' selected':'')+'>+ New festival</option></select></div></div>'+
      '<div class="dash"><nav class="dnav" aria-label="Dashboard">'+[['overview','Overview'],['modules','Modules'],['branding','Branding'],['subs','Submissions'],['judging','Judging setup'],['fees','Fees and codes'],['awards','Awards'],['ffimport','FilmFreeway import'],['team','Team']].map(function(t){return '<button data-a="dtab" data-v="'+t[0]+'" aria-current="'+(DB.tab===t[0])+'">'+t[1]+'</button>';}).join('')+'</nav>'+
      '<div id="dmain" style="min-width:0"></div></div></div></div>';
  },
  mount:function(arg){
    if(arg==='ff') DB.tab='ffimport';
    $('#dfest').addEventListener('change',function(e){var v=e.target.value;if(v==='new'){DB.isNew=true;DB.tab='modules';}else{DB.isNew=false;DB.fest=v;}route();});
    function fs(){return F[DB.fest];}
    function mods(){return DB.isNew?{}:fs().mods;}
    var V={};
    V.overview=function(){
      var x=fs();
      if(DB.isNew) return '<div class="empty">A new festival starts with every module off. Go to Modules to switch on what you need.</div>';
      var k=x.state==='now'?[['Passes sold','412','58 members · 31 gifted'],['Watching now','58','peak 214 on opening night'],['Avg. finish rate','81%','per film, all blocks'],['Audience ratings','1,284','closes Sun 11:59 PM']]:
            x.state==='open'?[['Submissions','142','+19 this week'],['Fees collected','$3,480','after waivers'],['Waivers used','23','of 25 BKFEEWAIVE'],['Judging','38%','Round 1 · 3 jurors per film']]:
            [['Mailing list','326','asked to be notified'],['Modules on','1 of 9','Festival page'],['Opens','Jan 2027',''],['Team','2','organizers']];
      return '<div class="kpis">'+k.map(function(i){return '<div class="kpi"><div class="k">'+i[0]+'</div><div class="v">'+i[1]+'</div><div class="d">'+i[2]+'</div></div>';}).join('')+'</div>'+
        '<div class="two"><div class="panel"><h3>Next up</h3><ul class="list" style="margin-top:8px">'+
        (x.state==='now'?[['Fri 9 PM ET','Live Q&A: Block C directors','3 panelists confirmed'],['Sun 11:59 PM','Room closes, voting closes','Theater locks automatically'],['Mon 7 PM','Reveal Audience Award','Publish from Awards']]:
         x.state==='open'?[['Dec 15','Early deadline','Fees go from $25 to $35'],['Jan 12','Judging round 1 closes','9 films still need a third juror'],['Jan 25','Announce selections','Feedback goes out the same day']]:
         [['Jan 2027','Open submissions','Switch on Submissions and Filmmaker Portal'],['Feb','Recruit jurors','Invite from Team']]).map(function(r){return '<li><span class="mono" style="color:var(--acc);font-size:12px;min-width:90px">'+r[0]+'</span><div class="grow"><b>'+r[1]+'</b><span>'+r[2]+'</span></div></li>';}).join('')+'</ul></div>'+
        '<div class="panel"><h3>Modules on</h3><p class="sub">'+Object.keys(x.mods).filter(function(m){return x.mods[m];}).length+' of '+MODS.length+'</p><div class="row">'+MODS.filter(function(m){return x.mods[m[0]];}).map(function(m){return '<span class="tag gold">'+m[1]+'</span>';}).join('')+'</div><button class="btn btn-ghost" data-a="dtab" data-v="modules" style="margin-top:14px">Manage modules</button></div></div>';
    };
    V.modules=function(){
      var m=mods();
      return '<div class="panel"><div class="row" style="justify-content:space-between"><div><h3>Modules</h3><p class="sub" style="margin-bottom:0">Every module has a switch. New festivals start with all of them off. Turning one off hides it from the public site but keeps its data.</p></div>'+(DB.isNew?'<span class="tag">New festival · all off</span>':'')+'</div>'+
        '<ul class="mods">'+MODS.map(function(x){return '<li><div><b>'+x[1]+'</b><span>'+x[2]+'</span>'+(x[3]?'<div class="dep">'+x[3]+'</div>':'')+'</div>'+sw(!!m[x[0]],'mod:'+x[0],'')+'</li>';}).join('')+'</ul></div>';
    };
    V.branding=function(){
      var x=fs(), b=DB.brand[DB.fest]||{color:x.color,font:x.font};
      var cols=['#E5383B','#2EC4B6','#86AEE0','#9BD15A','#FF7A3D','#C9B8FF','#F4EFE3'];
      return '<div class="two"><div class="panel"><h3>Festival brand kit</h3><p class="sub">Used on the festival page, its cards on Festival Home, the theater and emails. The IFC header, footer and "Presented by" strip stay fixed.</p>'+
        '<div class="field"><label>Accent color</label><div class="swatches">'+cols.map(function(c){return '<button data-a="bcol" data-v="'+c+'" style="--c:'+c+'" aria-pressed="'+(b.color===c)+'" aria-label="'+c+'"></button>';}).join('')+'</div></div>'+
        '<div class="grid2" style="margin-top:14px"><div class="field"><label for="bfont">Display type</label><select id="bfont">'+['Bodoni Moda italic','Archivo Black','Fraunces','Rubik Mono One','DM Sans ExtraBold'].map(function(o){return '<option'+(o===b.font?' selected':'')+'>'+o+'</option>';}).join('')+'</select></div>'+
        '<div class="field"><label for="bmark">Logo mark</label><input id="bmark" value="'+esc(x.mark)+'" maxlength="3"></div></div>'+
        '<div class="field" style="margin-top:14px"><label>Logo and banner art</label><div class="pay-box" style="text-align:left">Drop a logo (SVG or PNG) and a 2400 × 1000 banner. Until then the mark and pattern art stand in.</div></div></div>'+
        '<div class="stack"><div class="lbl">Live preview</div><div class="brand-prev '+x.cls+'"><div class="bp-band">Presented by <b>the Indie Film Collective</b></div><div class="bp-art poster"><div class="art"></div></div><div class="bp-body"><div class="bp-mark mark" id="bpMark" style="background:'+b.color+'">'+esc(x.mark)+'</div><div style="font-family:var(--brand-font);font-size:22px;line-height:1.1'+(x.id==='midnight'?';font-style:italic':'')+'">'+esc(x.name)+'</div></div>'+
        '<div style="background:#0B0A08;padding:0 14px 14px"><span class="btn" style="background:'+b.color+';color:#0B0A08">'+(x.state==='now'?'Watch now':'Submit your film')+'</span></div></div>'+
        '<a class="btn btn-ghost" href="#fest-'+x.id+'">Open the festival page</a></div></div>';
    };
    V.subs=function(){
      return '<div class="row" style="justify-content:space-between;margin-bottom:12px"><div class="filters">'+['All 142','In consideration 118','Selected 9','Not selected 15'].map(function(t,i){return '<button class="chip" aria-pressed="'+(i===0)+'">'+t+'</button>';}).join('')+'</div><button class="btn btn-ghost" data-a="export">Export CSV</button></div>'+
        '<div class="tblwrap"><table class="tbl"><thead><tr><th>Film</th><th>Category</th><th>Submitted</th><th>Paid</th><th class="num">Avg score</th><th class="num">Jurors</th><th>Decision</th></tr></thead><tbody>'+
        SUBS.map(function(s,i){return '<tr><td><b>'+esc(s[0])+'</b>'+(s[9]==='ff'?' <span class="tag gold">FilmFreeway</span>':'')+'<div class="small">'+esc(s[1])+'</div></td><td>'+esc(s[2])+'</td><td class="mono">'+s[3]+'</td><td><span class="mono">'+s[4]+'</span>'+(s[5]?'<div class="small mono">'+esc(s[5])+'</div>':'')+'</td>'+
          '<td class="num">'+(s[6]==null?'<span class="small">–</span>':'<span style="color:'+(s[6]>=7.5?'#8FD694':s[6]>=6?'var(--gold)':'#FF8A7E')+'">'+s[6].toFixed(1)+'</span>')+'</td><td class="num">'+s[7]+' / 3</td>'+
          '<td><select class="decision" data-dec="'+i+'" aria-label="Decision for '+esc(s[0])+'">'+['In consideration','Selected','Not selected','Award winner'].map(function(o){return '<option'+(DB.decisions[i]===o?' selected':'')+'>'+o+'</option>';}).join('')+'</select></td></tr>';}).join('')+
        '</tbody></table></div><p class="small" style="margin-top:10px">Average scores show only to the festival team. Changing a decision to Selected locks the filmmaker\'s film details in their portal.</p>';
    };
    V.judging=function(){
      var tot=DB.crit.reduce(function(a,c){return a+(+c[1]||0);},0), cols=['#FCC11A','#E5383B','#2EC4B6','#86AEE0','#C9B8FF','#9BD15A','#FF7A3D'];
      var fb=DB.fbMode[DB.fest]||'after';
      return '<div class="two"><div class="panel"><h3>Scorecard</h3><p class="sub">Jurors score each criterion 1 to 10. Weights must add up to 100.</p>'+
        DB.crit.map(function(c,i){return '<div class="cbuild"><input class="inp" value="'+esc(c[0])+'" data-cn="'+i+'" aria-label="Criterion name"><input class="inp mono" type="number" min="0" max="100" value="'+c[1]+'" data-cw="'+i+'" aria-label="Weight"><button class="x" data-a="crx" data-v="'+i+'" aria-label="Remove">×</button></div>';}).join('')+
        '<div class="wbar">'+DB.crit.map(function(c,i){return '<i style="width:'+(c[1]/Math.max(tot,100)*100)+'%;background:'+cols[i%cols.length]+'"></i>';}).join('')+'</div>'+
        '<div class="row" style="justify-content:space-between"><span class="small mono" style="color:'+(tot===100?'#8FD694':'#FF8A7E')+'">Total '+tot+' / 100</span><button class="btn btn-ghost" data-a="cradd">Add criterion</button></div></div>'+
        '<div class="stack"><div class="panel"><h3>Feedback to filmmakers</h3><p class="sub">The festival chooses. Scores are never shared.</p><div class="seg" style="display:flex">'+[['off','Off'],['after','After selections'],['now','As jurors write']].map(function(o){return '<button data-a="fbm" data-v="'+o[0]+'" aria-pressed="'+(fb===o[0])+'">'+o[1]+'</button>';}).join('')+'</div>'+
        '<div class="note" style="margin-top:12px">'+(fb==='off'?'Jurors can still write feedback; it stays inside the festival.':fb==='after'?'Feedback goes to filmmakers when you announce selections, without juror names.':'Each note shows in the filmmaker\'s portal once the juror submits.')+'</div></div>'+
        '<div class="panel"><h3>Assignments</h3><ul class="mods"><li><div><b>Blind judging</b><span>Hide filmmaker names from jurors</span></div>'+sw(DB.blind,'blind','')+'</li>'+
        '<li><div><b>Jurors per film</b><span>Films are spread evenly; conflicts get reassigned</span></div><select class="decision" id="perFilm">'+[1,2,3,4,5].map(function(n){return '<option'+(n===DB.perFilm?' selected':'')+'>'+n+'</option>';}).join('')+'</select></li>'+
        '<li><div><b>Rounds</b><span>Round 1 all films · Round 2 top 30</span></div><button class="btn btn-ghost" data-a="rounds">Edit</button></li></ul></div></div></div>';
    };
    V.fees=function(){
      var x=fs(); var dl=x.deadlines||[['Early','—','',1],['Regular','—','',0]];
      return '<div class="panel" style="margin-bottom:16px"><h3>Deadlines and fees</h3><p class="sub">Set per festival. Fees can differ by category and deadline.</p><div class="tblwrap" style="background:var(--bg)"><table class="tbl"><thead><tr><th>Deadline</th><th>Date</th><th>Fees</th><th></th></tr></thead><tbody>'+
        dl.map(function(d){return '<tr><td><b>'+esc(d[0])+'</b></td><td class="mono">'+esc(d[1])+'</td><td class="mono">'+esc(d[2]||'—')+'</td><td>'+(d[3]?'<span class="tag gold">Current</span>':'')+'</td></tr>';}).join('')+'</tbody></table></div></div>'+
        '<div class="panel"><div class="row" style="justify-content:space-between"><div><h3>Waiver and discount codes</h3><p class="sub" style="margin-bottom:0">Codes apply at checkout in the filmmaker portal.</p></div><button class="btn btn-gold" data-a="newcode">New code</button></div>'+
        '<div class="tblwrap" style="margin-top:14px;background:var(--bg)"><table class="tbl"><thead><tr><th>Code</th><th>Gives</th><th>For</th><th class="num">Used</th><th class="num">Limit</th><th>Ends</th></tr></thead><tbody>'+
        DB.codes.map(function(c){return '<tr><td class="mono" style="color:var(--gold)">'+esc(c[0])+'</td><td>'+esc(c[1])+'</td><td class="small">'+esc(c[2])+'</td><td class="num">'+c[3]+'</td><td class="num">'+esc(c[4])+'</td><td class="mono">'+esc(c[5])+'</td></tr>';}).join('')+'</tbody></table></div></div>';
    };
    V.awards=function(){
      var x=fs(); var tiers={crest:'Crest · top prize',gold:'Gold',silver:'Silver',bronze:'Bronze'};
      return '<div class="two"><div class="panel"><h3>Award categories</h3><p class="sub">One crest per festival for the top prize. Winners get their laurel in the portal the moment you publish.</p><ul class="mods">'+
        DB.awards.map(function(a,i){return '<li><div style="min-width:0"><b>'+esc(a[0])+'</b><span>'+tiers[a[1]]+'</span></div><select class="decision" data-aw="'+i+'" aria-label="Winner for '+esc(a[0])+'"><option value="">Pick a winner</option>'+SUBS.filter(function(s,j){return DB.decisions[j]!=='Not selected';}).map(function(s){return '<option'+(a[2]===s[0]?' selected':'')+'>'+esc(s[0])+'</option>';}).join('')+'</select></li>';}).join('')+'</ul>'+
        '<div class="row" style="justify-content:space-between;margin-top:14px">'+sw(DB.published,'publish','Publish winners')+'<span class="small">'+(DB.published?'Live on Awards and the festival page.':'Hidden until you publish.')+'</span></div></div>'+
        '<div class="stack"><div class="lbl">Laurel preview</div><div class="lau-big" id="dLau"></div><div class="panel"><h3>Audience Award</h3><ul class="mods"><li><div><b>Voting</b><span>Pass holders rate films 1 to 5 in the theater</span></div>'+sw(x.id==='midnight','aud','')+'</li><li><div><b>Hide standings until close</b><span>Stops early votes steering late ones</span></div>'+sw(true,'hide','')+'</li></ul></div></div></div>';
    };
    V.ffimport=function(){return FFI.render(fs(),DB.isNew);};
    V.team=function(){
      return '<div class="panel"><div class="row" style="justify-content:space-between"><div><h3>Team and jurors</h3><p class="sub" style="margin-bottom:0">Everyone signs in with their IFC account. Jurors only see films assigned to them.</p></div><button class="btn btn-gold" data-a="invite">Invite</button></div><ul class="list" style="margin-top:10px">'+
        [['JE','Joseph Eulo','Owner · all festivals'],['DO','Dana Ortiz','Juror · Brooklyn · 7 of 18 scored'],['KM','Kwame Mensah','Juror · Brooklyn · 11 of 18 scored'],['LS','Lena Sato','Juror · Brooklyn · 4 of 18 scored'],['AP','Ari Park','Programmer · can change decisions']].map(function(p){return '<li><i class="av">'+p[0]+'</i><div class="grow"><b>'+p[1]+'</b><span>'+p[2]+'</span></div><button class="btn btn-ghost" data-a="role">Change role</button></li>';}).join('')+'</ul></div>';
    };
    function draw(){
      $('#dmain').innerHTML=V[DB.tab]();
      if(DB.tab==='ffimport') FFI.bind(fs,draw);
      $$('.dnav button').forEach(function(b){b.setAttribute('aria-current',b.dataset.v===DB.tab);});
      if(DB.tab==='awards'){var a=DB.awards[0];$('#dLau').innerHTML=laurel({kicker:'',lines:['BEST','OF FEST'],fl:fs().short.toUpperCase(),year:'2027',style:'crest',metal:'gold'});}
      $$('[data-dec]').forEach(function(s){s.addEventListener('change',function(){DB.decisions[+s.dataset.dec]=s.value;toast(s.value==='Selected'?'Selected. The filmmaker\'s film details are now locked.':'Decision saved. Filmmakers see it when you announce.');});});
      $$('[data-cw]').forEach(function(s){s.addEventListener('change',function(){DB.crit[+s.dataset.cw][1]=+s.value||0;draw();});});
      $$('[data-cn]').forEach(function(s){s.addEventListener('change',function(){DB.crit[+s.dataset.cn][0]=s.value;});});
      $$('[data-aw]').forEach(function(s){s.addEventListener('change',function(){DB.awards[+s.dataset.aw][2]=s.value;});});
      var pf=$('#perFilm');if(pf) pf.addEventListener('change',function(){DB.perFilm=+pf.value;});
      var bf=$('#bmark');if(bf) bf.addEventListener('input',function(){$('#bpMark').textContent=bf.value;});
    }
    ACTIONS.dtab=function(v){DB.tab=v;draw();window.scrollTo({top:0,behavior:'smooth'});};
    ACTIONS.bcol=function(v){var b=DB.brand[DB.fest]=DB.brand[DB.fest]||{color:fs().color,font:fs().font};b.color=v;draw();};
    ACTIONS.fbm=function(v){DB.fbMode[DB.fest]=v;draw();};
    ACTIONS.crx=function(v){DB.crit.splice(+v,1);draw();};
    ACTIONS.cradd=function(){DB.crit.push(['New criterion',0]);draw();};
    ACTIONS.newcode=function(){DB.codes.push(['NEWCODE'+(DB.codes.length+1),'$10 off','Set who it\'s for',0,'50','Jan 5']);draw();toast('Code added. Edit its value and limit in the row.');};
    ACTIONS.export=function(){toast('Exports every submission with fees, codes and average scores.');};
    ACTIONS.invite=function(){toast('Invite by email or IFC username, then pick a role: organizer, programmer or juror.');};
    ACTIONS.role=function(){toast('Roles: owner, organizer, programmer, juror.');};
    ACTIONS.rounds=function(){toast('Set how many rounds, who moves on, and when each closes.');};
    ACTIONS.sw=function(id,on){
      if(id.indexOf('mod:')===0){var k=id.slice(4);if(DB.isNew){toast((on?'Switched on: ':'Switched off: ')+'<b>'+esc(MODS.filter(function(m){return m[0]===k;})[0][1])+'</b>');return;}fs().mods[k]=on?1:0;if(k==='ffimport') draw();toast((on?'On: ':'Off: ')+'<b>'+esc(MODS.filter(function(m){return m[0]===k;})[0][1])+'</b> for '+esc(fs().short)+'.');}
      if(id.indexOf('ff:')===0) FF.opts[id.slice(3)]=on;
      if(id==='blind') DB.blind=on;
      if(id==='publish'){DB.published=on;draw();}
    };
    draw();
  }
};
