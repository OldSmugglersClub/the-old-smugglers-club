(() => {
"use strict";
const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const arr=v=>Array.isArray(v)?v:[];
const norm=v=>String(v??"").trim().toLowerCase();
const keepSpieltag=v=>String(v??"").replace(/(\d+\.)\s+(Spieltag)/gi,"$1\u00a0$2");
const formatThirtySecondsKicker=v=>esc(keepSpieltag(v)).replace(/(\d+\.)/g,'<span class="logbook-30s-round">$1</span>');
let data=null;
let gameById=new Map();
let teamById=new Map();
let spieltagpunkteDoc=null;
let tippsDoc=null;
let ranglistenverlaufDoc=null;
let currentPending={active:false};

function shown(entry){return (entry?.highlights||[]).filter(h=>h?.anzeigen===true)}
function highlight(entry,type){return shown(entry).find(h=>h.typ===type)}

function isSensationCase(f,limit=25){
 const actual=String(f?.richtigerAusgang||"");
 const most=String(f?.meistGetippt?.ausgang||"");
 const share=f?.richtigeTendenz?.anteil;
 return (actual==="1"||actual==="2")
   && ["1","X","2"].includes(most) && actual!==most
   && Number(f?.abgegeben)>0 && share!=null && share!==""
   && Number.isFinite(Number(share)) && Number(share)>=0 && Number(share)<=limit;
}
function sensationCases(highlightEntry){
 const limit=Number(highlightEntry?.daten?.grenzeProzent ?? 25);
 return arr(highlightEntry?.daten?.faelle).filter(f=>isSensationCase(f,limit));
}
function validSmelledHighlight(entry){
 const h=highlight(entry,"wer-hats-gerochen");
 return h&&sensationCases(h).length?h:null;
}
// Nur Kurzansichten. Ein Rang pro Anlass, Gleichstand nach Belegstärke und Quellreihenfolge.
function selectedStoryCase(entry){
 if(entry?.abgeschlossen!==true)return null;
 const candidates=[];
 function offer(rank,strength,kind,headline,hero,proof,match=null){
  candidates.push({rank,strength,kind,headline,hero,proof,match});
 }
 const ids=new Set(arr(entry.spielIds)), byGame=new Map();
 for(const t of arr(tippsDoc?.tipps)){
  if(!ids.has(t?.spielId))continue;
  if(!byGame.has(t.spielId))byGame.set(t.spielId,[]);
  byGame.get(t.spielId).push(t);
 }
 const goal=x=>Number.isSafeInteger(x)&&x>=0;
 const outcome=(a,b)=>a>b?"1":a<b?"2":"X";
 for(const id of ids){
  const g=gameById.get(id);
  if(!g||g.status!=="beendet"||g.ergebnisNach90MinutenBestaetigt!==true||
     !goal(g.heimtore)||!goal(g.auswaertstore)||!g.heimTeamId||!g.auswaertsTeamId)continue;
  const h=g.heimtore,a=g.auswaertstore,score=h+" : "+a,actual=outcome(h,a);
  const match=[g.heimTeamId,g.auswaertsTeamId], dist=g.tippverteilung;
  const votes=byGame.get(id)||[], n=votes.length;
  const game=(rank,weight,kind,title,proof)=>offer(rank,weight,kind,title,score,proof,match);
  const fallback=h===a?"Remis":outcomeLabel(actual);
  game(0,h+a,"result","Endstand",fallback);
  if(!n||dist?.abgegeben!==n||(dist.verborgen??0)!==0||
    !votes.every(t=>t.status==="abgegeben"&&t.teilnehmerId&&goal(t.heimtore)&&goal(t.auswaertstore))||
    new Set(votes.map(t=>t.teilnehmerId)).size!==n)continue;
  const counts={"1":0,X:0,"2":0};let exact=0;
  for(const t of votes){
   counts[outcome(t.heimtore,t.auswaertstore)]++;
   if(t.heimtore===h&&t.auswaertstore===a)exact++;
  }
  const keys=Object.keys(counts).sort((x,y)=>counts[y]-counts[x]);
  if(!keys.every(k=>dist.tendenzen?.[k]?.anzahl===counts[k]))continue;
  const most=keys[0],top=counts[most],right=counts[actual];
  const lead=top>counts[keys[1]]?most:actual;
  const line=counts[lead]+" von "+n+" tippten "+outcomeLabel(lead);
  const fact=right+" von "+n+" tippten "+outcomeLabel(actual)+" · "+exact+" exakt";
  game(1,h+a,"result",fallback,fact);
  if(n<20)continue;
  if(top>n/2&&right<=n/4&&most!==actual){
   const win=actual!=="X";
   game(win?(top/n>=0.60&&right/n<=0.20?90:64):61,(top-right)/n,"minority",win&&top/n>=0.60&&right/n<=0.20?"Überraschung!":"Gegen den Strom",line+" · "+right+" richtig · "+exact+" exakt");
  }
  if(!exact)game(h+a>=7?82:80,n,"none","Kein einziger Volltreffer!",line+" · Niemand traf exakt");
  if(exact===1)game(75,n,"one","Nur ein Volltreffer!",line+" · 1 exakt");
  if(exact>=2&&exact/n<=0.04)game(55,-exact/n,"rare","Selten exakt",exact+" von "+n+" trafen exakt");
  if(exact>=10&&exact/n>=0.25)game(57,exact/n,"many","Viele Volltreffer",exact+" von "+n+" trafen exakt");
  if(h+a>=7||Math.abs(h-a)>=5)game(h+a>=9?85:63,h+a,"goals",h+a+" Tore",fact);
  if(right/n>=0.9)game(45,right/n,"consensus","Die Crew lag richtig",fact);
 }
 const teams=arr(highlight(entry,"crewduell")?.daten?.teams);
 if(teams.length===2&&teams[0]?.team!==teams[1]?.team&&teams.every(t=>t?.team&&goal(t.punktesumme)&&goal(t.mitglieder)&&t.mitglieder>=5)){
  const [x,y]=teams.map(t=>t.punktesumme/t.mitglieder);
  const gap=Math.abs(x-y),fmt=v=>v.toFixed(2).replace(".",",");
  if(Math.max(x,y)>0&&gap<=0.05+1e-10&&(gap===0||fmt(gap)!=="0,00")){
   const leader=teams[x>y?0:1].team;
   offer(70,-gap,"crew",gap?"Knappes Crewduell":"Gleichstand im Crewduell",gap?fmt(gap):fmt(x),
    gap?leader+" · Vorsprung im Schnitt":"Punkte je Mitglied in beiden Teams");
  }
 }
 const moves=arr(highlight(entry,"kursbewegung")?.daten?.gewinner);
 for(const m of moves){
  if(m?.teilnehmer&&goal(m.vorher)&&goal(m.jetzt)&&m.jetzt>0&&m.vorher-m.jetzt===m.veraenderung&&m.veraenderung>=10)
   offer(68,m.veraenderung,"move","Sprung nach vorn","+"+m.veraenderung,m.teilnehmer+" · von Platz "+m.vorher+" auf "+m.jetzt);
 }
 const rows=captainTopFour(entry)||[];
 if(highlight(entry,"kapitaene")&&rows.length>=2&&rows[0].punkte-rows[1].punkte>=5)
  offer(67,rows[0].punkte-rows[1].punkte,"solo","Allein an der Spitze",String(rows[0].punkte),rows[0].teilnehmer+" · "+(rows[0].punkte-rows[1].punkte)+" Punkte Vorsprung");
 return candidates.sort((a,b)=>b.rank-a.rank||b.strength-a.strength)[0]||null;
}
function teaserNames(story){
 return story.match.map(id=>story.kind==="minority"?teamDisplayName(id):teamById.get(id)?.kurzname||teamDisplayName(id));
}
function firstTipperName(rows){
 const first=arr(rows).map(x=>x?.teilnehmer).find(Boolean);
 return first?String(first):"";
}

function anyHighlight(entry,type){return arr(entry?.highlights).find(h=>h?.typ===type)}
function totalExact(entry){
 const galley=anyHighlight(entry,"zahlen-aus-der-kombuese")?.daten||{};
 const value=Number(galley.exakt);
 return Number.isFinite(value)&&value>=0?value:null;
}
function startStat(entry,type){
 const h=highlight(entry,type),d=h?.daten||{};
 if(!h)return null;
 if(type==="kapitaene"){
  const result=captainResult(entry,d);
  const n=result.winners.length;
  return n&&result.points>0?{label:"Spieltagsspitze",value:n,copy:n===1?"ein Spieltagssieger":"punktgleiche Spieltagssieger"}:null;
 }
 if(type==="gegen-den-strom"){
  const value=Number(d.richtigeTendenz?.anzahl||0);
  return {label:"Gegen den Strom",value,copy:value===1?"lag richtig":"lagen richtig"};
 }
 if(type==="volltreffer"){
  const value=totalExact(entry);
  if(value===null)return null;
  return {label:"Volltreffer",value,copy:value===1?"exakter Ergebnistipp":"exakte Ergebnistipps"};
 }
 return null;
}
function teamDisplayName(id){
 const key=String(id||"");
 const team=teamById.get(key);
 if(team?.name)return String(team.name);
 return key?key.split("-").map(part=>part?part.charAt(0).toUpperCase()+part.slice(1):part).join(" "):"Team offen";
}
// Bind both crests to the highlighted fixture, never to the first game of a round.
function clubPair(ids,content){
 if(!Array.isArray(ids)||ids.length!==2||!ids[0]||!ids[1]||ids[0]===ids[1])return content;
 const paths=ids.map(id=>teamById.get(String(id))?.logo);
 if(!paths.every(path=>typeof path==="string"&&/^(?:\.\/)?assets\/team-logos\/original\/[^/?#]+\.(?:png|svg|webp|jpe?g)$/i.test(path)))return content;
 const crest=i=>`<img class="lb-club-crest" width="100" height="100" alt="" aria-hidden="true" decoding="async" src="${esc(paths[i])}">`;
 return `<div class="lb-fixture">${crest(0)}${content}${crest(1)}</div>`;
}
function handleCrestError(event){
 const image=event.target;
 if(!image?.classList?.contains("lb-club-crest"))return;
 const pair=image.closest(".lb-fixture");
 if(pair)pair.replaceWith(pair.children[1]);
}
function storyFromEntry(entry,selected=selectedStoryCase(entry)){
 if(entry?.abgeschlossen!==true)return null;
 if(selected)return {match:selected.match,kicker:selected.headline,title:selected.match?teaserNames(selected).join(" gegen ")+" · "+selected.hero:selected.hero,text:selected.proof};
 const h=highlight(entry,"kapitaene");
 if(!h)return null;
 const result=captainResult(entry,h.daten||{}),n=result.winners.length;
 if(!n||result.points<=0)return null;
 return {title:n===1?"Ein Spieltagssieger":"Geteilte Spieltagsspitze",text:n+" Tipper"+" · "+result.points+" Punkte"};
}
function thirtySecondsCompletedHtml(entry,withPreviousLabel=false){
 if(!entry)return '<div class="logbook-30s-empty">Noch kein abgeschlossener Spieltag für die Kurzfassung vorhanden.</div>';
 const stats=[startStat(entry,"kapitaene"),startStat(entry,"gegen-den-strom"),startStat(entry,"volltreffer")].filter(Boolean);
 const story=storyFromEntry(entry);
 if(!stats.length&&!story)return '<div class="logbook-30s-empty">Für diesen Spieltag liegen noch keine freigegebenen Kurzmeldungen vor.</div>';
 const previous=withPreviousLabel?'<div class="logbook-30s-previous-label"><span class="logbook-kicker">Zuletzt abgeschlossen</span></div>':'';
 return `${previous}<div class="logbook-30s-head"><span class="logbook-kicker">${formatThirtySecondsKicker(entry.bezeichnung||entry.runde||"Letzter Spieltag")}</span></div>${stats.length?`<div class="logbook-30s-stats">${stats.map(stat=>`<article class="logbook-30s-stat"><span>${esc(stat.label)}</span><strong>${Number(stat.value).toLocaleString("de-DE")}</strong><small>${esc(stat.copy)}</small></article>`).join("")}</div>`:""}${story?clubPair(story.match,`<article class="logbook-30s-story"><span>${esc(story.kicker||"Die Geschichte des Spieltags")}</span><strong>${esc(story.title)}</strong><p>${esc(story.text)}</p></article>`):""}`;
}
// TEST2v2: zwei durchgaengige Spieltags-Rueckblickbloecke, bezogen auf die Spieltermine.
// Dienstag-Donnerstag = europaeische Spielwoche, Freitag-Montag = verlaengertes Wochenende.
// Uebergreifende Zeitraeume werden nach dem juengsten *abgeschlossenen* Spieldatum gewaehlt.
function storyBlock(dateStr){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr||"")))return null;
 const date=new Date(`${dateStr}T12:00:00Z`);
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==dateStr)return null;
 const day=date.getUTCDay();
 const weekend=(day===5||day===6||day===0||day===1);
 const startOffset=weekend?(day===0?-2:day===1?-3:day===6?-1:0):(day===2?0:day===3?-1:-2);
 date.setUTCDate(date.getUTCDate()+startOffset);
 const from=date.toISOString().slice(0,10);
 date.setUTCDate(date.getUTCDate()+(weekend?3:2));
 return {key:from,from,to:date.toISOString().slice(0,10),isWeekend:weekend};
}
function eventLastDate(entry){
 const days=arr(entry?.spielIds).map(id=>gameById.get(id)).filter(Boolean)
  .map(g=>String(g.datum||g.datumVon||"").slice(0,10))
  .filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
 return days.at(-1)||null;
}
function weekendCardsHtml(entries){
 const completed=arr(entries).filter(e=>e?.abgeschlossen===true).map(e=>({entry:e,lastDate:eventLastDate(e)})).filter(x=>x.lastDate);
 if(!completed.length)return null;
 const lastDate=completed.reduce((max,x)=>x.lastDate>max?x.lastDate:max,"");
 const activeBlock=storyBlock(lastDate);
 if(!activeBlock)return null;
 const chosen=completed.filter(x=>{
  const block=storyBlock(x.lastDate);
  return block&&block.key===activeBlock.key&&block.isWeekend===activeBlock.isWeekend;
 });
 const uniq=[...new Map(chosen.map(x=>[x.entry.id,x.entry])).values()];
 uniq.sort((a,b)=>String(a.wettbewerb).localeCompare(String(b.wettbewerb),'de')||String(a.runde).localeCompare(String(b.runde),'de'));
 const toDay=iso=>`${iso.slice(8,10)}.${iso.slice(5,7)}.${iso.slice(0,4)}`;
 // Mobile: Label und zusammenhaengendes Datum getrennt rendern, Desktop bleibt einzeilig.
 const blockLabel=activeBlock.isWeekend?"Wochenend-Rueckblick":"Spieltags-Rückblick";
 const blockDates=`${toDay(activeBlock.from)}–${toDay(activeBlock.to)}`;
 const title=`<span class="logbook-weekend-label">${esc(blockLabel)}</span><span class="logbook-weekend-divider" aria-hidden="true"> · </span><span class="logbook-weekend-dates">${esc(blockDates)}</span>`;
 const cards=uniq.map(entry=>{
  const selected=selectedStoryCase(entry);
  const link=`./logbuch.html?ansicht=geschichte&amp;logbuchId=${encodeURIComponent(entry.id)}`;
  let hero="✓",headline="Spieltagsrückblick",detail="",theme=validSmelledHighlight(entry)||highlight(entry,"gegen-den-strom")?"sensation":highlight(entry,"kapitaene")?"captains":"story";
  if(selected){
   hero=esc(selected.hero);headline=esc(selected.headline);
   if(selected.match){
    const [home,away]=teaserNames(selected);
    detail=`<div class="logbook-poster-match">${esc(home)} <span>gegen</span> ${esc(away)}</div>`;

   }
   const proof=selected.proof.split(" · ").map(s=>esc(s).replace(/^(\d+(?: von \d+)?)/,"<strong>$1</strong>")).join(' <span aria-hidden="true">·</span> ');
   detail+=`<div class="logbook-poster-proof">${proof}</div>`;
  }else{
   const stat=startStat(entry,"kapitaene");
   if(stat){
    const result=captainResult(entry,highlight(entry,"kapitaene").daten||{});
    hero=String(stat.value);headline=stat.value===1?"Ein Spieltagssieger":"Geteilte Spieltagsspitze";
    detail=`<div class="logbook-poster-proof"><strong>${result.points}</strong> Punkte · beste Spieltagsleistung</div>`;

   }
  }
  // Lange Wettbewerbsnamen als ganze Woerter erhalten: nie willkuerlich mitten in "El Clasico" trennen.
  const rawCompetition=keepSpieltag(entry.bezeichnung||entry.runde||entry.wettbewerb||"Spieltag");
  // Nur unmittelbar doppelt vorhandene Wettbewerbsbezeichnungen entfernen.
  const competition=esc(rawCompetition.replace(/^(Piratenkodex)\s+\1(?=\s|$)/i,"$1"));
  return `<article class="logbook-weekend-card logbook-weekend-card--${theme}"><div class="logbook-poster-top"><span class="logbook-poster-competition">${competition}</span><span class="logbook-poster-symbol" aria-hidden="true">✦</span></div>${clubPair(selected?.match,`<div class="logbook-poster-center"><span class="logbook-poster-headline">${headline}</span><strong class="logbook-poster-hero">${hero}</strong>${detail}</div>`)}<a class="logbook-weekend-link" href="${link}" aria-label="Die Geschichte dahinter – ${competition}">Die Geschichte dahinter <span aria-hidden="true">›</span></a></article>`;
 }).join("");
 const gridClass=uniq.length===1?" logbook-weekend-grid--single":uniq.length===2?" logbook-weekend-grid--double":"";
 const hint=uniq.length>1?'<p class="logbook-block-swipe-hint">Weitere Wettbewerbe: Karten seitlich wischen</p>':"";
 return {html:`<div class="logbook-weekend-title">${title}</div><div class="logbook-weekend-grid${gridClass}" aria-label="Wettbewerbsrueckblicke">${cards}</div>${hint}`,isWeekend:activeBlock.isWeekend};
}
function renderThirtySeconds(entry,pending,regular){
 const host=$("#logbook-30s"); if(!host) return;
 // Die ausfuehrliche Logbuch-Seite behaelt ihren bisherigen Einzelrueckblick.
 if($(".logbook-teaser")){
  const weekend=weekendCardsHtml(regular||data?.logbuecher);
  if(weekend){
   const heading=document.getElementById("logbook-30s-title");
   if(heading)heading.textContent=weekend.isWeekend?"Die Geschichten des Wochenendes":"Die Geschichten zur Europapokal-Woche";
   host.innerHTML=weekend.html;return;
  }
 }
 const completed=thirtySecondsCompletedHtml(entry,Boolean(pending?.active&&entry));
 if(pending?.active){
  host.innerHTML=`<div class="logbook-30s-pending"><span class="logbook-kicker">${esc(pending.kicker)}</span><strong>${esc(keepSpieltag(pending.title))}</strong><p>${esc(pending.text)}</p>${pending.detail?`<small>${esc(pending.detail)}</small>`:""}</div>${completed}`;
  return;
 }
 host.innerHTML=completed;
}

function shortNames(rows,max=8){
 const names=(rows||[]).map(x=>x.teilnehmer).filter(Boolean);
 return names.slice(0,max).map(n=>`<span class="lb-name">${esc(n)}</span>`).join("")+
   (names.length>max?`<span class="lb-name">+${names.length-max} weitere</span>`:"");
}
// Kapitaene: aus den unveraenderten Punkten der abgeschlossenen Spieltagsrangliste.
// Mindestens vier Tipper; bei Punktgleichstand am vierten Rang alle Gleichplatzierten.
// Die Reihenfolge innerhalb gleicher Punktzahl bleibt wie in der Quellrangliste.
function captainTopFour(entry){
 const block=arr(spieltagpunkteDoc?.spieltage).find(x=>x?.id===entry?.id&&x?.abgeschlossen===true);
 if(!block)return null;
 const seen=new Set();
 const rows=arr(block.rangliste).filter(r=>{
   if(!r?.teilnehmerId||!r?.teilnehmer||typeof r.punkte!=="number"||!Number.isFinite(r.punkte))return false;
   const id=String(r.teilnehmerId);if(seen.has(id))return false;seen.add(id);return true;
 }).map((r,i)=>({...r,_originalIndex:i}));
 if(!rows.length)return null;
 rows.sort((a,b)=>b.punkte-a.punkte||a._originalIndex-b._originalIndex);
 const cutoff=rows[Math.min(3,rows.length-1)].punkte;
 return rows.filter((r,i)=>i<4||r.punkte===cutoff);
}
// Nur punktgleiche Bestplatzierte sind gemeinsame Spieltagssieger.
// Die Kapitaensauswahl (Top 4 inklusive Gleichstand an der Grenze) bleibt separat.
function captainResult(entry,d){
 const displayed=captainTopFour(entry)||arr(d.tipper);
 const valid=displayed.filter(r=>r&&Number.isFinite(Number(r.punkte))&&r.teilnehmer);
 const max=valid.length?Math.max(...valid.map(r=>Number(r.punkte))):Number(d.punkte||0);
 const winners=valid.filter(r=>Number(r.punkte)===max);
 const count=valid.length||Number(d.anzahl||0);
 const points=Number.isFinite(max)?max:0;
 return {displayed, winners, count, points};
}
function captainSummary(entry,d){
 const result=captainResult(entry,d);
 const n=result.winners.length;
 const names=result.winners.map(r=>esc(r.teilnehmer));
 const leading=n===1?`${names[0]} erzielt mit ${result.points} Punkten die beste Spieltagsleistung.`
   :n===2?`${names.join(' und ')} teilen sich mit jeweils ${result.points} Punkten die beste Spieltagsleistung.`
   :n>2?`<strong>${n} Tipper</strong> teilen sich mit jeweils ${result.points} Punkten die beste Spieltagsleistung.`
   :`Die beste Spieltagsleistung lag bei ${result.points} Punkten.`;
 const overview=result.count===1?'Der bestplatzierte Tipper im Überblick.':`Die ${result.count} bestplatzierten Tipper im Überblick.`;
 return {result, html:`${leading} ${overview}`};
}
function outcomeLabel(v){return v==="1"?"Heimsieg":v==="2"?"Auswärtssieg":"Remis"}

function renderHighlight(h,entry){
 const d=h.daten||{};
 if(h.typ==="kapitaene"){
   const text=captainSummary(entry,d).html;
   const leaders=captainTopFour(entry);
   const leaderNames=leaders?leaders.map(r=>`<span class="lb-name"><span class="lb-captain-name">${esc(r.teilnehmer)}</span><span class="lb-captain-points">${Number(r.punkte).toLocaleString("de-DE")} P.</span></span>`).join(""):shortNames(d.tipper);
   return `<article class="lb-highlight lb-highlight--wide lb-highlight--captains"><h3>Kapitäne des Spieltags</h3><p>${text}</p><div class="lb-names">${leaderNames}</div></article>`;
 }
 if(h.typ==="gegen-den-strom"){
   const home=teamDisplayName(d.heimTeam),away=teamDisplayName(d.auswaertsTeam);
   const right=Number(d.richtigeTendenz?.anzahl||0),majority=Number(d.meistGetippt?.anzahl||0),exact=Number(d.exakt||0);
   const result=d.ergebnis?` · ${esc(d.ergebnis)}`:"";
   const names=shortNames(d.richtigeTendenz?.tipper);
   return `<article class="lb-highlight lb-highlight--hero"><h3>Gegen den Strom</h3><p><strong>${esc(home)} – ${esc(away)}${result}</strong><br><strong>${right} ${right===1?"Smuggler":"Smuggler"}</strong> ${right===1?"tippte":"tippten"} gegen die größte Tippgruppe und ${right===1?"lag":"lagen"} richtig. ${majority} setzten auf ${esc(outcomeLabel(d.meistGetippt?.ausgang))}. ${exact} ${exact===1?"Tipp traf":"Tipps trafen"} das Ergebnis exakt.</p>${names?`<div class="lb-names">${names}</div>`:""}<div class="lb-scoreline"><div><strong>${Number(d.tippverteilung?.["1"]||0)}</strong><span>Heimsieg</span></div><div><strong>${Number(d.tippverteilung?.X||0)}</strong><span>Remis</span></div><div><strong>${Number(d.tippverteilung?.["2"]||0)}</strong><span>Auswärtssieg</span></div></div></article>`;
 }
 if(h.typ==="wer-hats-gerochen"){
   const cases=sensationCases(h);
   if(!cases.length)return "";
   return `<article class="lb-highlight lb-highlight--wide lb-highlight--smelled"><h3>Wer hat’s gerochen?</h3>${cases.map((f,caseIndex)=>{
     const r=f.richtigeTendenz||{};
     const sorted=arr(r.tipper).map((x,idx)=>({x,idx})).sort((a,b)=>(Number(Boolean(b.x?.exakt))-Number(Boolean(a.x?.exakt)))||(a.idx-b.idx)).map(row=>row.x);
     const shownTipper=sorted.slice(0,5),rest=Math.max(0,sorted.length-shownTipper.length);
     const rows=shownTipper.map(x=>`
       <tr>
         <td class="lb-smelled-name">${esc(x.teilnehmer)}</td>
         <td class="lb-smelled-tip">${esc(x.tipp)}</td>
         <td class="lb-smelled-hit"><span class="lb-hit-badge ${x.exakt?"is-exact":"is-tendency"}"><span class="lb-hit-label lb-hit-label--desktop">${x.exakt?"Sensation exakt":"Tendenz richtig"}</span><span class="lb-hit-label lb-hit-label--mobile">${x.exakt?"Exakt":"Tendenz"}</span></span></td>
       </tr>`).join("");
     const more=rest?`<div class="lb-smelled-more">+${rest} ${rest===1?"weiterer Tipper":"weitere Tipper"}</div>`:"";
     return `<section class="lb-sensation-case">
       ${cases.length>1?`<div class="lb-sensation-number">Überraschung ${caseIndex+1}</div>`:""}
       <p><strong>${esc(teamDisplayName(f.heimTeam))} – ${esc(teamDisplayName(f.auswaertsTeam))} · ${esc(f.ergebnis||"")}</strong><br>Nur <strong>${Number(r.anzahl||0)} von ${Number(f.abgegeben||0)} Tippern</strong> (${Number(r.anteil||0).toLocaleString("de-DE",{maximumFractionDigits:1})} %) hatten den ${esc(outcomeLabel(f.richtigerAusgang))} auf dem Zettel. Die Mehrheit tippte auf ${esc(outcomeLabel(f.meistGetippt?.ausgang))}.</p>
       <div class="lb-smelled-table-wrap">
         <table class="lb-smelled-table">
           <thead><tr><th>Tipper</th><th>Tipp</th><th>Wertung</th></tr></thead>
           <tbody>${rows}</tbody>
         </table>
         ${more}
       </div>
     </section>`;
   }).join("")}</article>`;
 }
 if(h.typ==="volltreffer"){
   const total=totalExact(entry),best=Number(d.maxExakt||0),leaders=Number(d.anzahl||arr(d.tipper).length||0);
   const totalText=total===null?"Die Gesamtzahl der exakten Ergebnistipps ist für diesen Eintrag nicht belastbar hinterlegt.":`Insgesamt gab es <strong>${total} ${total===1?"exakten Ergebnistipp":"exakte Ergebnistipps"}</strong>.`;
   const leaderText=leaders===1?`${esc(firstTipperName(d.tipper)||"Ein Tipper")} sammelte mit <strong>${best}</strong> die meisten Volltreffer.`:`<strong>${leaders} Tipper</strong> teilten sich mit je <strong>${best}</strong> die meisten Volltreffer.`;
   return `<article class="lb-highlight lb-highlight--volltreffer"><h3>Treffsicherster Smuggler</h3><p>${totalText} ${leaderText}</p><div class="lb-names">${shortNames(d.tipper)}</div></article>`;
 }
 if(h.typ==="crewduell"){
   const teams=d.teams||[]; const a=teams[0],b=teams[1];
   return `<article class="lb-highlight lb-highlight--crew">
     <div class="lb-crew-head">
       <h3>Crewduell</h3>
       <p>${d.sieger?`<strong>${esc(d.sieger)}</strong> gewinnt das Crewduell.`:"Das Crewduell endet unentschieden."}</p>
     </div>
     <div class="lb-crew-visual" aria-hidden="true"></div>
     ${a&&b?`<div class="lb-crew-scorebar">
       <div class="lb-crew-side lb-crew-side--left">
         <span>${esc(a.team)}</span>
         <strong>${Number(a.durchschnitt||0).toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2})}</strong>
       </div>
       <div class="lb-crew-vs">vs.</div>
       <div class="lb-crew-side lb-crew-side--right">
         <strong>${Number(b.durchschnitt||0).toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2})}</strong>
         <span>${esc(b.team)}</span>
       </div>
     </div>
     <div class="lb-crew-scorelabel">Durchschnittspunkte</div>`:""}
     
   </article>`;
 }
 if(h.typ==="kursbewegung"){
   return courseMovementCard(entry);
 }
 if(h.typ==="zahlen-aus-der-kombuese") return `<article class="lb-highlight lb-highlight--wide lb-highlight--galley"><h3>Zahlen aus der Kombüse</h3><div class="lb-galley-grid"><div><strong>${Number(d.abgegeben||0)}</strong><span>Abgaben</span></div><div><strong>${Number(d.nichtAbgegeben||0)}</strong><span>Nichtabgaben</span></div><div><strong>${Number(d.exakt||0)}</strong><span>Volltreffer</span></div><div><strong>${Number(d.differenz||0)}</strong><span>Tordifferenz</span></div><div><strong>${Number(d.tendenz||0)}</strong><span>Tendenz</span></div></div></article>`;
 return "";
}


