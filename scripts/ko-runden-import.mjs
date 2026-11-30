#!/usr/bin/env node
/**
 * TOSMC-KO38 – Import geprüfter K.-o.-Ansetzungen in die führende spieldaten.json.
 * KEINE automatische Quellrecherche; Quelle, Auslosung und Termin müssen VOR Import
 * menschlich gegen den offiziellen Ausrichter verifiziert werden.
 * Aufruf: node scripts/ko-runden-import.mjs datenimport/DATEI.json 4.9.38
 *          [--stand YYYY-MM-DD]
 * Änderung nur an spieldaten.json und VERSION.txt, ohne andere Wettbewerbe anzufassen.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const die = message => { throw new Error('KO-Import gesperrt: '+message); };
const [input, version, ...rest] = process.argv.slice(2);
if (!input || !/^\d+\.\d+\.\d+$/.test(version||''))
  die('Aufruf: node scripts/ko-runden-import.mjs datenimport/DATEI.json MAJOR.MINOR.PATCH [--stand YYYY-MM-DD]');
if(rest.length && (rest.length!==2 || rest[0]!=='--stand' || !/^\d{4}-\d{2}-\d{2}$/.test(rest[1]))) die('Ungültige optionale Parameter');
const stand=rest.length?rest[1]:new Date().toISOString().slice(0,10);
const root=process.cwd();
const dataPath=path.join(root,'spieldaten.json');
const versionPath=path.join(root,'VERSION.txt');
const teamsPath=path.join(root,'teams.json');
const tipsPath=path.join(root,'tippspieltage.json');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const m=read(path.resolve(root,input)), data=read(dataPath), teams=read(teamsPath), tips=read(tipsPath);
const currentVersion=fs.readFileSync(versionPath,'utf8').trim();
const vn=v=>v.split('.').map(Number);
const newer=(a,b)=>{const x=vn(a),y=vn(b);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false;};
if(!/^\d+\.\d+\.\d+$/.test(currentVersion)) die('Ungültige Versionsdatei');
if(!newer(version,currentVersion))die(`neue Versionsnummer ${version} muss größer als ${currentVersion} sein`);
if(m.schemaVersion!==1 || typeof m.wettbewerb!=='string'||!m.wettbewerb || !m.saison||!m.runde||!Array.isArray(m.spiele)||!m.spiele.length)die('Manifest unvollständig');
if(!/^https:\/\//.test(m.quelle)||!/^\d{4}-\d{2}-\d{2}$/.test(m.quelleStand))die('Offizieller Quellenlink und Quellenstand fehlen');
if(m.spiele.length>64)die('Unplausible Spielanzahl');
const active=data.saisons?.find(s=>s.aktiv&&s.anzeige===m.saison)||data.saisons?.find(s=>s.id===data.aktiveSaison&&s.anzeige===m.saison);
if(!active||!Array.isArray(active.spiele))die('Aktive Saison stimmt nicht überein');
const md=tips.saisons?.flatMap(s=>s.tippspieltage||[]).find(x=>x.nummer===m.tippspieltagNummer&&x.saison===m.saison&&x.typ===m.wettbewerb&&x.spielAuswahl?.wettbewerb===m.wettbewerb&&x.spielAuswahl?.runde===m.runde&&x.aktiv===true);
if(!md)die('Tippspieltag fehlt oder stimmt nicht mit Wettbewerb/Runde überein');
const teamIds=new Set(teams.teams?.map(t=>t.id)||[]);
const known=new Map(active.spiele.map(g=>[g.id,g]));
if(known.size!==active.spiele.length)die('Vorbestehende doppelte IDs');
const ids=new Set(),pairs=new Set();
const additions=[];
const strictDate=v=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T12:00:00Z');return !Number.isNaN(d.valueOf())&&d.toISOString().startsWith(v);};
for(let i=0;i<m.spiele.length;i++){
 const g=m.spiele[i];
 if(!/^[-a-z0-9]+$/.test(g.id||'')||ids.has(g.id))die(`Spiel ${i+1}: ungültige/doppelte Spiel-ID`);
 ids.add(g.id);
 if(!teamIds.has(g.heimTeamId)||!teamIds.has(g.auswaertsTeamId)||g.heimTeamId===g.auswaertsTeamId)die(`Spiel ${g.id}: Team-ID unbekannt oder doppelt`);
 if(!strictDate(g.datum)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(g.anstoss))die(`Spiel ${g.id}: Datum oder Anstoß ungültig`);
 const pair=[g.heimTeamId,g.auswaertsTeamId].sort().join('|');if(pairs.has(pair))die(`Spiel ${g.id}: doppelte Paarung`);pairs.add(pair);
 const old=known.get(g.id);
 if(old){
  if(old.wettbewerb!==m.wettbewerb || old.runde!==m.runde ||old.saison!==m.saison || old.heimTeamId!==g.heimTeamId || old.auswaertsTeamId!==g.auswaertsTeamId)
    die(`Spiel ${g.id}: bestehender Datensatz widerspricht dem Manifest`);
  if(old.status==='beendet'||old.ergebnisNach90MinutenBestaetigt===true)die(`Spiel ${g.id}: abgeschlossenen Datensatz nicht verändern`);
  if(old.datum!==g.datum||old.anstoss!==g.anstoss)die(`Spiel ${g.id}: Terminänderung nur nach gesondertem Abgleich/Freigabe`);
  die(`Spiel ${g.id} existiert bereits; Import ist bewusst nicht doppelt ausführbar`);
 }
 additions.push({id:g.id,wettbewerb:m.wettbewerb,wettbewerbAnzeige:m.wettbewerbAnzeige||m.wettbewerb,
  saison:m.saison,runde:m.runde,spieltagNummer:m.tippspieltagNummer,spielNummer:i+1,
  datum:g.datum,datumVon:g.datum,datumBis:g.datum,
  datumAnzeige:g.datum.split('-').reverse().join('.'),anstoss:g.anstoss,
  terminBestaetigt:true,heimTeamId:g.heimTeamId,auswaertsTeamId:g.auswaertsTeamId,
  heimtore:null,auswaertstore:null,status:'terminiert',ergebnisNach90MinutenBestaetigt:false,
  quelle:m.quelle,quelleStand:m.quelleStand});
}
if(!Number.isSafeInteger(data.datenVersion))die('datenVersion ungültig');
// Keine Schreibzugriffe vor vollständiger Validierung.
active.spiele.push(...additions);
data.datenVersion++;
data.aktualisiert=stand;
const output=JSON.stringify(data,null,2)+'\n';
// Zwei lokale Dateien, keine weiteren Website- oder Wertungsdateien.
fs.writeFileSync(dataPath,output);
fs.writeFileSync(versionPath,version+'\n');
console.log(`KO-Import: ${additions.length} Spiele (${m.wettbewerb}/${m.runde}); Datenversion ${data.datenVersion}; Website ${version}.`);
