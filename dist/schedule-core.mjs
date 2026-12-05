export const paths=[...['ufc','rizin','deep','pancrase','road-fc','black-combat','one','zfn'].map(p=>'/api/events?promotion='+p),'/api/fightpass','/api/gonkaku'];
const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const day=s=>/^\d{4}-\d{2}-\d{2}$/.test(s??'')&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const iso=s=>typeof s==='string'&&/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/i.test(s)&&Number.isFinite(Date.parse(s))?new Date(s).toISOString():null;
const local=(d,t)=>day(d)&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t??'')?iso(d+'T'+t+':00+09:00'):null;
export const kday=s=>new Date(Date.parse(s)+32400000).toISOString().slice(0,10);
export function staticStart(e){const m=String(e.kst??'').match(/(\d{1,2})월\s*(\d{1,2})일\s*((?:[01]\d|2[0-3]):[0-5]\d)\s*KST/);if(!m||!day(e.date))return null;let y=+e.date.slice(0,4),mo=+m[1];if(+e.date.slice(5,7)===12&&mo===1)y++;if(+e.date.slice(5,7)===1&&mo===12)y--;return local(y+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0'),m[3]);}
export const legacyUid=e=>(e.date+'-'+e.p+'-'+e.n).replace(/[^a-z0-9]+/gi,'-').toLowerCase()+'@mmacalendar.pages.dev';
function promotion(event) {
  const key = norm(event.p);
  if (key === 'cw' || key === 'cagewarriorsfightingchampionship') return 'cagewarriors';
  if (key === 'onechampionship') return 'one';
  if (key === 'deepjewels') return 'deep';
  return key;
}
function title(event) {
  const key = norm(event.n).replace(/^.*?presents/, '').replace(/^굽네/, '');
  const brand = promotion(event);
  // GONG sometimes prefixes the event title with the promotion a second time.
  return brand && key.startsWith(brand + brand) ? key.slice(brand.length) : key;
}
function serial(event) {
  const brand = promotion(event), name = title(event);
  if (brand === 'cagewarriors') {
    const match = name.match(/^(?:cw|cagewarriors(?:fightingchampionship)?)(\d+)/);
    return match ? 'cw:' + Number(match[1]) : null;
  }
  if (brand === 'one') {
    const match = name.match(/^one(fridayfights|lumpinee|ルンピニー|ลุมพินี|fightnight|samurai)(\d+)/);
    if (!match) return null;
    const series = ['lumpinee','ルンピニー','ลุมพินี'].includes(match[1]) ? 'fridayfights' : match[1];
    return series + ':' + Number(match[2]);
  }
  if (!['rizin','roadfc','pancrase','zfn','blackcombat','ufc'].includes(brand)) return null;
  const match = name.match(new RegExp(brand + '(\\d+)'));
  return match ? (brand === 'rizin' && name.includes('超') ? 'super' : '') + brand + ':' + Number(match[1]) : null;
}
const specific=u=>typeof u==='string'&&/\/(?:event\/[^/]+|_ct\/\d+|events\/[^/]+|live\/[^/]+|eventDetail\.php\?eventSeq=\d+)/i.test(u)?u.split('#')[0].replace(/\/$/,'').replace(/(_ct\/\d+)\?.*$/,'$1'):null;
export function same(a, b) {
  if (promotion(a) !== promotion(b)) return false;
  if (a.sourceId && a.sourceId === b.sourceId) return true;
  const first = serial(a), second = serial(b);
  if (first && second) return first === second;
  const url = specific(a.officialUrl);
  if (url && url === specific(b.officialUrl)) return true;
  if (a.referenceUrl && a.referenceUrl === b.referenceUrl) return true;
  const name = title(a);
  return a.date === b.date && name === title(b) && name !== promotion(a);
}
const fmt=s=>{const d=new Date(Date.parse(s)+32400000).toISOString();return +d.slice(5,7)+'월 '+ +d.slice(8,10)+'일 '+d.slice(11,16)+' KST';};
export function normalizeStatic(e){const startsAt=staticStart(e);return {...e,date:startsAt?kday(startsAt):e.date,uid:legacyUid(e),startsAt,timeRank:startsAt?2:0,timeKind:/메인카드/.test(e.kst)?'main-card':'event'};}
export function normalizeApi(i,path){const official=path.startsWith('/api/events?'),fp=path==='/api/fightpass';const startsAt=official?(iso(i.startsAt)||(i.promotion==='RIZIN'?local(i.date,i.startsAtLocal):null)):fp?local(i.date,i.kstTime):null;const date=startsAt?kday(startsAt):i.date;if(!day(date)||!i.promotion||!i.title)return null;const p=i.promotion,cat=fp?'fightpass':['UFC','ONE'].includes(p)?'major':['ROAD FC','BLACK COMBAT','ZFN'].includes(p)?'korea':'japan';return {...i,date,p,n:i.title,cat,city:i.city||'',venue:i.venue||'',zone:'공식 현지 시각',watch:fp?'UFC Fight Pass':'공식 채널 확인',fights:[],sourceId:i.id?path+':'+i.id:null,startsAt,timeRank:startsAt?(official?3:1):0,timeKind:fp?'broadcast':'event',kst:startsAt?fmt(startsAt):date+' · 시작 시각 미발표'};}
const newUid=e=>'v2-'+encodeURIComponent(e.sourceId||[e.p,e.date,e.n].join(':'))+'@mmacalendar.pages.dev';
export function mergeSchedule(base, feeds = []) {
  const out = [];
  const records = [...base.map(normalizeStatic), ...feeds.flatMap(({path, events}) =>
    events.map(item => normalizeApi(item, path)).filter(Boolean))];
  for (const event of records) {
    if (!day(event.date)) continue;
    const index = out.findIndex(current => same(current, event));
    if (index < 0) {
      out.push({...event, uid: event.uid || newUid(event)});
      continue;
    }
    const current = out[index];
    const timing = event.timeRank > current.timeRank ? event : current;
    const official = event.sourceId?.startsWith('/api/events?');
    const fightPass = event.sourceId?.startsWith('/api/fightpass:');
    const officialSeriesTitle = official && ['one','cagewarriors'].includes(promotion(event));
    const fullCageTitle = fightPass && promotion(event) === 'cagewarriors' && /^cw\s*\d/i.test(current.n);
    out[index] = {
      ...current,
      n: officialSeriesTitle || fullCageTitle ? event.n : current.n,
      uid: current.uid, startsAt: timing.startsAt, timeRank: timing.timeRank, timeKind: timing.timeKind,
      kst: timing.kst, date: timing.startsAt ? kday(timing.startsAt) : current.date,
      sourceId: current.sourceId || event.sourceId,
      officialUrl: (official && event.officialUrl) || current.officialUrl || event.officialUrl,
      watchUrl: (fightPass && specific(event.officialUrl)) || current.watchUrl || event.watchUrl,
      referenceUrl: current.referenceUrl || event.referenceUrl,
      categories: [...new Set([...(current.categories || [current.cat]), ...(event.categories || [event.cat])].filter(Boolean))],
      posterUrl: event.posterUrl || current.posterUrl, posterType: event.posterType || current.posterType,
      posterSourceUrl: event.posterSourceUrl || current.posterSourceUrl
    };
  }
  const used = new Set();
  for (const event of out) {
    if (used.has(event.uid)) event.uid = newUid({...event, sourceId:null});
    used.add(event.uid);
  }
  return out;
}
export async function loadFeeds(origin,fetcher=fetch){const results=await Promise.allSettled(paths.map(async path=>{const r=await fetcher(new URL(path,origin),{signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error(path);const p=await r.json();if(p.error||!Array.isArray(p.events))throw Error(path);return {path,events:p.events};}));return results.filter(r=>r.status==='fulfilled').map(r=>r.value);}
const esc=s=>String(s??'').replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
const stamp=s=>new Date(s).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
function fold(s){let out='',n=0;for(const c of s){const len=new TextEncoder().encode(c).length;if(n+len>75){out+='\r\n ';n=1;}out+=c;n+=len;}return out;}
export function buildICS(events,origin,now=new Date()){const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//MMA CALENDAR//MMA schedule//KO','X-WR-CALNAME:MMA CALENDAR 일정','X-WR-TIMEZONE:Asia/Seoul','X-PUBLISHED-TTL:PT1H'];for(const e of events){lines.push('BEGIN:VEVENT','UID:'+esc(e.uid),'DTSTAMP:'+stamp(now));if(e.startsAt)lines.push('DTSTART:'+stamp(e.startsAt));else{const next=new Date(Date.parse(e.date)+86400000).toISOString().slice(0,10);lines.push('DTSTART;VALUE=DATE:'+e.date.replaceAll('-',''),'DTEND;VALUE=DATE:'+next.replaceAll('-',''),'TRANSP:TRANSPARENT');}lines.push('SUMMARY:'+esc(e.p+' — '+e.n),'LOCATION:'+esc([e.venue,e.city].filter(Boolean).join(', ')),'DESCRIPTION:'+esc((e.kst||'')+' · '+(e.timeKind==='broadcast'?'방송 시작':e.timeKind==='main-card'?'메인카드 시작':e.startsAt?'시작 시각':'시작 시각 미발표')),'URL:'+origin,'END:VEVENT');}return [...lines,'END:VCALENDAR',''].map(fold).join('\r\n');}
