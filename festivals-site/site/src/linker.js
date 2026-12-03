/* Site preview linker: sends module buttons on this page to the matching page of the site preview. */
(function(){
  function target(mod, what){
    what=(what||'').toLowerCase();
    var fest=/midnight/.test(what)?'midnight':/brooklyn/.test(what)?'brooklyn':/hudson/.test(what)?'hudson':null;
    switch(mod){
      case 'Theater': return 'site.html#theater';
      case 'Passes and Tickets': return /reminder/.test(what)?null:'site.html#passes';
      case 'Submissions':
        if(fest && /rules|waiver/.test(what)) return 'site.html#fest-'+fest;
        if(fest) return 'portal.html#submit';
        return 'site.html#submit';
      case 'Filmmaker Portal': return /sign in/.test(what)?'portal.html#signin':'portal.html#overview';
      case 'Rough Cut Screenings': return /notes/.test(what)?'site.html#roughcut-diner':'site.html#roughcuts';
      case 'Awards': return 'site.html#awards';
      case 'Judging Portal': return 'site.html#judging';
      case 'Dashboard': return 'site.html#dash';
      case 'Live Q&A and chat': return 'site.html#live';
      case 'Festival Home': return 'home.html';
    }
    return null;
  }
  document.addEventListener('click',function(e){
    var o=e.target.closest('[data-open]');
    if(o && document.getElementById('festGrid')){e.preventDefault();e.stopImmediatePropagation();location.href='site.html#fest-'+o.dataset.open;return;}
    var a=e.target.closest('[data-mod]');
    if(!a) return;
    var t=target(a.dataset.mod,a.dataset.what);
    if(!t) return;
    e.preventDefault();e.stopImmediatePropagation();
    location.href=t;
  },true);
})();