function cocoLogbookCard(entry){
 const ids=arr(entry?.spielIds).filter(Boolean);
 if(!ids.length||!window.CocoOracle)return "";
 const games=ids.map(id=>gameById.get(id)).filter(Boolean).filter(g=>Number.isFinite(g?.heimtore)&&Number.isFinite(g?.auswaertstore));
 if(!games.length)return "";
 let tendency=0,exact=0;
 for(const g of games){
   const ev=window.CocoOracle.evaluate(window.CocoOracle.predict(g.id),g.heimtore,g.auswaertstore);
   if(ev.tendencyHit)tendency+=1;
   if(ev.exact)exact+=1;
 }
 const quote=(tendency/games.length*100).toFixed(1).replace(".",",");
 return `<article class="lb-highlight lb-highlight--coco"><h3>Cocos Seemannsgarn</h3><p>So schlug sich das Orakel in diesem abgeschlossenen Wertungsblock.</p><div class="lb-scoreline"><div><strong>${tendency}/${games.length}</strong><span>Tendenztreffer</span></div><div><strong>${exact}</strong><span>Volltreffer</span></div><div><strong>${quote} %</strong><span>Trefferquote</span></div></div></article>`;
}
function renderHighlightsWithCoco(entry){
 const rows=[];
 let inserted=false;
 const highlights=shown(entry);
 highlights.sort((a,b)=>Number(b?.typ==="zahlen-aus-der-kombuese")-Number(a?.typ==="zahlen-aus-der-kombuese"));
 const crewHighlight=highlights.find(h=>h?.typ==="crewduell");
 const movementHighlight=highlights.find(h=>h?.typ==="kursbewegung");
 const form=formCrewCard(entry);
 const bilanz=spieltagBilanzCard(entry);
 const stackMovement=Boolean(crewHighlight&&form);
 for(const h of highlights){
   if(stackMovement&&h?.typ==="kursbewegung")continue;
   const rendered=renderHighlight(h,entry);
   if(!rendered)continue;
   if(h?.typ==="crewduell"&&stackMovement){
     const movement=movementHighlight?renderHighlight(movementHighlight,entry):"";
     rows.push(`<div class="lb-highlight-stack">${rendered}${movement}${bilanz}</div>`);
     rows.push(form);
   }else{
     rows.push(rendered);
   }
   if(h?.typ==="volltreffer"){
     const coco=cocoLogbookCard(entry);
     if(coco){rows.push(coco);inserted=true;}
   }
 }
 // Auch bei künftigen Eventtypen ohne Crewduell/ohne Kursbewegung: Form und Bilanz anzeigen.
 if(!stackMovement){
   if(form)rows.push(form);
   if(bilanz)rows.push(bilanz);
 }
 if(!inserted){
   const coco=cocoLogbookCard(entry);
   if(coco)rows.push(coco);
 }
 return rows.join("");
}

