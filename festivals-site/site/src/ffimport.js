/* ===== FilmFreeway Import (Dashboard module, off by default). Simulated: reads a FilmFreeway submissions CSV
   in the browser, maps columns, checks duplicates and adds entries to the preview's sample data only. ===== */
var FF_SAMPLE = [
  'Submission ID,Project Title,First Name,Last Name,Email,Submission Categories,Submission Status,Judging Status,Submission Date,Duration,Country of Origin,Project Type,Genres,Logline,Screener Link,Screener Password,Rating',
  '"FF-2026-0412","The Lantern Hours","Rosa","Vellani","rosa@example.com","Short Film (under 20 min)","Undecided","Judged","2026-10-03","16:02","United States","Short","Drama","A lighthouse keeper\'s daughter keeps the lamp lit for a ship that sank in 1962.","https://vimeo.com/000000001","sample","7.5"',
  '"FF-2026-0418","Paper Boats","Imani","Brooks","imani@example.com","Short Film (under 20 min)","Semi-Finalist","Judged","2026-10-05","11:40","United States","Short","Drama, Family","Two brothers race homemade boats down a flooded Brooklyn street.","https://vimeo.com/000000002","","8.2"',
  '"FF-2026-0431","Static Bloom","Theo","Marquez","theo@example.com","Feature Film","Undecided","In Progress","2026-10-09","84:15","Mexico","Feature","Sci-Fi","A florist starts receiving radio signals through her plants.","https://vimeo.com/000000003","bloom24","6.9"',
  '"FF-2026-0440","Basement Tapes","Sample","Filmmaker2","sample2@example.com","Shot on Phone","Undecided","Judged","2026-10-12","12:05","United States","Short","Horror","Two cousins find a box of VHS tapes labeled with their own names.","https://vimeo.com/000000004","","7.1"',
  '"FF-2026-0457","Bodega Cat Diaries","Ana","Lima","","NYC Made","Selected","Judged","2026-10-15","08:30","United States","Short","Documentary, Comedy","A year in the life of the most famous cat on Myrtle Avenue.","https://youtu.be/000000005","","8.8"',
  '"FF-2026-0463","Sixteen Frames","Jun","Park","jun@example.com","Experimental","Undecided","Not Started","2026-10-20","06:12","South Korea","Short","Experimental","A memory told in sixteen hand-painted frames per second.","https://vimeo.com/000000006","","5.4"',
  '"FF-2026-0470","Night Shift Heroes","Dee","Okafor","dee@example.com","Feature Film","Not Selected","Judged","2026-10-22","95:40","Nigeria","Feature","Drama","Three hospital porters keep a Lagos ward running through a blackout.","https://vimeo.com/000000007","porters","5.9"',
  '"FF-2026-0482","Fire Escape","Lena","Novak","lena@example.com","Short Film (under 20 min)","Finalist","Judged","2026-10-28","14:55","Czechia","Short","Romance","Neighbors fall in love one rung at a time.","https://vimeo.com/000000008","","8.4"',
  '"FF-2026-0491","Corner Store","Sample","Director G","sampleg@example.com","NYC Made","Award Winner","Judged","2026-11-01","19:10","United States","Short","Documentary","The last corner store on the block counts its final week.","https://vimeo.com/000000009","","9.1"',
  '"FF-2026-0503","Laundromat Lullaby","Ruth","Adeyemi","ruth@example.com","Shot on Phone","Undecided","Not Started","2026-11-04","09:48","United Kingdom","Short","Musical","A late-night laundromat turns into a choir.","https://vimeo.com/000000010","",""'
].join('\n');

// IFC fields an import can fill
var FF_FIELDS = [
  ['skip','Don\'t import'],['ffid','FilmFreeway ID (kept for reference)'],['title','Film title'],['first','Filmmaker first name'],['last','Filmmaker last name'],['name','Filmmaker full name'],
  ['email','Filmmaker email'],['cat','Category'],['status','Decision'],['judging','Judging progress'],['date','Submitted on'],['runtime','Runtime'],['country','Country'],['type','Short or feature'],
  ['genres','Genres'],['logline','Logline'],['screener','Screener link'],['score','Score from FilmFreeway judging']
];
// header text -> IFC field (lower-case, loose match)
var FF_GUESS = [[/submission id|tracking/, 'ffid'],[/project title|^title/, 'title'],[/first name/, 'first'],[/last name/, 'last'],[/submitter|^name|director/, 'name'],[/e-?mail/, 'email'],
  [/categor/, 'cat'],[/submission status|^status|decision/, 'status'],[/judging/, 'judging'],[/date/, 'date'],[/duration|runtime|length/, 'runtime'],[/country/, 'country'],[/project type|^type/, 'type'],
  [/genre/, 'genres'],[/logline|synopsis/, 'logline'],[/password/, 'skip'],[/screener|link|url/, 'screener'],[/rating|score/, 'score']];
