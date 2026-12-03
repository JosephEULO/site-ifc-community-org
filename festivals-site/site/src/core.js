/* ===== Core: helpers, router, shared pieces ===== */
var $ = function(s,r){return (r||document).querySelector(s);};
var $$ = function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));};
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
var ICON = {
  play:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z"/></svg>',
  pause:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
  next:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 4v16l10-8zM17 4h2v16h-2z"/></svg>',
  star:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17.4l-6.1 3.5 1.5-6.8L2.2 9.5l6.9-.7z"/></svg>',
  up:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
  lock:'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  mic:'<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  micoff:'<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="#FF8A7E" stroke-width="2.2" stroke-linecap="round"><path d="M3 3l18 18M9 9v2a3 3 0 0 0 5 2.2M15 9.3V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11.6 5.3M19 11a7 7 0 0 1-.6 2.8M12 18v3"/></svg>',
  cc:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" stroke-linecap="round"/></svg>',
  full:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  check:'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>'
};
function f(id){return F[id];}
function stateTag(fs){return '<span class="state '+fs.state+'"><i></i>'+esc(fs.stateLabel)+'</span>';}
function art(fs){return '<div class="art"></div>';}
function laurel(w,mode){
  return IFC_LAUREL({kicker:w.kicker,lines:w.lines,fest:w.fl,year:w.year,mode:mode||'gold',logo:'full',design:'classic',style:w.style,metal:w.metal},IFC_IMG);
}
function sw(on,id,label){return '<button type="button" class="switch" role="switch" aria-checked="'+(on?'true':'false')+'" data-sw="'+id+'"><span class="tr"></span>'+(label?'<span>'+label+'</span>':'')+'</button>';}
function money(n){return '$'+(Math.round(n*100)/100).toFixed(n%1?2:0);}

/* countdowns */
function fmtLeft(ms){
  if(ms<=0) return 'now';
  var s=Math.floor(ms/1000), d=Math.floor(s/86400); s-=d*86400;
  var h=Math.floor(s/3600); s-=h*3600; var m=Math.floor(s/60); s-=m*60;
  function p(n){return (n<10?'0':'')+n;}
  return (d?d+'d ':'')+p(h)+':'+p(m)+':'+p(s);
}
var CLOCK_OFFSET = Date.now() - NOW.getTime();
function nowMs(){return Date.now()-CLOCK_OFFSET;}
setInterval(function(){
  $$('[data-cd]').forEach(function(n){n.textContent=fmtLeft(new Date(n.dataset.cd).getTime()-nowMs());});
},1000);

/* toast */
var toastT;
function toast(html){var t=$('#toast');t.innerHTML=html;t.hidden=false;clearTimeout(toastT);toastT=setTimeout(function(){t.hidden=true;},2800);}

/* router */
var ROUTES = {};
var CLEANUP = [];
function route(){
  CLEANUP.forEach(function(fn){try{fn();}catch(e){}}); CLEANUP=[];
  var h=(location.hash||'').replace('#','')||'map';
  var key=h.split('-')[0], arg=h.slice(key.length+1);
  if(!ROUTES[key]){key='map';arg='';}
  var main=$('#main');
  ACTIONS.sw=null;
  main.innerHTML=ROUTES[key].render(arg);
  if(ROUTES[key].mount) ROUTES[key].mount(arg);
  $$('nav.main a').forEach(function(a){
    var on=a.dataset.r===key; if(on) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
  });
  document.title=(ROUTES[key].title?ROUTES[key].title(arg)+' · ':'')+'IFC Festivals';
  var c=$('#cd-tick'); if(c) c.remove();
  $$('[data-cd]').forEach(function(n){n.textContent=fmtLeft(new Date(n.dataset.cd).getTime()-nowMs());});
}
function go(h){if(location.hash==='#'+h) route(); else location.hash=h; window.scrollTo(0,0);}
window.addEventListener('hashchange',function(){route();window.scrollTo(0,0);});

/* global clicks */
var ACTIONS = {};
document.addEventListener('click',function(e){
  var s=e.target.closest('[data-sw]');
  if(s && !s.disabled){var on=s.getAttribute('aria-checked')!=='true';s.setAttribute('aria-checked',on?'true':'false');if(ACTIONS.sw) ACTIONS.sw(s.dataset.sw,on,s);return;}
  var a=e.target.closest('[data-a]');
  if(a){e.preventDefault(); var fn=ACTIONS[a.dataset.a]; if(fn) fn(a.dataset.v,a,e);}
  var sc=e.target.closest('[data-scroll]');
  if(sc){e.preventDefault(); var t=document.getElementById(sc.dataset.scroll); if(t){var y=t.getBoundingClientRect().top+window.scrollY-130; window.scrollTo({top:y,behavior:'smooth'});}
    $$('.fsub a').forEach(function(x){x.classList.toggle('on',x===sc);});}
  var nb=e.target.closest('#menuBtn');
  if(nb){var nav=$('#mainNav');var o=nav.classList.toggle('open');nb.setAttribute('aria-expanded',o?'true':'false');}
  if(e.target.closest('#mainNav a')){$('#mainNav').classList.remove('open');}
  if(e.target.closest('[data-close]')) closeDrawer();
  if(e.target.classList && e.target.classList.contains('drawer-back')) closeDrawer();
});
document.addEventListener('keydown',function(e){if(e.key==='Escape') closeDrawer();});
function openDrawer(html){var b=$('#drawer');b.innerHTML='<div class="drawer" role="dialog" aria-modal="true">'+html+'</div>';b.hidden=false;document.body.style.overflow='hidden';var fb=$('.drawer button, .drawer input',b);if(fb) fb.focus();}
function closeDrawer(){var b=$('#drawer');if(!b||b.hidden) return;b.hidden=true;b.innerHTML='';document.body.style.overflow='';}

/* the QR stand-in is a fixed pattern, not a real code */
function qr(seed){var s='',x=seed||7;for(var i=0;i<81;i++){x=(x*9301+49297)%233280;var corner=(i%9<3&&i<27)||(i%9>5&&i<27)||(i%9<3&&i>53);s+='<i class="'+((corner||x/233280>.5)?'':'o')+'"></i>';}return '<div class="qr" aria-label="Pass code">'+s+'</div>';}