// TEST7: Bilanz ausschließlich aus dem eindeutig zugeordneten, abgeschlossenen Spieltag.
// Keine aus unterschiedlichen Galley-Teilwerten abgeleiteten Teilnahmequoten.
function spieltagBilanzCard(entry){
 const block=arr(spieltagpunkteDoc?.spieltage).find(x=>x?.id===entry?.id&&x?.abgeschlossen===true);
 if(!block)return "";
 const rows=arr(block.rangliste).filter(r=>r?.teilnehmerId&&typeof r.punkte==="number"&&Number.isFinite(r.punkte));
 const uniqueIds=new Set(rows.map(r=>String(r.teilnehmerId)));
 if(!rows.length||uniqueIds.size!==rows.length)return "";
 const total=rows.reduce((sum,r)=>sum+r.punkte,0);
 const games=new Set(arr(entry?.spielIds).filter(Boolean));
 if(!games.size)return "";
 // Nur echte, gültige Einzel-Tippabgaben zählen. Ein Teilnehmer ohne abgegebenen Tipp
 // bleibt im Gesamtpunktewert enthalten, darf aber nicht den Tipper-Durchschnitt senken.
 const validTips=arr(tippsDoc?.tipps).filter(t=>games.has(t?.spielId)
   &&t?.status==="abgegeben"
   &&Number.isInteger(t?.heimtore)&&Number.isInteger(t?.auswaertstore)
   &&t?.teilnehmerId);
 const activeIds=new Set(validTips.map(t=>String(t.teilnehmerId)));
 if(!activeIds.size)return "";
 const average=total/activeIds.size;
 const de=n=>Number(n).toLocaleString("de-DE");
 const metric=(name,value,note)=>`<div class="lb-bilanz-metric"><span>${name}</span><strong>${value}</strong><small>${note}</small></div>`;
 return `<article class="lb-highlight lb-highlight--bilanz">
  <h3>Spieltagsbilanz</h3>
  <p class="lb-bilanz-intro">Das Ergebnis dieses abgeschlossenen Spieltags auf einen Blick.</p>
  <div class="lb-bilanz-grid">
    ${metric("Spiele",de(games.size),"abgeschlossen")}
    ${metric("Tipper",de(activeIds.size),"mit Tippabgabe")}
    ${metric("Gesamtpunktzahl",de(total),"Punkte aller Teilnehmer zusammen")}
    ${metric("Punktedurchschnitt",average.toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2}),"Punkte je aktivem Tipper")}
  </div>
 </article>`;
}

