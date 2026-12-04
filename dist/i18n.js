const calendarTranslations={
 ko:{week:['일','월','화','수','목','금','토'],previous:'이전 달',next:'다음 달',refresh:'GONG 일정 갱신',subscribe:'전체 일정이 포함된 ICS 피드를 구독합니다. 일정 변경도 동기화됩니다.',disclaimer:'일정은 한국 표준시(KST)로 정렬됩니다. 공식 단체 발표가 확인된 항목만 게시합니다.',footer:'대회 정보는 한국 표준시(KST) 기준으로 제공됩니다.',fields:['현지 시작','한국 시간','개최 장소','시청'],empty:'공식 대진 미발표',links:['공식 홈페이지','Instagram','티켓 / PPV','공식 포스터 원본'],map:'개최지 공식 확인 대기'},
 ja:{week:['日','月','火','水','木','金','土'],previous:'前月',next:'翌月',refresh:'GONG日程を更新',subscribe:'全日程を含むICSフィードを購読します。日程の変更も同期されます。',disclaimer:'日程は韓国標準時（KST）で表示されます。公式発表をご確認ください。',footer:'大会情報は韓国標準時（KST）で表示しています。',fields:['現地時刻','韓国時間','会場','視聴'],empty:'公式対戦カード未発表',links:['公式サイト','Instagram','チケット / PPV','公式ポスター'],map:'開催地の公式発表待ち'},
 en:{week:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],previous:'Previous month',next:'Next month',refresh:'Refresh GONG schedule',subscribe:'Subscribe to the ICS feed for all events and schedule changes.',disclaimer:'Schedules are shown in Korea Standard Time (KST). Check official announcements for updates.',footer:'Event information is shown in Korea Standard Time (KST).',fields:['Local time','Korea time','Venue','Watch'],empty:'Official fight card not announced',links:['Official website','Instagram','Tickets / PPV','Official poster'],map:'Official venue awaiting confirmation'}
};
function localizedEventText(value,lang){
 if(lang==='ko'||!value)return value;
 const phrases=lang==='ja'?{'연기 확인 중':'延期を確認中','기존 일정':'変更前の日程','연기 제보, 새 일정 확인 중':'延期の情報あり・新日程確認中','공식 시작 시각 미발표':'公式開始時刻未発表','공식 시작 시각 확인 중':'公式開始時刻確認中','시작 시각 공식 확인 중':'公式開始時刻確認中','공식 장소 확인 중':'公式会場確認中','공식 개최지 확인 중':'公式開催地確認中','공식 중계 미발표':'公式配信未発表','공식 중계 확인 중':'公式配信確認中','공식 채널 공지 확인':'公式チャンネルを確認','공식 채널':'公式チャンネル','현장 예매':'当日券','메인카드':'メインカード'}:{'연기 확인 중':'Postponement unconfirmed','기존 일정':'Original date','연기 제보, 새 일정 확인 중':'Postponement reported; new date unconfirmed','공식 시작 시각 미발표':'Official start time not announced','공식 시작 시각 확인 중':'Official start time pending','시작 시각 공식 확인 중':'Official start time pending','공식 장소 확인 중':'Official venue pending','공식 개최지 확인 중':'Official location pending','공식 중계 미발표':'Broadcast not announced','공식 중계 확인 중':'Broadcast pending','공식 채널 공지 확인':'Check official channel','공식 채널':'official channel','현장 예매':'Tickets at venue','메인카드':'Main card'};
 let result=String(value);for(const [from,to] of Object.entries(phrases))result=result.replaceAll(from,to);
 result=result.replace(/(\d{1,2})월\s*(\d{1,2})일/g,(_,month,day)=>lang==='ja'?`${month}月${day}日`:`${new Intl.DateTimeFormat('en',{month:'short',timeZone:'UTC'}).format(new Date(Date.UTC(2026,Number(month)-1,1)))} ${Number(day)}`);
 return result;
}
function localizeCalendarChrome(){
 const lang=document.documentElement.lang,t=calendarTranslations[lang]||calendarTranslations.ko;
 document.querySelectorAll('.week span').forEach((node,index)=>node.textContent=t.week[index]);
 document.querySelector('#prev').setAttribute('aria-label',t.previous);document.querySelector('#next').setAttribute('aria-label',t.next);
 document.querySelector('#refresh-gong').textContent=t.refresh;document.querySelector('.subscribe span').textContent=t.subscribe;
 document.querySelector('.disclaimer').textContent=t.disclaimer;document.querySelector('footer small').textContent=t.footer;
}
const untranslatedRenderDetail=renderDetail;
renderDetail=()=>{
 untranslatedRenderDetail();
 const lang=document.documentElement.lang,t=calendarTranslations[lang]||calendarTranslations.ko;
 document.querySelectorAll('.detail-panel .info b').forEach((node,index)=>node.textContent=t.fields[index]);
 const status=document.querySelector('.detail-panel .fight-status');if(status)status.textContent=t.empty;
 document.querySelectorAll('.detail-panel .links a').forEach(node=>{const labels={'공식 홈페이지':t.links[0],'Instagram':t.links[1],'티켓 / PPV':t.links[2],'공식 포스터 원본':t.links[3]};if(labels[node.textContent])node.textContent=labels[node.textContent]});
 const mapMessage=document.querySelector('.world-map .map-pending');if(mapMessage)mapMessage.textContent=t.map;
 if(lang!=='ko'){
  const targets=document.querySelectorAll('.detail-panel h2,.detail-panel .detail-date,.detail-panel .info div');
  targets.forEach(node=>{for(const child of node.childNodes)if(child.nodeType===Node.TEXT_NODE)child.textContent=localizedEventText(child.textContent,lang)});
 }
};
const untranslatedRenderDays=renderDays;
renderDays=()=>{untranslatedRenderDays();const lang=document.documentElement.lang;if(lang!=='ko')document.querySelectorAll('.calendar-panel .event span').forEach(node=>node.textContent=localizedEventText(node.textContent,lang));localizeCalendarChrome()};
const previousLanguageChange=language.onchange;
language.onchange=event=>{previousLanguageChange(event);localizeCalendarChrome()};
localizeCalendarChrome();renderDays();renderDetail();
