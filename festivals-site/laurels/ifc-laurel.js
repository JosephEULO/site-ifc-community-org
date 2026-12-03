/* IFC STANDARD (Nov 17, 2026, Joey): design:'classic', logo:'full'.
   Tiers: metal:'gold' for Official Selection and wins, 'silver' for Runner-up, 'bronze' for Honorable Mention.
   Top prize: style:'crest', metal:'gold' (one per festival). Black print version: mode:'black'. */
/* IFC laurel generator: classic round wreath, open top, stems crossing at the base.
   opts: {kicker, lines:[..], fest, year, mode:'gold'|'black', logo:'mark'|'full', design:'round'|'classic'|'medallion', style:'classic'|'crest'|'line', metal:'gold'|'silver'|'bronze'} */
var IFC_LAUREL = (function(){
  var R=Math.PI/180, seq=0;
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function branch(){
    var C=[100,104], r=80, out='', stem=[];
    function pt(t){return [C[0]+r*Math.cos(t*R), C[1]+r*Math.sin(t*R)];}
    for(var t=96;t<=242;t+=3){var p=pt(t);stem.push(p[0].toFixed(1)+' '+p[1].toFixed(1));}
    out+='<path d="M109 189Q98 191 '+stem.join(' L')+'" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
    function leaf(p,v,L,W){
      var a=Math.atan2(v[1],v[0])/R;
      return '<path d="M0 0C'+(L*.25).toFixed(1)+' '+(-W).toFixed(1)+' '+(L*.7).toFixed(1)+' '+(-W*.95).toFixed(1)+' '+L.toFixed(1)+' 0C'+(L*.7).toFixed(1)+' '+(W*.95).toFixed(1)+' '+(L*.25).toFixed(1)+' '+W.toFixed(1)+' 0 0Z" transform="translate('+p[0].toFixed(1)+' '+p[1].toFixed(1)+') rotate('+a.toFixed(1)+')"/>';
    }
    var N=11, a0=38*R;
    for(var i=0;i<N;i++){
      var t=108+i*(234-108)/(N-1), p=pt(t);
      var d=[-Math.sin(t*R), Math.cos(t*R)], o=[Math.cos(t*R), Math.sin(t*R)];
      var s=1-0.45*i/(N-1), L=20*s, W=6*s;
      out+=leaf(p,[d[0]*Math.cos(a0)+o[0]*Math.sin(a0), d[1]*Math.cos(a0)+o[1]*Math.sin(a0)],L,W);
      out+=leaf(p,[d[0]*Math.cos(a0)-o[0]*Math.sin(a0), d[1]*Math.cos(a0)-o[1]*Math.sin(a0)],L*.82,W*.82);
    }
    var te=242, pe=pt(te); out+=leaf(pe,[-Math.sin(te*R), Math.cos(te*R)],11,3.6);
    return out;
  }
  var BR=branch();
  function leafPath(p,v,L,W){
    var a=Math.atan2(v[1],v[0])/R;
    return '<path d="M0 0C'+(L*.25).toFixed(1)+' '+(-W).toFixed(1)+' '+(L*.7).toFixed(1)+' '+(-W*.95).toFixed(1)+' '+L.toFixed(1)+' 0C'+(L*.7).toFixed(1)+' '+(W*.95).toFixed(1)+' '+(L*.25).toFixed(1)+' '+W.toFixed(1)+' 0 0Z" transform="translate('+p[0].toFixed(1)+' '+p[1].toFixed(1)+') rotate('+a.toFixed(1)+')"/>';
  }
  // branch along an ellipse arc from t0 to t1 (degrees), leaves tapering toward t1
  function ellBranch(cx,cy,rx,ry,t0,t1,N,L0,W0,tail){
    var out='', stem=[], step=(t1-t0)/30;
    function pt(t){return [cx+rx*Math.cos(t*R), cy+ry*Math.sin(t*R)];}
    for(var k=0;k<=30;k++){var p=pt(t0+k*step);stem.push(p[0].toFixed(1)+' '+p[1].toFixed(1));}
    out+='<path d="M'+(tail||'')+stem.join(' L')+'" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>';
    var a0=38*R, dir=t1>t0?1:-1;
    for(var i=0;i<N;i++){
      var t=t0+(t1-t0)*(0.08+0.86*i/(N-1)), p=pt(t);
      var d=[-rx*Math.sin(t*R)*dir, ry*Math.cos(t*R)*dir], dl=Math.hypot(d[0],d[1]); d=[d[0]/dl,d[1]/dl];
      var o=[Math.cos(t*R)/rx, Math.sin(t*R)/ry], ol=Math.hypot(o[0],o[1]); o=[o[0]/ol,o[1]/ol];
      var sc=1-0.45*i/(N-1), L=L0*sc, W=W0*sc;
      out+=leafPath(p,[d[0]*Math.cos(a0)+o[0]*Math.sin(a0), d[1]*Math.cos(a0)+o[1]*Math.sin(a0)],L,W);
      out+=leafPath(p,[d[0]*Math.cos(a0)-o[0]*Math.sin(a0), d[1]*Math.cos(a0)-o[1]*Math.sin(a0)],L*.8,W*.8);
    }
    var pe=pt(t1), de=[-rx*Math.sin(t1*R)*dir, ry*Math.cos(t1*R)*dir];
    out+=leafPath(pe,de,L0*.5,W0*.55);
    return out;
  }
  var BR_CLASSIC=ellBranch(84,78,42,66,100,256,10,17,5.2,'93 145 Q86 146 ');
  var BR_MED=ellBranch(100,100,76,76,92,196,7,15,4.6,'');
  function star(x,y,r){var p=[];for(var k=0;k<10;k++){var rr=k%2?r*.45:r, a=(-90+k*36)*R;p.push((x+rr*Math.cos(a)).toFixed(1)+' '+(y+rr*Math.sin(a)).toFixed(1));}return '<path d="M'+p.join(' L')+'Z"/>';}
  function fit(text,size,max){var w=text.length*size*.74; return w>max?' textLength="'+max+'" lengthAdjust="spacingAndGlyphs"':'';}
  function head(o,id,gold,vb){
    var s='<svg class="ifc-laurel ifc-'+(o.design||'round')+'" viewBox="'+vb+'" role="img" aria-label="'+esc([o.kicker].concat(o.lines,[o.fest,o.year]).filter(Boolean).join(' '))+'">';
    if(gold) s+='<defs><linearGradient id="'+id+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE59A"/><stop offset=".45" stop-color="#FCC11A"/><stop offset="1" stop-color="#B07D0A"/></linearGradient></defs>';
    return s;
  }
  var TF='font-family:Cinzel,Trajan Pro,Georgia,serif;font-weight:700', SF='font-family:DM Sans,system-ui,sans-serif;font-weight:700';
  var METALS={gold:['#FFE59A','#FCC11A','#B07D0A','#FCC11A','#E0A812'],silver:['#FFFFFF','#C9CDD2','#7D838A','#D5D9DE','#AEB3B9'],bronze:['#F6CDA5','#C98549','#7A4520','#D99A62','#B5743A']};
  function classic(o,img,id,gold){
    var m=METALS[o.metal||'gold'], style=o.style||'classic', line=style==='line', crest=style==='crest';
    var leaf=gold?(line?m[3]:'url(#'+id+')'):'#111', small=gold?m[3]:'#111', title=gold?'#F4EFE3':'#111', stemC=gold?m[4]:'#111';
    var H=crest?172:150;
    var s='<svg class="ifc-laurel ifc-classic'+(crest?' ifc-crest':'')+'" viewBox="0 0 260 '+H+'" role="img" aria-label="'+esc([o.kicker].concat(o.lines,[o.fest,o.year]).filter(Boolean).join(' '))+'">';
    if(gold) s+='<defs><linearGradient id="'+id+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+m[0]+'"/><stop offset=".45" stop-color="'+m[1]+'"/><stop offset="1" stop-color="'+m[2]+'"/></linearGradient></defs>';
    var g=crest?'<g transform="translate(0 10)">':'<g>';
    if(line) s+=g+'<g fill="none" stroke="'+leaf+'" stroke-width=".9" style="color:'+stemC+'"><g>'+BR_CLASSIC+'</g><g transform="translate(260 0) scale(-1 1)">'+BR_CLASSIC+'</g></g></g>';
    else s+=g+'<g fill="'+leaf+'" style="color:'+stemC+'"><g>'+BR_CLASSIC+'</g><g transform="translate(260 0) scale(-1 1)">'+BR_CLASSIC+'</g></g></g>';
    var logoTag=o.logo==='mark'?'<image href="'+img[gold?'clapGold':'clapBlack']+'" x="106" y="'+(crest?28:16)+'" width="48" height="21.6"/>':'<image href="'+img[gold?'fullColor':'fullBlack']+'" x="113" y="'+(crest?22:6)+'" width="34" height="36"/>';
    var tf=line?'font-family:Cinzel,Trajan Pro,Georgia,serif;font-weight:600':TF;
    if(crest){
      // star arc above the logo
      for(var k=0;k<5;k++){var ang=(-90+(k-2)*16)*R, x=130+44*Math.cos(ang), y=60+44*Math.sin(ang); s+='<g fill="'+small+'">'+star(x,y,k===2?4.2:3.2)+'</g>';}
      s+=logoTag;
      s+='<text x="130" y="80" text-anchor="middle" font-size="12" fill="'+title+'"'+fit(o.fest,12,110)+' style="'+TF+'">'+esc(o.fest)+'</text>';
      if(o.kicker) s+='<text x="130" y="93" text-anchor="middle" font-size="6.2" letter-spacing="2.2" fill="'+small+'" style="'+SF+'">'+esc(o.kicker)+'</text>';
      s+='<text x="130" y="107" text-anchor="middle" font-size="9" letter-spacing="1.5" fill="'+small+'" style="'+TF+'">'+esc(o.year)+'</text>';
      // ribbon banner across the base
      var rib=gold?'url(#'+id+')':'#111', tail=gold?m[2]:'#333', rt=gold?'#1A1405':'#FFFFFF', rp=id+'r';
      s+='<path d="M60 128 L40 131 L48 139 L40 148 L62 146 Z" fill="'+tail+'"/><path d="M200 128 L220 131 L212 139 L220 148 L198 146 Z" fill="'+tail+'"/>';
      s+='<path d="M58 125 Q130 136 202 125 L202 144 Q130 155 58 144 Z" fill="'+rib+'"/>';
      s+='<path id="'+rp+'" d="M64 138.5 Q130 149 196 138.5" fill="none"/>';
      s+='<text font-size="9.5" letter-spacing="1.2" fill="'+rt+'" style="'+TF+'"><textPath href="#'+rp+'" startOffset="50%" text-anchor="middle">'+esc(o.lines.join(' '))+'</textPath></text>';
      return s+'</svg>';
    }
    s+=logoTag;
    var two=o.lines.length>1, size=two?15:19, y0=two?74:82;
    if(o.kicker) s+='<text x="130" y="'+(y0-15)+'" text-anchor="middle" font-size="6.5" letter-spacing="2.4" fill="'+small+'" style="'+SF+'">'+esc(o.kicker)+'</text>';
    o.lines.forEach(function(l,i){ s+='<text x="130" y="'+(y0+i*size*1.18).toFixed(1)+'" text-anchor="middle" font-size="'+size+'" fill="'+title+'"'+fit(l,size,112)+' style="'+tf+'">'+esc(l)+'</text>'; });
    var yb=y0+(o.lines.length-1)*size*1.18;
    s+='<line x1="112" x2="148" y1="'+(yb+9).toFixed(1)+'" y2="'+(yb+9).toFixed(1)+'" stroke="'+small+'" stroke-width=".8"/>';
    s+='<text x="130" y="'+(yb+21).toFixed(1)+'" text-anchor="middle" font-size="6.6" letter-spacing="1.5" fill="'+small+'"'+fit(o.fest,6.6*1.05,100)+' style="'+SF+'">'+esc(o.fest)+'</text>';
    s+='<text x="130" y="'+(yb+33).toFixed(1)+'" text-anchor="middle" font-size="8.5" letter-spacing="1.5" fill="'+small+'" style="'+TF+'">'+esc(o.year)+'</text>';
    return s+'</svg>';
  }
  function medallion(o,img,id,gold){
    var leaf=gold?'url(#'+id+')':'#111', small=gold?'#FCC11A':'#111', title=gold?'#F4EFE3':'#111', ring=gold?'#FCC11A':'#111';
    var s=head(o,id,gold,'0 0 200 200'), arc=id+'a';
    s+='<circle cx="100" cy="100" r="95" fill="none" stroke="'+ring+'" stroke-width="2.4"/><circle cx="100" cy="100" r="89" fill="none" stroke="'+ring+'" stroke-width=".8"/>';
    s+='<path id="'+arc+'" d="M27 100 A73 73 0 0 1 173 100" fill="none"/>';
    s+='<text font-size="9" letter-spacing="2.6" fill="'+small+'" style="'+SF+'"><textPath href="#'+arc+'" startOffset="50%" text-anchor="middle">'+esc(o.fest)+'</textPath></text>';
    s+='<g fill="'+leaf+'" style="color:'+(gold?'#E0A812':'#111')+'"><g>'+BR_MED+'</g><g transform="translate(200 0) scale(-1 1)">'+BR_MED+'</g></g>';
    s+=o.logo==='mark'?'<image href="'+img[gold?'clapGold':'clapBlack']+'" x="72" y="44" width="56" height="25.2"/>':'<image href="'+img[gold?'fullColor':'fullBlack']+'" x="78" y="30" width="44" height="47"/>';
    var two=o.lines.length>1, size=two?14:18, y0=two?112:120;
    if(o.kicker) s+='<text x="100" y="'+(y0-15)+'" text-anchor="middle" font-size="6" letter-spacing="2.2" fill="'+small+'" style="'+SF+'">'+esc(o.kicker)+'</text>';
    o.lines.forEach(function(l,i){ s+='<text x="100" y="'+(y0+i*size*1.18).toFixed(1)+'" text-anchor="middle" font-size="'+size+'" fill="'+title+'"'+fit(l,size,104)+' style="'+TF+'">'+esc(l)+'</text>'; });
    s+='<text x="100" y="168" text-anchor="middle" font-size="9" letter-spacing="1.5" fill="'+small+'" style="'+TF+'">'+esc(o.year)+'</text>';
    return s+'</svg>';
  }
  return function(o, img){
    var id='ifcg'+(++seq), gold=o.mode!=='black';
    if(o.design==='classic') return classic(o,img,id,gold);
    if(o.design==='medallion') return medallion(o,img,id,gold);
    var leafFill=gold?'url(#'+id+')':'#111', small=gold?'#FCC11A':'#111', title=gold?'#F4EFE3':'#111';
    var s='<svg class="ifc-laurel" viewBox="0 0 200 200" role="img" aria-label="'+esc([o.kicker].concat(o.lines,[o.fest,o.year]).filter(Boolean).join(' '))+'">';
    if(gold) s+='<defs><linearGradient id="'+id+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE59A"/><stop offset=".45" stop-color="#FCC11A"/><stop offset="1" stop-color="#B07D0A"/></linearGradient></defs>';
    s+='<g fill="'+leafFill+'" style="color:'+(gold?'#E0A812':'#111')+'"><g>'+BR+'</g><g transform="translate(200 0) scale(-1 1)">'+BR+'</g></g>';
    var tFont='font-family:Cinzel,Trajan Pro,Georgia,serif;font-weight:700', sFont='font-family:DM Sans,system-ui,sans-serif;font-weight:700';
    var y0;
    if(o.logo==='full'){
      s+='<g fill="'+small+'">'+star(90,19,2.8)+star(100,15,3.6)+star(110,19,2.8)+'</g>';
      s+='<image href="'+img[gold?'fullColor':'fullBlack']+'" x="73" y="26" width="54" height="57"/>';
      y0=o.lines.length>1?104:113;
    } else {
      s+='<image href="'+img[gold?'clapGold':'clapBlack']+'" x="76" y="11" width="48" height="21.6"/>';
      if(o.kicker) s+='<text x="100" y="70" text-anchor="middle" font-size="7.5" letter-spacing="2.6" fill="'+small+'" style="'+sFont+'">'+esc(o.kicker)+'</text>';
      y0=o.lines.length>1?97:110;
    }
    var size=o.lines.length>1?(o.logo==='full'?15:18):(o.logo==='full'?19:24), gap=size*1.22;
    o.lines.forEach(function(l,i){ s+='<text x="100" y="'+(y0+i*gap).toFixed(1)+'" text-anchor="middle" font-size="'+size+'" fill="'+title+'"'+fit(l,size,114)+' style="'+tFont+'">'+esc(l)+'</text>'; });
    var yb=y0+(o.lines.length-1)*gap;
    s+='<text x="100" y="'+(yb+20).toFixed(1)+'" text-anchor="middle" font-size="6.8" letter-spacing="1.6" fill="'+small+'"'+fit(o.fest,6.8*1.05,98)+' style="'+sFont+'">'+esc(o.fest)+'</text>';
    s+='<text x="100" y="'+(yb+33).toFixed(1)+'" text-anchor="middle" font-size="9" letter-spacing="1.5" fill="'+small+'" style="'+tFont+'">'+esc(o.year)+'</text>';
    return s+'</svg>';
  };
})();
if(typeof module!=='undefined') module.exports=IFC_LAUREL;