function completedForEntry(entry){
 const completed=arr(spieltagpunkteDoc?.spieltage).filter(x=>x?.abgeschlossen===true);
 const index=completed.findIndex(x=>x?.id===entry?.id);
 return index<0?[]:completed.slice(Math.max(0,index-2),index+1);
}
function formCrewCard(entry){
 const blocks=completedForEntry(entry);
 if(!blocks.length||!tippsDoc||!Array.isArray(tippsDoc.tipps))return "";
 // Form nach tatsächlich erzielten Punkten der letzten bis zu drei Wertungsblöcke.
 // Rangplätze sind nur Zusatzinformation, kein Sortierkriterium.
 const grouped=new Map();
 blocks.forEach(block=>{
   const relatedLog=arr(data?.logbuecher).find(x=>x?.id===block.id&&x?.abgeschlossen===true);
   const gameIds=new Set(arr(relatedLog?.spielIds).filter(Boolean));
   const tippedIds=new Set(arr(tippsDoc?.tipps).filter(t=>gameIds.has(t?.spielId)
     &&t?.status==="abgegeben"&&Number.isInteger(t?.heimtore)&&Number.isInteger(t?.auswaertstore)
     &&t?.teilnehmerId).map(t=>String(t.teilnehmerId)));
   const people=arr(block?.rangliste).filter(r=>r?.teilnehmerId&&Number.isFinite(Number(r?.punkte)));
   people.forEach(r=>{
     const id=r.teilnehmerId;
     const rank=Number(r?.spieltagsplatzierung??r?.platz);
     const tipped=tippedIds.has(String(id));
     const row=grouped.get(id)||{id,name:r?.teilnehmer||id,total:0,ranks:[],appearances:0,tippedCount:0};
     row.name=r?.teilnehmer||row.name;
     row.total+=Number(r.punkte);
     row.ranks.push(Number.isFinite(rank)&&rank>=1?rank:null);
     row.appearances++;
     if(tipped)row.tippedCount++;
     grouped.set(id,row);
   });
 });
 // Vergleichsbasis: Daten in allen betrachteten Wertungsblöcken vorhanden.
 const eligible=[...grouped.values()].filter(r=>r.appearances===blocks.length).map(r=>({
   ...r,
   avgRank:r.ranks.every(x=>x!==null)?r.ranks.reduce((a,b)=>a+b,0)/r.ranks.length:null,
   change:r.ranks[0]!==null&&r.ranks[r.ranks.length-1]!==null?r.ranks[0]-r.ranks[r.ranks.length-1]:null
 }));
 const strongest=[...eligible].sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,"de")).slice(0,5);
 const bestIds=new Set(strongest.map(r=>r.id));
 // Flop 5 nur unter Tippern, die in den letzten 3 Spieltagen mindestens einmal tatsächlich abgegeben haben.
 const weakestPool=[...eligible].filter(r=>r.tippedCount>0&&!bestIds.has(r.id));
 const weakest=weakestPool.sort((a,b)=>a.total-b.total||a.name.localeCompare(b.name,"de")).slice(0,5);
 const group=(title,rows,kind)=>`<div class="lb-form-section lb-form-section--${kind}"><h4>${title}</h4><div class="lb-form-list">${rows.map((r,index)=>{
   const move=r.change===null?"kein Rangvergleich":r.change>0?`▲ ${r.change} Plätze`:r.change<0?`▼ ${Math.abs(r.change)} Plätze`:"= 0 Plätze";
   const place=r.avgRank===null?"Ø Platz unbekannt":`Ø Platz ${(Math.round(r.avgRank*10)/10).toLocaleString("de-DE")}`;
   return `<div class="lb-form-row"><span class="lb-form-rank">${index+1}.</span><strong title="${esc(r.name)}">${esc(r.name)}</strong><span class="lb-form-stats"><b>${r.total.toLocaleString("de-DE")} Punkte</b><small>${place} · ${move}</small></span></div>`;
 }).join("")}</div></div>`;
 const labels=blocks.map(b=>esc(b.bezeichnung||b.runde||b.wettbewerb)).join(" · ");
 return `<article class="lb-highlight lb-highlight--form"><h3>Form der Crew</h3>
 <p class="lb-form-lead">${blocks.length} letzte abgeschlossene Spieltage – alle Wettbewerbe.</p>
 ${group("Beste Form – Top 5",strongest,"best")}
 ${group("Schwächste Form – Flop 5",weakest,"worst")}
 <p class="lb-form-explain">Form = Summe der Punkte aus ${blocks.length} Spieltagen. Flop 5 nur mit mindestens 1 abgegebenem Tipp. Ø Platz und ▲/▼ zeigen nur die Platzentwicklung.</p>
 <details class="lb-form-context"><summary>Gewertete Spieltage</summary><p>${labels}</p></details>
 </article>`;
}
function courseMovementCard(entry){
 const logs=arr(data?.logbuecher).filter(x=>x?.abgeschlossen===true);
 const index=logs.findIndex(x=>x?.id===entry?.id);
 if(index<0)return "";
 const current=logs[index],previous=index>0?logs[index-1]:null;
 const people=arr(ranglistenverlaufDoc?.verlaeufe);
 const checkpointId="stand-vor-"+current.id;
 const hasCheckpoint=people.some(person=>arr(person?.punkte).some(p=>p?.auftragId===checkpointId));
 const beforeId=hasCheckpoint?checkpointId:previous?.id;
 if(!beforeId)return `<article class="lb-highlight lb-highlight--movement"><h3>Kursbewegung</h3><p>Kein vorheriger Gesamtstand zum Vergleichen.</p></article>`;
 const comparisons=[];
 people.forEach(person=>{
   const currentPoint=arr(person?.punkte).find(p=>p?.auftragId===current.id);
   const previousPoint=arr(person?.punkte).find(p=>p?.auftragId===beforeId);
   const now=Number(currentPoint?.platz),before=Number(previousPoint?.platz);
   if(!currentPoint||!previousPoint||!Number.isFinite(now)||!Number.isFinite(before))return;
   comparisons.push({name:person.teilnehmer||person.teilnehmerId,delta:before-now,before,now,
     earned:Number(currentPoint.punkte)-Number(previousPoint.punkte)});
 });
 const maxGain=Math.max(0,...comparisons.map(x=>x.delta));
 const maxLoss=Math.min(0,...comparisons.map(x=>x.delta));
 // Alle tatsaechlich Gleichplatzierten ermitteln; rein visuell 3 Namen anzeigen.
 // Expliziter Ausgangsstand hat Vorrang; historische Abschluesse behalten den bisherigen Vergleich.
 const gain=maxGain>0?comparisons.filter(x=>x.delta===maxGain):[];
 const loss=maxLoss<0?comparisons.filter(x=>x.delta===maxLoss):[];
 const side=(label,rows,type)=>{
   const ordered=[...rows].sort((a,b)=>a.name.localeCompare(b.name,"de"));
   const shown=ordered.slice(0,3);
   const remaining=ordered.length-shown.length;
   const delta=shown.length?Math.abs(shown[0].delta):0;
   const headline=shown.length?`<div class="lb-movement-total is-${type}">${type==="up"?"▲ +":"▼ −"}${delta} Plätze</div>`:"";
   const items=shown.map(row=>`<div class="lb-movement-person"><strong title="${esc(row.name)}">${esc(row.name)}</strong><small>${row.earned>=0?"+":""}${row.earned} Punkte · Gesamtplatz ${row.before} → ${row.now}</small></div>`).join("");
   return `<div class="lb-movement-side is-${type}"><h4>${label}</h4>${shown.length?`${headline}<div class="lb-movement-people">${items}</div>${remaining>0?`<p class="lb-movement-more">+ ${remaining} weitere gleichauf</p>`:""}`:'<span>Keine Platzänderung</span>'}</div>`;
 };
 return `<article class="lb-highlight lb-highlight--movement"><h3>Kursbewegung</h3><p class="lb-form-lead">Wie veränderte der letzte Spieltag die Gesamtwertung?</p>
 <div class="lb-movement-grid">${side("Größter Sprung",gain,"up")}${side("Größter Verlust",loss,"down")}</div>
 <p class="lb-form-explain">Vergleich der Gesamtplatzierung vor und nach diesem Spieltagsabschluss.</p></article>`;
}

