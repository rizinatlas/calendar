const ORIGIN='https://gonkaku.jp';
const headers={'user-agent':'MMA Calendar schedule bot (+https://mmacalendar.pages.dev)','accept':'text/html,application/xhtml+xml'};
const clean=value=>String(value||'').replaceAll(/<[^>]*>/g,' ').replaceAll('&amp;','&').replaceAll(/\s+/g,' ').trim();
const promotionFor=title=>[
  [/KROSS\s*[×xX]?\s*OVER/i,'KROSS OVER',['japan','striking']],[/\bKrush\b/i,'Krush',['japan','striking']],[/\bRISE\b/i,'RISE',['japan','striking']],
  [/(?:プロ)?修斗|\bSHOOTO\b/i,'SHOOTO',['japan']],[/FIGHTING\s*NEXUS/i,'FIGHTING NEXUS',['japan']],[/STRIKE\s*NEXUS/i,'STRIKE NEXUS',['japan','striking']],
  [/SHOOT\s*BOXING/i,'SHOOT BOXING',['japan','striking']],[/\bHEAT\b/i,'HEAT',['japan']],[/KNOCK\s*OUT/i,'KNOCK OUT',['japan','striking']],
  [/\bK-?1\b/i,'K-1',['japan','striking']],[/BREAKING\s*DOWN/i,'BREAKING DOWN',['japan','striking']],[/\bDEEP\b/i,'DEEP',['japan']],
  [/\bGRACHAN\b/i,'GRACHAN',['japan']],[/\bPANCRASE\b/i,'PANCRASE',['japan','fightpass']]
].find(([pattern])=>pattern.test(title))||null;
function listingRecords(html){
  const seen=new Set(),records=[];
  for(const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
    const label=clean(match[2]),dateMatch=label.match(/(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日/),promotion=promotionFor(label);
    if(!dateMatch||!promotion)continue;
    const [,year,month,day]=dateMatch,date=`${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`;
    const title=label.slice(0,dateMatch.index).replace(/^(?:MMA|キックボクシング|シュートボクシング|ストライキング)\s*/,'').trim(),referenceUrl=new URL(match[1].replaceAll('&amp;','&'),ORIGIN).toString();
    const id=`${promotion[1]}-${date}-${new URL(referenceUrl).pathname}`.toLowerCase();
    if(!seen.has(id)){seen.add(id);records.push({id,promotion:promotion[1],title,date,categories:promotion[2],venue:label.slice((dateMatch.index||0)+dateMatch[0].length).trim()||'공식 장소 확인 중',referenceUrl,source:'GONG Kakutogi event calendar',fetchedAt:new Date().toISOString()})}
  }
  return records;
}
function months(){const list=[],base=new Date();base.setDate(1);for(let offset=-1;offset<4;offset++){const value=new Date(base.getFullYear(),base.getMonth()+offset,1);list.push([value.getFullYear(),value.getMonth()+1])}return list}
export const onRequestGet=async({request})=>{
  try{
    const params=new URL(request.url).searchParams,year=Number(params.get('year')),month=Number(params.get('month'));
    const selected=Number.isInteger(year)&&year>=2020&&year<=2100&&Number.isInteger(month)&&month>=1&&month<=12?[[year,month]]:months();
    const pages=await Promise.all(selected.map(async([y,m])=>{const response=await fetch(`${ORIGIN}/events?event%5Bmonth%5D=${m}&event%5Byear%5D=${y}`,{headers,cf:{cacheTtl:0,cacheEverything:false}});if(!response.ok)throw new Error(`GONG returned ${response.status}`);return listingRecords(await response.text())}));
    return Response.json({schemaVersion:1,source:`${ORIGIN}/events`,events:[...new Map(pages.flat().map(event=>[event.id,event])).values()]},{headers:{'cache-control':'no-store'}});
  }catch{return Response.json({schemaVersion:1,source:`${ORIGIN}/events`,events:[],error:'reference-source-temporarily-unavailable'},{headers:{'cache-control':'public, max-age=60'}})};
};