var FF_STATUS = {'Undecided':'In consideration','Semi-Finalist':'In consideration','Finalist':'In consideration','Selected':'Selected','Not Selected':'Not selected','Award Winner':'Award winner','Disqualified':'Not selected','Withdrawn':'Skip this entry'};
var FF_CATGUESS = {brooklyn:[[/phone/i,'Phone-shot'],[/nyc|new york/i,'NYC-made'],[/feature/i,'Micro feature'],[/short/i,'Micro short']],
  hudson:[[/river|hudson/i,'River Stories'],[/feature|mid/i,'Mid-length documentary'],[/short|doc/i,'Short documentary']],
  midnight:[[/./,'Block to be set']], garden:[[/./,'Student short']]};

var FF = {step:1,file:'',head:[],rows:[],map:{},catMap:{},stMap:{},dup:{},opts:{scores:true,invite:true,paid:true,archive:false},history:[]};

function ffParse(text){
  var rows=[],row=[],cell='',q=false;
  text=text.replace(/^﻿/,'');
  for(var i=0;i<text.length;i++){
    var c=text[i];
    if(q){ if(c==='"'){ if(text[i+1]==='"'){cell+='"';i++;} else q=false; } else cell+=c; }
    else if(c==='"') q=true;
    else if(c===','){row.push(cell);cell='';}
    else if(c==='\n'||c==='\r'){ if(c==='\r'&&text[i+1]==='\n') i++; row.push(cell);cell=''; if(row.some(function(x){return x!=='';})) rows.push(row); row=[]; }
    else cell+=c;
  }
  row.push(cell); if(row.some(function(x){return x!=='';})) rows.push(row);
  return rows;
}
function ffLoad(text,name){
  var all=ffParse(text);
  if(all.length<2){toast('That file has no entries. Export again from FilmFreeway with at least one submission.');return false;}
  FF.head=all[0].map(function(h){return h.trim();}); FF.rows=all.slice(1).slice(0,500); FF.file=name;
  FF.map={}; FF.head.forEach(function(h,i){var l=h.toLowerCase(),g='skip';for(var k=0;k<FF_GUESS.length;k++){if(FF_GUESS[k][0].test(l)){g=FF_GUESS[k][1];break;}}
    if(Object.keys(FF.map).some(function(j){return FF.map[j]===g&&g!=='skip';})) g='skip'; FF.map[i]=g;});
  FF.catMap={}; FF.stMap={}; FF.dup={}; FF.step=2; return true;
}
function ffCol(field){for(var i in FF.map){if(FF.map[i]===field) return +i;}return -1;}
function ffVal(r,field){var i=ffCol(field);return i<0?'':(r[i]||'').trim();}
function ffName(r){var n=ffVal(r,'name');if(n) return n;return (ffVal(r,'first')+' '+ffVal(r,'last')).trim();}
function ffCats(){var s={};FF.rows.forEach(function(r){ffVal(r,'cat').split(/\s*;\s*/).forEach(function(c){if(c) s[c]=1;});});return Object.keys(s);}
function ffStats(){var s={};FF.rows.forEach(function(r){var v=ffVal(r,'status')||'Undecided';s[v]=1;});return Object.keys(s);}
function ffFestCats(fs){return (fs.cats||[]).map(function(c){return c[0];}).concat(fs.cats?[]:['Block to be set','Student short']);}
function ffGuessCat(fs,c){var g=FF_CATGUESS[fs.id]||[];for(var k=0;k<g.length;k++){if(g[k][0].test(c)) return g[k][1];}return '';}
function ffDupOf(r){var t=ffVal(r,'title').toLowerCase(),e=ffVal(r,'email').toLowerCase();
  for(var i=0;i<SUBS.length;i++){if(SUBS[i][0].toLowerCase()===t) return SUBS[i];}return null;}