// HERO3: Ziele werden nach jedem dynamischen Rendern neu zugeordnet.
const jumpTargets={
 beute:[".lb-highlight--captains",".lb-highlight--bilanz"],
 volltreffer:[".lb-highlight--volltreffer",".lb-highlight--galley"],
 crew:[".lb-highlight--crew",".lb-highlight--bilanz"],
 serien:[".lb-highlight--form",".lb-highlight--movement"],
 momente:[".lb-highlight--hero",".lb-highlight--smelled",".lb-highlight--coco",".lb-highlight--galley"]
};
let jumpFlashTimeout=null;
function updateHeroNavigation(){
 const host=$("#lb-current");
 const completed=host?.querySelector(".lb-entry:not(.lb-entry--pending)");
 const captains=completed?.querySelector(".lb-highlight--captains");
 document.body.classList.toggle("lb-has-captains",Boolean(captains));
 if(captains){
  const back=document.createElement("div");
  back.className="lb-mobile-back-row tosmc-nav";
  back.innerHTML='<a class="lb-btn tosmc-nav-button tosmc-nav-button--back" href="./index.html#logbuch">Zurück zur Clubseite</a>';
  captains.after(back);
 }
}
function setupHeroNavigation(){
 const nav=document.querySelector(".lb-hero-keywords");
 if(!nav)return;
 nav.addEventListener("click",event=>{
  const link=event.target.closest("a[data-lb-jump]");
  if(!link||!nav.contains(link))return;
  event.preventDefault();
  const host=$("#lb-current");
  const completed=host?.querySelector(".lb-entry:not(.lb-entry--pending)");
  if(!completed){document.querySelector("#lb-archive-list")?.scrollIntoView({behavior:"smooth",block:"start"});return;}
  const candidates=jumpTargets[link.dataset.lbJump]||[];
  const target=candidates.map(selector=>completed.querySelector(selector)).find(Boolean)
    ||completed.querySelector(".lb-highlight");
  if(!target){completed.scrollIntoView({behavior:"smooth",block:"start"});return;}
  if(jumpFlashTimeout!==null)clearTimeout(jumpFlashTimeout);
  document.querySelectorAll(".lb-jump-flash").forEach(node=>node.classList.remove("lb-jump-flash"));
  target.classList.add("lb-jump-target","lb-jump-flash");
  target.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"});
  jumpFlashTimeout=setTimeout(()=>target.classList.remove("lb-jump-flash"),1600);
 });
}

function renderEntry(entry,pending){
 const host=$("#lb-current"); if(!host) return;
 if(regatta&&entry===regatta.entry){wrFull(host);return;}
 const pendingHtml=pending?.active?`<section class="lb-entry lb-entry--pending"><header class="lb-entry-head"><span>${esc(pending.kicker)}</span><h2>${esc(keepSpieltag(pending.title))}</h2></header><div class="lb-pending-copy"><p>${esc(pending.text)}</p>${pending.detail?`<strong>${esc(pending.detail)}</strong>`:""}<small>Abgeschlossene Spieltage bleiben weiterhin vollständig abrufbar.</small></div></section>`:"";
 if(!entry){
  host.innerHTML=pendingHtml||'<div class="lb-status">Noch kein abgeschlossenes Logbuch vorhanden.</div>';
  if(pending?.active)document.title="Auswertung läuft | The Old Smugglers Club";
  updateHeroNavigation();
  return;
 }
 const completedHtml=`<section class="lb-entry"><header class="lb-entry-head"><span>${pending?.active?"Zuletzt abgeschlossen · ":""}${esc(entry.wettbewerb||"Spieltag")}</span><h2>${esc(keepSpieltag(String(entry.bezeichnung||entry.runde||"Logbuch").replace(/^(Piratenkodex)\s+\1(?=\s|$)/i,"$1")))}</h2></header><div class="lb-highlight-grid">${renderHighlightsWithCoco(entry)}</div></section>`;
 host.innerHTML=`${pendingHtml}${completedHtml}`;
 updateHeroNavigation();
 document.title=pending?.active?"Auswertung läuft | The Old Smugglers Club":`${entry.bezeichnung||"Logbuch"} | The Old Smugglers Club`;
}
function archive(){
 const host=$("#lb-archive-list"); if(!host) return;
 const source=[...(data?.logbuecher||[])];
 if(regatta&&!regatta.final)source.push(regatta.entry);
 if(!source.length){host.innerHTML='<div class="lb-archive-empty">Noch keine früheren Einträge vorhanden.</div>';return;}

 const competitionKey=e=>String(e?.wettbewerb||e?.typ||"tippspieltag");
 const competitionOrder=[];
 const grouped=new Map();
 source.forEach(entry=>{
   const key=competitionKey(entry);
   if(!grouped.has(key)){grouped.set(key,[]);competitionOrder.push(key);}
   grouped.get(key).push(entry);
 });

 const latest=source.at(-1);
 const requestedId=new URLSearchParams(location.search).get("logbuchId");
 const selectedFromLink=(requestedId===wrId?regatta?.entry:null)||source.find(e=>e.id===requestedId)||latest;
 const initialCompetition=competitionKey(selectedFromLink);
 host.innerHTML=`
   <div class="lb-archive-field">
     <label for="lb-archive-competition">Wettbewerb</label>
     <select id="lb-archive-competition"></select>
   </div>
   <div class="lb-archive-field">
     <label for="lb-archive-entry">Spieltag / Runde</label>
     <select id="lb-archive-entry"></select>
   </div>`;

 const competitionSelect=$("#lb-archive-competition");
 const entrySelect=$("#lb-archive-entry");
 competitionSelect.innerHTML=competitionOrder.map(key=>`<option value="${esc(key)}">${esc(labelType(key))}</option>`).join("");

 function entryLabel(entry){
   const round=String(entry?.runde||"").trim();
   if(round)return keepSpieltag(round);
   const title=String(entry?.bezeichnung||"").trim();
   if(title){
     const competition=labelType(entry?.wettbewerb||entry?.typ||"");
     const stripped=title.replace(new RegExp(`^${competition.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}\s*`,"i"),"").trim();
     return keepSpieltag(stripped||title);
   }
   return "Logbucheintrag";
 }
 function fillEntries(key,preferredId){
   const entries=[...(grouped.get(key)||[])].reverse();
   entrySelect.innerHTML=entries.map(entry=>`<option value="${esc(entry.id)}">${esc(entryLabel(entry))}</option>`).join("");
   const selected=entries.find(entry=>entry.id===preferredId)||entries[0];
   if(selected){entrySelect.value=selected.id;renderEntry(selected,currentPending);}
 }

 competitionSelect.value=initialCompetition;
 fillEntries(initialCompetition,selectedFromLink?.id);
 competitionSelect.addEventListener("change",()=>fillEntries(competitionSelect.value,null));
 entrySelect.addEventListener("change",()=>{
   const entry=source.find(x=>x.id===entrySelect.value);
   if(entry)renderEntry(entry,currentPending);
 });
}

