(function(){
  'use strict';
  var D=window.RADAR;if(!D)return;
  var state={q:'',category:'',chain:'',risk:'',watch:false,sort:'rank',detail:null};
  var bySlug={};D.rows.forEach(function(r){bySlug[r.slug]=r});
  function $(id){return document.getElementById(id)} 
  var usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
  function money(n){if(n>=1e9)return '$'+(n/1e9).toFixed(n>=1e10?1:2)+'B';if(n>=1e6)return '$'+(n/1e6).toFixed(n>=1e8?0:1)+'M';if(n>=1e3)return '$'+Math.round(n/1e3)+'K';return usd.format(n)}
  function pct(n){return n===null?'n/a':(n>0?'+' :'')+n.toFixed(1)+'%'}
  function age(d){return d===null?'Unknown':d>=365+(Math.floor(d/365)===1?0:0)?(d/365).toFixed(1)+'y':d+'d'}
  function escape(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[c]})}
  $('top-meta').innerHTML='<span>SNAPSHOT '+escape(D.as_of)+'</span><span>'+D.protocols_scanned+' SCANNED</span>';
  $('snapshot-card').innerHTML='<div class="stat"><span>PROTOCOLS SCANNED</span><b>'+D.protocols_scanned+'</b></div><div class="stat"><span>WATCHLIST COVERED</span><b>'+D.watchlist_size+'/'+D.watchlist_size+'</b></div><div class="stat"><span>BOARD ROWS</span><b>'+D.board_size+'</b></div><div class="stat"><span>LIVE SET ASIDE</span><b>'+D.live_size+'</b></div>';
  var cats=Array.from(new Set(D.rows.map(function(r){return r.category||'Other'}))).sort();
  var chains=Array.from(new Set(D.rows.reduce(function(a,r){return a.concat(r.chains||[])},[]))).sort();
  cats.forEach(function(c){$('category').add(new Option(c,c))});
  chains.forEach(function(c){$('chain').add(new Option(c,c))});
  var params=new URLSearchParams(location.search);
  state.detail=params.get('detail');
  if(params.get('category'))state.category=params.get('category');
  if(params.get('risk')==='watch')state.risk='watch';
  if(params.get('watchlist')==='1')state.watch=true;
  $('category').value=state.category;if(!$('category').value)$('category').selectedIndex=0;
  $('risk').value=state.risk;$('watch').checked=state.watch;
  ['search','category','chain','risk','sort'].forEach(function(id){$(id).addEventListener(id==='search'?'input':'change',function(){
    state[id==='search'?'q':id]=id==='search'?$(id).value:$(id).value;render();
  })});
  $('watch').addEventListener('change',function(){state.watch=this.checked;render()});
  function filtered(){
    var q=state.q.toLowerCase().trim();
    var list=D.rows.filter(function(r){
      if(q){var h=[r.name,r.slug,r.category,(r.chains||[]).join(' ')].join(' ').toLowerCase();if(h.indexOf(q)<0)return false}
      if(state.category&&(r.category||'Other')!==state.category)return false;
      if(state.chain&&(r.chains||[]).indexOf(state.chain)<0)return false;
      if(state.watch&&!r.watchlist)return false;
      if(state.risk==='watch'&&r.risk_flags.length<=1)return false;
      if(state.risk==='lower'&&r.risk_flags.length>2)return false;
      return true;
    });
    list.sort(function(a,b){
      var av,bv;
      if(state.sort==='value'){av=a.implied_value_usd;bv=b.implied_value_usd}
      else if(state.sort==='tvl'){av=a.tvl_usd;bv=b.tvl_usd}
      else if(state.sort==='growth'){av=a.change_7d===null?-1e9:a.change_7d;bv=b.change_7d===null?-1e9:b.change_7d}
      else if(state.sort==='confidence'){av=a.confidence;bv=b.confidence}
      else{return a.rank-b.rank}
      return bv-av||(a.rank-b.rank);
    });
    return list;
  }
  function render(){
    var list=filtered();$('result-count').textContent=list.length;
    var html='';
    list.forEach(function(r){
      var g=r.change_7d===null?'n/a':pct(r.change_7d);var gc=r.change_7d===null?'muted':r.change_7d>=0?'change-pos':'change-neg';
      var watch=r.watchlist?' <span class="badge">WATCH</span>':'';
      html+=`<tr data-slug="${escape(r.slug)}"><td class="rank">${r.rank}</td><td><div class="protocol"><strong>${escape(r.name)}${watch}</strong><span>${escape(r.category||'Other')} / ${escape((r.chains||[]).slice(0,3).join(', ')||'No chains')}</span></div></td><td class="num">${money(r.tvl_usd)}</td><td class="num ${gc}">${g}</td><td class="value">${money(r.implied_value_usd)}</td><td class="ratio">${(r.tvl_usd?r.implied_value_usd/r.tvl_usd:0).toFixed(2)}x</td><td><div class="confidence"><div class="confidence-bar"><i style="width:${r.confidence}%"></i></div><span class="num">${r.confidence}</span></div></td><td><span class="risk-count">${r.risk_flags.filter(function(f){return f.indexOf('DefiLlama')<0}).length}</span></td></tr>`;
    });
    $('body').innerHTML=html||'<tr><td colspan="8" class="muted" style="padding:28px;text-align:center">No protocols match these filters.</td></tr>';
    Array.from($('body').querySelectorAll('tr[data-slug]')).forEach(function(tr){tr.onclick=function(){openDetail(tr.dataset.slug)}});
  }
  function openDetail(slug){
    var r=bySlug[slug];if(!r)return;
    state.detail=slug;history.replaceState(null,'',location.pathname+(location.search||'')+'#detail='+encodeURIComponent(slug));
    var m=r.model;
    var max=1.25;
    var metrics=[
      ['Comparable',m.comparable.comparable_multiple,max],
      ['Haircut',m.haircut,1],
      ['Growth',m.growth_multiplier,1.35],
      ['Age',m.age_multiplier,1.1],
      ['Breadth',m.breadth_multiplier,1.12],
      ['Risk',m.risk_multiplier,1]
    ];
    var html='<h2>'+escape(r.name)+(r.watchlist?' <span class="badge">WATCHLIST</span>':'')+'</h2><div class="detail-sub">'+escape(r.category||'Other')+' / '+escape((r.chains||[]).join(', ')||'No chains')+' / '+escape(r.slug)+'</div>';
    html+='<div class="detail-grid"><div class="detail-card"><span>IMPLIED VALUE</span><b>'+money(r.implied_value_usd)+'</b></div><div class="detail-card"><span>TVL</span><b>'+money(r.tvl_usd)+'</b></div><div class="detail-card"><span>CONFIDENCE</span><b>'+r.confidence+'/100</b></div><div class="detail-card"><span>7D CHANGE</span><b>'+pct(r.change_7d)+'</b></div></div>';
    html+='<h3>Value breakdown</h3><div class="breakdown">';
    metrics.forEach(function(x){html+='<div class="metric"><span>'+x[0]+'</span><div class="bar"><i style="width:'+Math.min(100,x[1]/x[2]*100)+'%"></i></div><span>'+x[1].toFixed(3)+'x</span></div>'});
    html+='</div><p class="muted">Comparable category multiple '+m.comparable.comparable_multiple.toFixed(4)+'x from '+m.comparable.sample_size+' live protocol samples; category median '+m.comparable.category_median.toFixed(4)+'x, global median '+m.comparable.global_median.toFixed(4)+'x. Age: '+(r.age_days===null?'unknown':age(r.age_days))+'.</p>';
    html+='<h3 style="margin-top:16px">Risk flags</h3><ul class="risk-list">'+r.risk_flags.map(function(f){return '<li>'+escape(f)+'</li>'}).join('')+'</ul>';
    html+='<h3 style="margin-top:16px">5-step farm plan</h3><ol class="steps">'+r.farm_steps.map(function(s){var i=s.indexOf(' Cost:');var head=i>0?s.slice(0,i):s;var rest=i>0?s.slice(i+1):'';return '<li><b>'+escape(head)+'</b>'+ (rest?'<span>'+escape(rest)+'</span>':'')+'</li>'}).join('')+'</ol>';
    html+='<p class="muted" style="margin-top:14px">'+escape(r.model.implied_formula)+'. No token, points or profit is promised.</p>';
    $('detail-content').innerHTML=html;$('detail').hidden=false;
  }
  $('close').onclick=function(){state.detail=null;$('detail').hidden=true;history.replaceState(null,'',location.pathname+location.search)};
  render();if(state.detail&&bySlug[state.detail])openDetail(state.detail);
})();