function ffRowState(fs,r,i){
  var issues=[];
  if(!ffVal(r,'title')) issues.push('No title');
  if(!ffVal(r,'email')) issues.push('No email: can\'t invite');
  var c=ffVal(r,'cat'); if(c && !(FF.catMap[c]||ffGuessCat(fs,c))) issues.push('Pick a category');
  var st=FF.stMap[ffVal(r,'status')||'Undecided']||FF_STATUS[ffVal(r,'status')||'Undecided']||'In consideration';
  var dup=ffDupOf(r);
  var act=FF.dup[i]||(dup?'skip':'new');
  if(st==='Skip this entry') act='skip';
  return {issues:issues,dup:dup,act:act,st:st,cat:FF.catMap[c]||ffGuessCat(fs,c)};
}
function ffMember(r){var e=ffVal(r,'email').toLowerCase();return /rosa@|sample2@|sampleg@/.test(e);}

var FFI = {
  render:function(fs,isNew){
    var on=!isNew && fs.mods.ffimport;
    var head='<div class="row" style="justify-content:space-between;margin-bottom:16px"><div style="min-width:0"><div class="eyebrow">Module · off by default</div><h3 style="font-family:var(--f-display);font-weight:800;font-size:30px;text-transform:uppercase;line-height:1;margin-top:6px">FilmFreeway import</h3>'+
      '<p class="small" style="margin:6px 0 0;max-width:62ch">Bring entries from a festival you ran on FilmFreeway into '+esc(isNew?'this festival':fs.short)+'. Export submissions from FilmFreeway as a CSV, drop it here, check the matches, import.</p></div>'+sw(on,'mod:ffimport','<span class="small">'+(on?'On':'Off')+'</span>')+'</div>';
    if(!on) return head+'<div class="panel"><div class="two two-even"><div><h3>Switched off for '+esc(isNew?'this festival':fs.short)+'</h3><p class="sub">Turn it on above or in Modules. It only shows to organizers; filmmakers never see it.</p>'+
      '<ol style="margin:0;padding-left:20px;color:var(--muted);font-size:14px"><li style="margin-bottom:6px">Upload the FilmFreeway submissions export</li><li style="margin-bottom:6px">Match its columns to IFC fields</li><li style="margin-bottom:6px">Check duplicates, categories and decisions</li><li>Import, then invite filmmakers to claim their films</li></ol></div>'+
      '<div class="note"><b>How you get the file:</b> in FilmFreeway, open your festival\'s Submissions, select all, then Export to CSV. Nothing connects to your FilmFreeway account, and IFC never asks for your FilmFreeway password.</div></div></div>';
    var steps='<div class="steps-mini" style="margin-bottom:18px">'+['Upload','Match columns','Review','Import'].map(function(s,i){return '<span class="'+(FF.step>=i+1?'on':'')+'">'+(i+1)+' · '+s+'</span>';}).join('')+'</div>';
    var body='';
    if(FF.step===1){
      body='<div class="two two-even"><label class="panel ff-drop" for="ffFile" id="ffDrop"><div><div class="lbl">FilmFreeway submissions export</div><h3 style="margin-top:6px">Drop the CSV here</h3><p class="sub">or tap to choose a file. Up to 500 entries at a time. The file is read on this page and goes nowhere else.</p>'+
        '<span class="btn btn-gold">Choose CSV</span></div><input type="file" id="ffFile" accept=".csv,text/csv" hidden></label>'+
        '<div class="panel"><h3>No export handy?</h3><p class="sub">Load a sample FilmFreeway export with ten made-up entries, including two that are already in this festival.</p><button class="btn btn-ghost" data-a="ffsample">Use sample export</button>'+
        '<details class="faq" style="margin-top:12px"><summary>See the sample file</summary><pre class="ff-pre">'+esc(FF_SAMPLE)+'</pre></details></div></div>'+
        (FF.history.length?'<div class="panel" style="margin-top:16px"><h3>Past imports</h3><ul class="list">'+FF.history.map(function(h,i){return '<li><div class="grow"><b>'+esc(h.file)+'</b><span>'+h.when+' · '+h.n+' imported, '+h.merged+' merged, '+h.skipped+' skipped</span></div>'+(h.undone?'<span class="tag">Undone</span>':'<button class="btn btn-ghost" data-a="ffundo" data-v="'+i+'">Undo</button>')+'</li>';}).join('')+'</ul></div>':'');
    }
    if(FF.step===2){
      var opts=FF_FIELDS.map(function(f){return f;});
      body='<div class="panel"><div class="row" style="justify-content:space-between"><div><h3>Match columns</h3><p class="sub" style="margin-bottom:0">'+esc(FF.file)+' · '+FF.rows.length+' entries · '+FF.head.length+' columns. We matched what we could; change any that look wrong.</p></div><span class="tag gold">'+FF.head.filter(function(h,i){return FF.map[i]!=='skip';}).length+' matched</span></div>'+
        '<div class="tblwrap" style="margin-top:14px;background:var(--bg)"><table class="tbl"><thead><tr><th>FilmFreeway column</th><th>Example</th><th>Goes to</th></tr></thead><tbody>'+
        FF.head.map(function(h,i){var ex=(FF.rows[0]||[])[i]||'';var pw=/password/i.test(h);return '<tr><td><b>'+esc(h)+'</b></td><td class="small" style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+(pw?'hidden':esc(ex))+'</td><td>'+
          '<select class="decision" data-ffmap="'+i+'" aria-label="Field for '+esc(h)+'"'+(pw?' disabled':'')+'>'+opts.map(function(o){return '<option value="'+o[0]+'"'+(FF.map[i]===o[0]?' selected':'')+'>'+esc(o[1])+'</option>';}).join('')+'</select>'+
          (pw?'<div class="small">Screener passwords are never imported. Filmmakers add screener access in their portal.</div>':'')+'</td></tr>';}).join('')+
        '</tbody></table></div>'+
        (ffCol('title')<0?'<div class="note" style="margin-top:12px;border-color:rgba(226,59,46,.5)"><b>Film title is required.</b> Match one column to Film title to continue.</div>':'')+
        '<div class="row" style="justify-content:space-between;margin-top:16px"><button class="btn btn-ghost" data-a="ffstep" data-v="1">Start over</button><button class="btn btn-gold" data-a="ffstep" data-v="3"'+(ffCol('title')<0?' disabled':'')+'>Review entries</button></div></div>';
    }
    if(FF.step===3){
      var cats=ffCats(), sts=ffStats(), fcats=ffFestCats(fs), states=FF.rows.map(function(r,i){return ffRowState(fs,r,i);});
      var nNew=states.filter(function(s){return s.act==='new';}).length, nDup=states.filter(function(s){return s.dup;}).length, nIss=states.filter(function(s){return s.issues.length;}).length;
      body='<div class="kpis"><div class="kpi"><div class="k">Entries in file</div><div class="v">'+FF.rows.length+'</div></div><div class="kpi"><div class="k">Already here</div><div class="v">'+nDup+'</div><div class="d">matched by title</div></div><div class="kpi"><div class="k">Need a look</div><div class="v">'+nIss+'</div></div><div class="kpi"><div class="k">Will import</div><div class="v">'+states.filter(function(s){return s.act!=='skip';}).length+'</div></div></div>'+
        '<div class="two two-even"><div class="panel"><h3>Categories</h3><p class="sub">FilmFreeway category → '+esc(fs.short)+' category</p><ul class="mods">'+cats.map(function(c){var v=FF.catMap[c]||ffGuessCat(fs,c);return '<li><div style="min-width:0"><b>'+esc(c)+'</b>'+(v?'':'<div class="dep">Needs a category</div>')+'</div><select class="decision" data-ffcat="'+esc(c)+'" aria-label="Category for '+esc(c)+'"><option value="">Pick one</option>'+fcats.map(function(o){return '<option'+(o===v?' selected':'')+'>'+esc(o)+'</option>';}).join('')+'</select></li>';}).join('')+'</ul></div>'+
        '<div class="panel"><h3>Decisions</h3><p class="sub">FilmFreeway status → IFC decision</p><ul class="mods">'+sts.map(function(s){var v=FF.stMap[s]||FF_STATUS[s]||'In consideration';return '<li><div><b>'+esc(s)+'</b></div><select class="decision" data-ffst="'+esc(s)+'" aria-label="Decision for '+esc(s)+'">'+['In consideration','Selected','Not selected','Award winner','Skip this entry'].map(function(o){return '<option'+(o===v?' selected':'')+'>'+o+'</option>';}).join('')+'</select></li>';}).join('')+'</ul></div></div>'+
        '<div class="tblwrap" style="margin-top:16px"><table class="tbl"><thead><tr><th>Film</th><th>Filmmaker</th><th>Category</th><th>Decision</th><th class="num">FF score</th><th>Action</th></tr></thead><tbody>'+
        FF.rows.map(function(r,i){var s=states[i];return '<tr'+(s.act==='skip'?' style="opacity:.5"':'')+'><td><b>'+esc(ffVal(r,'title')||'(no title)')+'</b><div class="small mono">'+esc(ffVal(r,'ffid'))+' · '+esc(ffVal(r,'runtime'))+'</div>'+
          (s.dup?'<span class="tag gold">Already here: '+esc(s.dup[1])+'</span> ':'')+s.issues.map(function(x){return '<span class="tag red">'+esc(x)+'</span> ';}).join('')+'</td>'+
          '<td>'+esc(ffName(r))+'<div class="small">'+esc(ffVal(r,'email')||'no email')+(ffMember(r)?' · IFC member':'')+'</div></td><td class="small">'+esc(s.cat||'–')+'</td><td class="small">'+esc(s.st)+'</td><td class="num">'+esc(ffVal(r,'score')||'–')+'</td>'+
          '<td><select class="decision" data-ffdup="'+i+'" aria-label="Action for '+esc(ffVal(r,'title'))+'">'+(s.dup?[['skip','Skip'],['merge','Merge into existing'],['new','Import as new']]:[['new','Import'],['skip','Skip']]).map(function(o){return '<option value="'+o[0]+'"'+(s.act===o[0]?' selected':'')+'>'+o[1]+'</option>';}).join('')+'</select></td></tr>';}).join('')+
        '</tbody></table></div>'+
        '<div class="row" style="justify-content:space-between;margin-top:16px"><button class="btn btn-ghost" data-a="ffstep" data-v="2">Back to columns</button><button class="btn btn-gold" data-a="ffstep" data-v="4">Continue</button></div>';
    }
    if(FF.step===4){
      var st2=FF.rows.map(function(r,i){return ffRowState(fs,r,i);}), go=st2.filter(function(s){return s.act==='new';}).length, mg=st2.filter(function(s){return s.act==='merge';}).length, sk=st2.filter(function(s){return s.act==='skip';}).length;
      var inv=FF.rows.filter(function(r,i){return st2[i].act!=='skip'&&ffVal(r,'email')&&!ffMember(r);}).length, mem=FF.rows.filter(function(r,i){return st2[i].act!=='skip'&&ffMember(r);}).length;
      body='<div class="two"><div class="panel"><h3>Import into '+esc(fs.short)+'</h3><p class="sub">'+go+' new entries, '+mg+' merged into existing ones, '+sk+' skipped.</p><ul class="mods">'+
        '<li><div><b>Import as a past edition</b><span>Keeps them as an archive instead of this year\'s entries</span></div>'+sw(FF.opts.archive,'ff:archive','')+'</li>'+
        '<li><div><b>Bring FilmFreeway scores</b><span>Saved as a private organizer note. Jurors re-score on the IFC scorecard</span></div>'+sw(FF.opts.scores,'ff:scores','')+'</li>'+
        '<li><div><b>Mark fees as paid on FilmFreeway</b><span>No fee is charged again in the portal</span></div>'+sw(FF.opts.paid,'ff:paid','')+'</li>'+
        '<li><div><b>Invite filmmakers to claim their film</b><span>'+inv+' get an email to join IFC and take over their film page. '+mem+' already have an IFC account and are linked</span></div>'+sw(FF.opts.invite,'ff:invite','')+'</li></ul>'+
        '<div class="row" style="justify-content:space-between;margin-top:16px"><button class="btn btn-ghost" data-a="ffstep" data-v="3">Back</button><button class="btn btn-gold" data-a="ffrun">Import '+(go+mg)+' entries</button></div></div>'+
        '<aside class="stack"><div class="note"><b>Preview only.</b> In this sketch the import adds sample rows to the Submissions tab and sends no email. Nothing connects to FilmFreeway.</div>'+
        '<div class="panel"><h3>After import</h3><ul class="list"><li><div class="grow"><b>Submissions tab</b><span>Each entry gets a FilmFreeway tag and keeps its FilmFreeway ID</span></div></li><li><div class="grow"><b>Filmmaker portal</b><span>Claimed films show up in the filmmaker\'s projects</span></div></li><li><div class="grow"><b>Undo</b><span>Any import can be undone from Past imports</span></div></li></ul></div></aside></div>';
    }
    if(FF.step===5){
      var h=FF.history[FF.history.length-1];
      body='<div class="panel"><div class="eyebrow">Done</div><h3 style="font-size:30px;margin-top:6px">'+h.n+' entries imported</h3><p class="sub">'+h.merged+' merged into existing entries, '+h.skipped+' skipped. '+(h.invited?h.invited+' filmmakers will get a claim invite (not sent in the preview).':'No invites.')+'</p>'+
        '<div class="row"><button class="btn btn-gold" data-a="dtab" data-v="subs">See them in Submissions</button><button class="btn btn-ghost" data-a="ffundo" data-v="'+(FF.history.length-1)+'">Undo this import</button><button class="btn btn-ghost" data-a="ffstep" data-v="1">Import another file</button></div></div>';
    }
    return head+steps+body;
  },
  bind:function(fs,redraw){
    var inp=$('#ffFile'), drop=$('#ffDrop');
    function read(file){if(!file) return;if(file.size>5e6){toast('That file is over 5 MB. Export fewer entries at a time.');return;}var r=new FileReader();r.onload=function(){if(ffLoad(String(r.result),file.name)) redraw();};r.readAsText(file);}
    if(inp) inp.addEventListener('change',function(){read(inp.files[0]);});
    if(drop){['dragover','dragenter'].forEach(function(ev){drop.addEventListener(ev,function(e){e.preventDefault();drop.classList.add('over');});});
      drop.addEventListener('dragleave',function(){drop.classList.remove('over');});
      drop.addEventListener('drop',function(e){e.preventDefault();drop.classList.remove('over');read(e.dataTransfer.files[0]);});}
    $$('[data-ffmap]').forEach(function(s){s.addEventListener('change',function(){var i=s.dataset.ffmap;if(s.value!=='skip'){for(var j in FF.map){if(FF.map[j]===s.value) FF.map[j]='skip';}}FF.map[i]=s.value;redraw();});});
    $$('[data-ffcat]').forEach(function(s){s.addEventListener('change',function(){FF.catMap[s.dataset.ffcat]=s.value;redraw();});});
    $$('[data-ffst]').forEach(function(s){s.addEventListener('change',function(){FF.stMap[s.dataset.ffst]=s.value;redraw();});});
    $$('[data-ffdup]').forEach(function(s){s.addEventListener('change',function(){FF.dup[s.dataset.ffdup]=s.value;redraw();});});
    ACTIONS.ffsample=function(){ffLoad(FF_SAMPLE,'brooklyn-micro-budget-2026-filmfreeway.csv');redraw();};
    ACTIONS.ffstep=function(v){
      if(+v===4){var miss=FF.rows.some(function(r,i){var s=ffRowState(fs(),r,i);return s.act!=='skip'&&s.issues.indexOf('Pick a category')>=0;});if(miss){toast('Pick a category for every FilmFreeway category first.');return;}}
      FF.step=+v;if(FF.step===1){FF.rows=[];FF.head=[];}redraw();};
    ACTIONS.ffrun=function(){
      var f=fs(), start=SUBS.length, n=0, merged=0, skipped=0, invited=0;
      FF.rows.forEach(function(r,i){var s=ffRowState(f,r,i);
        if(s.act==='skip'){skipped++;return;}
        if(s.act==='merge'){s.dup[5]=(s.dup[5]?s.dup[5]+' · ':'')+'FilmFreeway '+ffVal(r,'ffid');merged++;return;}
        var d=ffVal(r,'date'), dd=d?new Date(d+'T12:00:00'):null;
        SUBS.push([ffVal(r,'title'),ffName(r)||'Unknown filmmaker',s.cat||'Uncategorized',dd&&!isNaN(dd)?dd.toLocaleDateString('en-US',{month:'short',day:'numeric'}):'–',FF.opts.paid?'Paid on FF':'$0',ffVal(r,'ffid'),null,0,s.st==='Award winner'?'Award winner':s.st,'ff']);
        DB.decisions.push(s.st==='Award winner'?'Award winner':s.st); n++;
        if(FF.opts.invite&&ffVal(r,'email')&&!ffMember(r)) invited++;
      });
      FF.history.push({file:FF.file,when:'Just now',n:n,merged:merged,skipped:skipped,invited:invited,start:start,count:n});
      FF.step=5;redraw();toast(n+' entries imported from FilmFreeway.');
    };
    ACTIONS.ffundo=function(v){var h=FF.history[+v];if(!h||h.undone) return;SUBS.splice(h.start,h.count);DB.decisions.splice(h.start,h.count);
      FF.history.forEach(function(o){if(o.start>h.start) o.start-=h.count;});h.undone=true;FF.step=1;redraw();toast('Import undone. '+h.count+' entries removed.');};
  }
};