async function fetchJson(path){
 try{const r=await fetch(path,{cache:"no-store"});if(!r.ok)return null;return await r.json()}catch(_){return null}
}
function flattenGames(doc){return arr(doc?.saisons).flatMap(s=>arr(s.spiele)).concat(arr(doc?.spiele))}
function activeMatchdays(doc){
 const seasons=arr(doc?.saisons);const active=seasons.find(s=>s?.aktiv===true)||seasons.find(s=>s?.id===doc?.aktiveSaison)||seasons[0];
 return arr(active?.tippspieltage).filter(md=>md?.aktiv!==false);
}
function gameStart(game){
 if(!game?.terminBestaetigt||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(game.datum||""))||!/^[0-9]{2}:[0-9]{2}$/.test(String(game.anstoss||"")))return null;
 if(new Set(["verlegt","abgesagt","ausgefallen","termin-offen","offen"]).has(norm(game.status)))return null;
 const [y,m,d]=game.datum.split("-").map(Number),[hh,mm]=game.anstoss.split(":").map(Number);const dt=new Date(y,m-1,d,hh,mm,0,0);
 return Number.isNaN(dt.getTime())?null:dt;
}
function resolveGames(md,games){
 const byId=new Map(games.map(g=>[g.id,g]));
 if(arr(md?.spielIds).length)return md.spielIds.map(id=>byId.get(id)).filter(Boolean);
 const sel=md?.spielAuswahl||{};
 return games.filter(g=>{
  if(sel.wettbewerb&&g.wettbewerb!==sel.wettbewerb)return false;
  if(sel.spieltagNummer!=null&&Number(g.spieltagNummer)!==Number(sel.spieltagNummer))return false;
  if(sel.runde&&norm(g.runde)!==norm(sel.runde))return false;
  if(sel.teamId&&g.heimTeamId!==sel.teamId&&g.auswaertsTeamId!==sel.teamId)return false;
  return Boolean(sel.wettbewerb||sel.spieltagNummer!=null||sel.runde||sel.teamId);
 });
}
function logCoversGames(logs,games){
 const ids=games.map(g=>g?.id).filter(Boolean);if(!ids.length)return false;
 return logs.some(log=>{const set=new Set(arr(log?.spielIds));return ids.every(id=>set.has(id))});
}
function labelType(v){
 const n=norm(v);
 if(n==="weihnachtsregatta")return "Weihnachtsregatta";
 if(n==="bundesliga")return "Bundesliga";
 if(n==="champions-league")return "Champions League";
 if(n==="europa-league")return "Europa League";
 if(n==="dfb-pokal")return "DFB-Pokal";
 if(n==="smugglerauftrag"||n==="smugglerauftraege")return "Smugglerauftrag";
 if(n==="piratenkodex")return "Piratenkodex";
 if(n==="relegation")return "Relegation";
 return String(v||"Tippspieltag");
}
function descriptor(md,games){
 const starts=games.map(gameStart).filter(Boolean).sort((a,b)=>a-b);
 return {md,games,start:starts[0]||null,label:md?.name||`${labelType(md?.typ)} ${md?.nummer||""}`.trim()};
}
function pendingFromSchedule(logs,matchdayDoc,gameDoc,now){
 const games=flattenGames(gameDoc);if(!games.length)return [];
 return activeMatchdays(matchdayDoc).map(md=>descriptor(md,resolveGames(md,games))).filter(x=>x.start&&x.start<=now&&!logCoversGames(logs,x.games)).sort((a,b)=>a.start-b.start);
}
function explicitRunning(view){
 const b=view?.anzeige?.laufenderWertungsblock;
 if(!b||b.aktiv!==true)return null;
 const label=[labelType(b.wertung),b.runde].filter(Boolean).join(" · ");
 const ended=Number(b.beendet),total=Number(b.gesamt);
 return {label:label||"Aktueller Tippspieltag",detail:Number.isFinite(ended)&&Number.isFinite(total)&&total>0?`${ended} von ${total} Spielen abgeschlossen`:""};
}
function buildPending(view,matchdayDoc,gameDoc,logs){
 const explicit=explicitRunning(view);
 const now=new Date();
 const scheduled=pendingFromSchedule(logs,matchdayDoc,gameDoc,now);
 const names=[];
 if(explicit?.label)names.push(explicit.label);
 scheduled.forEach(x=>{if(!names.some(n=>norm(n)===norm(x.label)))names.push(x.label)});
 if(!names.length)return {active:false};
 const title="Die Beute wird noch gezählt";
 const text=names.length>1
  ?"Mehrere Tippspieltage haben bereits begonnen. Neue Rückblicke erscheinen erst, wenn die jeweiligen Wertungsblöcke vollständig ausgewertet sind."
  :"Der aktuelle Tippspieltag hat bereits begonnen. Sein Rückblick erscheint erst, wenn der Wertungsblock vollständig ausgewertet ist.";
 const detail=explicit?.detail||(names.length?names.join(" · "):"");
 return {active:true,kicker:"Neuer Wertungsblock läuft",title,text,detail};
}

// Anzeigeadapter. Keine Schreibzugriffe und keine vorzeitige Finalisierung.
let regatta=null;
const wrId="wr-2026-27";
function prepareRegatta(view,days,kind="weihnachtsregatta"){
 const total=kind==="relegation"?4:5;
 const specialId=kind==="relegation"?"rel-2026-27":wrId;
 const season=arr(days?.saisons).find(s=>s.id==="2026-27");
 const ids=arr(season?.tippspieltage).find(t=>t.typ===kind)?.spielIds;
 if(!Array.isArray(ids)||ids.length!==total||new Set(ids).size!==total)return null;
 const logs=arr(data.logbuecher);
 const final=logs.find(e=>e.abgeschlossen===true&&ids.every(id=>arr(e.spielIds).includes(id)));
 const comp=view?.highscore?.wettbewerbe?.[kind];
 const run=comp?.runningMatchday;
 const n=final?ids.length:(view?.saison===season.id&&run?.active&&run.total===ids.length?run.completed:0);
 if(!Number.isInteger(n)||n<1||n>ids.length)return null;
 const games=ids.map(id=>gameById.get(id)).filter(g=>g?.status==="beendet"&&g.ergebnisNach90MinutenBestaetigt===true
  &&[g.heimtore,g.auswaertstore].every(x=>Number.isInteger(x)&&x>=0)&&g.tippverteilung?.verborgen===0)
  .sort((a,b)=>(a.datum+a.anstoss).localeCompare(b.datum+b.anstoss));
 if(games.length!==n)return null;
 const rows=arr(comp?.matchday);
 if(!final&&(!rows.length||new Set(rows.map(r=>r.participantId)).size!==rows.length))return null;
 const stories=games.map(g=>{
  const d=g.tippverteilung, votes=["1","X","2"].map(k=>d.tendenzen?.[k]?.anzahl);
  if(!votes.every(v=>Number.isInteger(v)&&v>=0)||votes.reduce((s,x)=>s+x,0)!==d.abgegeben)throw Error("Tippverteilung");
  const side=Math.sign(g.heimtore-g.auswaertstore),right=votes[1-side];
  const home=teamDisplayName(g.heimTeamId),away=teamDisplayName(g.auswaertsTeamId);
  const title=!d.abgegeben?"Keine Tipps":right===0?"Damit rechnete niemand":right===d.abgegeben?"Alle auf Kurs":
   right*4<=d.abgegeben?"Gegen den Strom":right*2>d.abgegeben?"Die Mehrheit lag richtig":side===0?"Punkteteilung":"Auf dem richtigen Kurs";
  const score=g.heimtore+" : "+g.auswaertstore;
  const line=side===0?"Das Duell endete unentschieden.":(side>0?home:away)+(Math.min(g.heimtore,g.auswaertstore)===0?" gewann zu null.":" setzte sich durch.");
  return {g,d,votes,right,title,score,line,match:home+" – "+away};
 });
 const entry=final||{id:specialId,wettbewerb:kind,runde:labelType(kind)+" · "+n+" von "+total+" Spielen",spielIds:games.map(g=>g.id),abgeschlossen:false};
 // Spieltermine sind Ortszeit Berlin, unabhängig von der Zeitzone des Browsers.
 const stamp=g=>gameStart(g)?g.datum+" "+g.anstoss:"";
 const now=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}).format(new Date());
 const last=stamp(games.at(-1)), all=[...gameById.values()];
 const resumed=activeMatchdays(days).some(md=>md.typ!==kind&&
  resolveGames(md,all).some(g=>stamp(g)>last&&stamp(g)<=now));
 const active=view.saison===season.id&&(!final||logs.at(-1)===final)&&!resumed;
 return {kind,total,specialId,entry,final,active,stories,rows,comp,view,season};
}
let relegation=null;
function wrTeaser(special){
 const host=$("#logbook-30s"),action=$(".logbook-teaser-action a");
 if(!host||!action||!special?.active)return;
 const {stories,final}=special, s=stories.at(-1);
 const url="./logbuch.html?ansicht=geschichte&amp;logbuchId="+special.specialId;
 const label=special===relegation?"Relegation":"Weihnachtsregatta";
 const heading=$("#logbook-30s-title");
 if(heading)heading.textContent="Geschichten der "+label;
 action.href="./logbuch.html";
 host.innerHTML=`<div class="logbook-weekend-title">${label} · ${final?"Finale":stories.length+" von "+special.total+" Spielen"}</div>
 <div class="logbook-weekend-grid logbook-weekend-grid--single"><article class="logbook-weekend-card">
 <div class="logbook-poster-top"><span class="logbook-poster-competition">${esc(s.g.datumAnzeige||s.g.datum)} · ${esc(s.match)}</span><span class="logbook-poster-symbol" aria-hidden="true">✦</span></div>
 ${clubPair([s.g.heimTeamId,s.g.auswaertsTeamId],`<div class="logbook-poster-center"><span class="logbook-poster-headline">${s.title}</span><strong class="logbook-poster-hero">${s.score}</strong>
 <div class="logbook-poster-proof"><strong>${s.right} von ${s.d.abgegeben}</strong> Tipps mit richtiger Tendenz</div></div>`)}
 <a class="logbook-weekend-link" href="${url}&amp;spiel=${encodeURIComponent(s.g.id)}">Die Geschichte dahinter <span aria-hidden="true">›</span></a></article></div>`;
}
const wrNames=(people,info)=>'<div class="lb-names">'+people.map(r=>'<span class="lb-name">'+esc(r.name)+' · '+esc(info(r))+'</span>').join("")+'</div>';
function wrStory(s,special=regatta){
 const {g,d,votes,right,score,match,title,line}=s;
 const {stories,rows,final}=special;
 const first=!final&&stories.length===1;
 const tips=arr(tippsDoc?.tipps).filter(t=>t.spielId===g.id&&t.status==="abgegeben");
 const exact=first?rows.filter(r=>r.exactHits===1).map(r=>r.name):
  tips.filter(t=>t.heimtore===g.heimtore&&t.auswaertstore===g.auswaertstore).map(t=>t.teilnehmer||arr(ranglistenverlaufDoc?.verlaeufe).find(p=>p.teilnehmerId===t.teilnehmerId)?.teilnehmer||t.teilnehmerId);
 const picks=["auf einen Heimsieg","auf ein Remis","auf einen Auswärtssieg"];
 const max=Math.max(...votes), favorite=votes.indexOf(max);
 const twist=right<max&&votes.lastIndexOf(max)===favorite?max+" Tipps setzten "+picks[favorite]+". ":right>d.abgegeben/2?"Die Mehrheit der Crew hielt den richtigen Kurs. ":"";
 const exactText=exact.length?'<p><strong>Das Ergebnis genau getroffen</strong><br>'+exact.map(esc).join(", ")+'</p>':"";
 return `<article class="lb-highlight lb-highlight--hero"><h3>${title}</h3>
 <p><strong>${esc(match)} · ${score}</strong><br>${esc(line)} ${twist}${right} von ${d.abgegeben} Tipps lagen in der Tendenz richtig. ${d.abgegeben-right} gingen leer aus.</p>
 ${exactText}<div class="lb-scoreline">${votes.map((v,i)=>'<div><strong>'+v+'</strong><span>'+["Heimsieg","Remis","Auswärtssieg"][i]+'</span></div>').join("")}</div>
 <p>${esc(g.datumAnzeige||g.datum)} · ${d.nichtAbgegeben} Nichtabgaben</p></article>`;
}
function wrInterim(){
 const {entry,rows,comp,stories,view}=regatta;
 const sum=k=>rows.reduce((n,r)=>n+r[k],0);
 const metric=k=>stories.reduce((n,s)=>n+s.d[k],0);
 const card=(cls,title,body)=>`<article class="lb-highlight lb-highlight--${cls}"><h3>${title}</h3>${body}</article>`;
 const leaders=rows.filter(r=>r.rank===1);
 const points=r=>r.points+" P.";
 const total=sum("points"), count=metric("abgegeben");
 const groups=[["exactHits","Volltreffer"],["differenceHits","Richtige Tordifferenz"],["tendencyHits","Richtige Tendenz"]];
 const galley=renderHighlight({typ:"zahlen-aus-der-kombuese",daten:{abgegeben:count,nichtAbgegeben:metric("nichtAbgegeben"),exakt:sum("exactHits"),differenz:sum("differenceHits"),tendenz:sum("tendencyHits")}},entry);
 const crew=arr(comp.team);
 const team=crew.length===2?renderHighlight({typ:"crewduell",daten:{teams:crew.map(t=>({team:t.name,durchschnitt:t.averagePoints}))}},entry)
  .replace("Das Crewduell endet unentschieden.",comp.teamWinner?esc(comp.teamWinner.name)+" liegt vorn.":"Beide Crews liegen gleichauf."):"";
 const before=arr(data.logbuecher).at(-1)?.id;
 const prior=new Map(arr(ranglistenverlaufDoc?.verlaeufe).map(p=>[p.teilnehmerId,arr(p.punkte).find(x=>x.auftragId===before)?.platz]));
 const changes=arr(view.highscore.gesamt?.individual).filter(r=>prior.has(r.participantId)&&prior.get(r.participantId)>0&&r.rank>0).map(r=>({...r,from:prior.get(r.participantId),delta:prior.get(r.participantId)-r.rank})).sort((a,b)=>b.delta-a.delta);
 const extreme=changes.filter(r=>r.delta&&(r.delta===changes[0].delta||r.delta===changes.at(-1).delta));
 const movement=card("movement","Kursbewegung","<p>Gesamtwertung seit dem letzten abgeschlossenen Spieltag</p>"+(extreme.length?wrNames(extreme,r=>r.from+" → "+r.rank):changes.length?"<p>Keine Platzwechsel.</p>":"<p>Kein gesicherter Vergleichsstand.</p>"));
 const form=formCrewCard(arr(data.logbuecher).at(-1))||card("form","Form der Crew","<p>Die Formübersicht benötigt die abgeschlossenen Spieltage.</p>");
 const breakdown=card("wr-hits","Trefferbilanz","<p>Treffer je Tipper seit Beginn der Regatta</p>"+groups.map(([key,label])=>{
  const hit=rows.filter(r=>r[key]>0);
  return '<details><summary>'+label+' ('+hit.length+')</summary>'+wrNames(hit,r=>r[key]+' ×')+'</details>';
 }).join(""));
 const stats=card("bilanz","Spieltagsbilanz",`<p>${stories.length} von 5 Spielen · ${total} Punkte aus ${count} abgegebenen Tipps</p><p>${count?(total/count).toLocaleString("de-DE",{maximumFractionDigits:2}):"–"} Punkte je Tipp</p><details><summary>Alle Platzierungen und Punkte (${rows.length})</summary>${wrNames(rows,r=>"Platz "+r.rank+" · "+points(r))}</details>`);
 const captains=card("captains","Kapitäne des Spieltags","<p>Aktuell auf Platz 1</p>"+wrNames(leaders,points));
 const exact=rows.filter(r=>r.exactHits>0);
 const hits=card("volltreffer","Volltreffer",exact.length?wrNames(exact,r=>r.exactHits+" ×"):"<p>Noch kein exakter Tipp.</p>");
 return galley+captains+hits+cocoLogbookCard(entry).replace("diesem abgeschlossenen Wertungsblock","der bisherigen Regatta")+team+form+movement+stats+breakdown;
}
function wrFull(host){
 const {entry,stories,final,view,season}=regatta;
 const selected=new URLSearchParams(location.search).get("spiel");
 const current=stories.find(s=>s.g.id===selected)||stories.at(-1);
 const champ=view?.hallOfFame?.weihnachtsregatta;
 const winner=final&&champ?.offen===false&&[season.id,season.anzeige].includes(champ.saison)&&champ.name;
 const html=final?renderHighlightsWithCoco(entry):wrInterim();
 host.innerHTML=`<section class="lb-entry wr-report">
 <header class="lb-entry-head"><span>${final?"Wettbewerbsabschluss":"Zwischenstand"} · ${stories.length} von 5 Spielen</span><h2>Weihnachtsregatta 2026/27</h2>
 ${winner?"<p>Regattasieg · "+esc(winner)+"</p>":""}</header>
 <div id="wr-story" tabindex="-1">${wrStory(current)}</div>
 ${stories.slice().reverse().filter(s=>s!==current).map(s=>'<details><summary>'+esc(s.g.datumAnzeige||s.g.datum)+' · '+esc(s.match)+' · '+s.score+'</summary>'+wrStory(s)+'</details>').join("")}
 <div class="lb-highlight-grid">${html}</div></section>`;
 updateHeroNavigation();
 document.title="Weihnachtsregatta | The Old Smugglers Club";
 if(selected&&location.hash==="#wr-story")$("#wr-story")?.focus();
}

function matchReport(s,x){
 const {stories,rows,comp}=x, i=stories.indexOf(s), n=i+1;
 const old=window.TOSMCGameSnapshot;
 const legacy=old?.id===x.kind&&old.season===x.season.id&&old.games.length===stories.length&&
 stories.every(t=>old.games.some(g=>g.id===t.g.id&&g.score===t.score.replaceAll(" ","")));
 const source=comp.playersByGame??(legacy?old.playersByGame:null);
 const games=stories.map(t=>arr(comp.gameTeams??(legacy?old.games:[])).find(g=>g.id===t.g.id&&g.score===t.score.replaceAll(" ","")));
 const fallback=()=>wrStory(s,x);
 if(!source||!rows.length||new Set(rows.map(r=>r.participantId)).size!==rows.length)return fallback();
 const sets=stories.map(t=>new Map(arr(source[t.g.id]).map(r=>[r.participantId,r.points])));
 if(sets.some((m,k)=>m.size!==rows.length||source[stories[k].g.id].length!==rows.length||
 [...m.values()].filter(v=>v>0).length!==stories[k].right))return fallback();
 const people=rows.map(r=>({name:r.name,id:r.participantId,total:r.points,p:sets.map(m=>m.get(r.participantId))}));
 const sum=a=>a.reduce((v,w)=>v+w,0);
 if(people.some(r=>!r.name||r.p.some(v=>![0,2,3,5].includes(v))||sum(r.p)!==r.total))return fallback();
 const card=(title,body,cls="story")=>'<article class="lb-highlight lb-highlight--'+cls+'" style="min-width:0;overflow-wrap:anywhere"><h3>'+esc(title)+'</h3>'+body+'</article>';
 const names=a=>a.map(r=>esc(r.name)).join(", ");
 const rank=k=>{
   const a=people.map(r=>({...r,pts:sum(r.p.slice(0,k))})).sort((a,b)=>b.pts-a.pts||a.name.localeCompare(b.name,"de"));
   a.forEach((r,j)=>r.pos=j&&a[j-1].pts===r.pts?a[j-1].pos:j+1);return a;
 };
 const now=rank(n),prev=rank(i),best=Math.max(...people.map(r=>r.p[i]));
 const winners=people.filter(r=>r.p[i]===best), hits=v=>people.filter(r=>r.p[i]===v).length;
 const exact=hits(5),perfect=people.filter(r=>r.p.slice(0,n).every(v=>v===5));
 const opposition=s.right>0&&s.right<Math.max(...s.votes);
 const headline=n>1&&perfect.length?"Die perfekte Serie":exact===1?"Der einsame Volltreffer":!exact?"Leere Schatztruhe":opposition?"Gegen den Strom":exact+" Volltreffer";
 const lead=n>1&&perfect.length?names(perfect)+" · "+n+" Spiele, "+n+" exakte Tipps und "+(5*n)+" Punkte.":!exact?"Kein Tipp traf das Ergebnis exakt.":exact===1?names(winners)+" traf als einzige Person das Ergebnis exakt.":exact+" von "+s.d.abgegeben+" Tipps trafen das Ergebnis exakt.";
 let html=card(headline,'<p><strong>'+esc(s.match)+' · '+esc(s.score)+'</strong></p><p>'+lead+'</p><p>'+esc(s.g.datumAnzeige||s.g.datum)+' · Spiel '+n+' von '+x.total+'</p>',"hero");
 if(best)html+=card("Kapitäne des Spiels","<p>"+winners.length+" auf Platz 1 · je "+best+" Punkte</p><p>"+names(winners)+"</p>");
 html+=card("Trefferbilanz","<p>"+exact+" exakt · "+hits(3)+" richtige Differenz · "+hits(2)+" nur Tendenz</p><p>"+(s.d.abgegeben-s.right)+" ohne Punkte · "+s.d.nichtAbgegeben+" Nichtabgaben</p><p>"+sum(people.map(r=>r.p[i]))+" Punkte aus "+s.d.abgegeben+" Tipps</p>");
 const valid=k=>games[k]?.teams?.length===2&&games[k].teams.every(t=>t.memberCount>0&&Number.isFinite(t.averagePoints)&&Number.isInteger(t.pointsSum))&&sum(games[k].teams.map(t=>t.pointsSum))===sum(people.map(r=>r.p[k]));
 if(valid(i)){
  const winner=k=>{const [a,b]=games[k].teams;return a.averagePoints===b.averagePoints?"":a.averagePoints>b.averagePoints?a.name:b.name};
  const win=winner(i),last=i&&valid(i-1)&&winner(i-1);
  html+=card(win&&last&&last!==win?"Crew-Revanche":"Crewduell","<p>"+(win?esc(win)+" gewinnt.":"Gleichstand.")+"</p>"+games[i].teams.map(t=>"<p>"+esc(t.name)+" · <strong>"+t.averagePoints.toFixed(2).replace(".",",")+"</strong> Punkte pro Mitglied</p>").join(""));
 }
 const leaders=now.filter(r=>r.pos===1),next=now.filter(r=>r.pos===leaders.length+1);
 const changed=i&&leaders.some(r=>prev.find(p=>p.id===r.id).pos!==1);
 html+=card(changed?"Wechsel an der Spitze":"Punktestand nach Spiel "+n,"<p>Spitze nach "+n+" von "+x.total+" Spielen · "+now[0].pts+" Punkte</p><p>"+names(leaders)+"</p>"+(next.length?"<p>Dahinter mit "+next[0].pts+" Punkten · "+names(next)+"</p>":"")+'<details><summary>Alle Punktestände</summary>'+wrNames(now,r=>"Platz "+r.pos+" · "+r.pts+" Punkte")+"</details>");
 if(i){
  const moves=now.map(r=>({...r,from:prev.find(p=>p.id===r.id).pos}));
  const gain=Math.max(...moves.map(r=>r.from-r.pos));
  if(gain>0)html+=card("Aufholjagd","<p>Größter Sprung in der Punktewertung · "+gain+" Plätze</p>"+wrNames(moves.filter(r=>r.from-r.pos===gain),r=>"von "+r.from+" auf "+r.pos));
 }
 html+=card(opposition?"Gegen den Strom":"So tippte die Crew","<p>"+s.right+" von "+s.d.abgegeben+" Tipps lagen in der Tendenz richtig.</p><p>"+s.votes[0]+" Heimsieg · "+s.votes[1]+" Remis · "+s.votes[2]+" Auswärtssieg</p>");
 return '<div class="lb-highlight-grid">'+html+'</div>';
}

function detailStory(){
 const host=$("#lb-current"),q=new URLSearchParams(location.search),id=q.get("logbuchId"),game=q.get("spiel");
 $(".lb-archive")?.remove();
 const entry=arr(data.logbuecher).find(e=>e.id===id&&e.abgeschlossen===true);
 const special=[regatta,relegation].find(x=>x&&(x.specialId===id||x.entry===entry));
 if(!special&&entry&&!["relegation","weihnachtsregatta"].includes(entry.wettbewerb)){
   renderEntry(entry,null);return;
 }
 $(".lb-hero-highlights")?.remove();
 $(".lb-hero-intro")?.remove();
 const stories=special?.stories||[];
 const initial=game?stories.find(s=>s.g.id===game):stories.at(-1);
 if(!initial){host.innerHTML='<p class="lb-entry">Diese Geschichte ist nicht verfügbar. <a href="./logbuch.html">Zum Archiv</a></p>';return;}
 const title=special===relegation?"Relegation":"Weihnachtsregatta";
 $("#lb-hero-title").textContent=title;
 host.innerHTML=`<section class="lb-entry wr-report"><div class="lb-archive-field" style="min-width:0;width:100%"><label for="story-game">Spiel auswählen</label><select style="width:100%;max-width:100%;min-width:0" id="story-game">${stories.map(({g,match})=>'<option value="'+esc(g.id)+'">'+esc(g.datumAnzeige||g.datum)+' · '+esc(match)+'</option>').join("")}</select></div><div id="story-report" aria-live="polite"></div></section>`;
 const select=$("#story-game");
 function show(s){
   select.value=s.g.id;
   $("#story-report").innerHTML=matchReport(s,special);
   document.title=s.match+" | "+title;
 }
 show(initial);
 select.onchange=()=>{
   const s=stories.find(x=>x.g.id===select.value);if(!s)return;
   show(s);q.set("spiel",s.g.id);history.replaceState(null,"","?"+q);
 };
}
async function init(){
 setupHeroNavigation();
 $("#logbook-30s")?.addEventListener("error",handleCrestError,true);
 try{
   const [logDoc,view,matchdays,games,spieltagpunkte,teams,ranglistenverlauf,tipps]=await Promise.all([
     fetchJson("./spieltag-logbuch.json"),fetchJson("./website-view.json"),fetchJson("./tippspieltage.json"),fetchJson("./spieldaten.json"),fetchJson("./spieltagpunkte.json"),fetchJson("./teams.json"),fetchJson("./ranglistenverlauf.json"),fetchJson("./tipps.json")
   ]);
   if(!logDoc)throw Error("spieltag-logbuch.json nicht erreichbar");
   data=logDoc; spieltagpunkteDoc=spieltagpunkte; ranglistenverlaufDoc=ranglistenverlauf; tippsDoc=tipps; gameById=new Map(flattenGames(games).map(g=>[g.id,g])); teamById=new Map(arr(teams?.teams).map(t=>[String(t?.id||""),t])); const latest=(data.logbuecher||[]).at(-1)||null;
   const pending=buildPending(view,matchdays,games,arr(data.logbuecher)); currentPending=pending;
   try{regatta=prepareRegatta(view,matchdays)}catch(err){console.warn("Weihnachtsregatta",err)}
   if(regatta?.active)currentPending={active:false};
   const regular=regatta?.final&&!regatta.active?arr(data.logbuecher).filter(e=>e!==regatta.final):null;
   renderThirtySeconds(regular?.at(-1)||latest,pending,regular);
   try{relegation=prepareRegatta(view,matchdays,"relegation")}catch(err){console.warn("Relegation",err)}
   wrTeaser(relegation?.active?relegation:regatta);
   if($("#lb-current")&&new URLSearchParams(location.search).get("ansicht")==="geschichte"){
     detailStory();$("#lb-status")?.remove();return;
   }
   if($("#lb-archive-list"))archive();else renderEntry(latest,pending);
   const st=$("#lb-status"); if(st) st.remove();
 }catch(e){
   const st=$("#lb-status"); if(st) st.textContent="Das Spieltags-Logbuch konnte nicht geladen werden.";
 }
}
document.readyState==="loading"?document.addEventListener("DOMContentLoaded",init,{once:true}):init();
})();
