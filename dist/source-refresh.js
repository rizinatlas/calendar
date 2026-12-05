export function setupGongRefresh(monthKey, mergeMonth) {
  const gongRefreshButton=document.querySelector('#refresh-gong');
  const gongRefreshStatus=document.querySelector('#refresh-status');
  gongRefreshButton.addEventListener('click',async()=>{
    const selectedMonth = monthKey();
    const [year, month] = selectedMonth.split('-');
    gongRefreshButton.disabled=true;
    const lang=document.documentElement.lang;
    gongRefreshStatus.textContent=lang==='ja'?`${year}.${String(month).padStart(2,'0')} GONG日程を確認中…`:lang==='en'?`Checking GONG schedule for ${year}.${String(month).padStart(2,'0')}…`:`${year}.${String(month).padStart(2,'0')} GONG 일정을 확인 중…`;
    try{
      const response=await fetch(`/api/gonkaku?year=${year}&month=${month}`,{cache:'no-store'});
      if(!response.ok)throw new Error('source unavailable');
      const payload=await response.json();
      if(payload.error||!Array.isArray(payload.events))throw new Error('source unavailable');
      const records = payload.events.filter(item => item.date?.startsWith(selectedMonth + '-'));
      const added = mergeMonth(selectedMonth, records), matched = records.length - added;
      gongRefreshStatus.textContent=lang==='ja'?`${year}.${String(month).padStart(2,'0')}: ${added}件追加、${matched}件は登録済み`:lang==='en'?`${year}.${String(month).padStart(2,'0')}: ${added} added, ${matched} already listed`:`${year}.${String(month).padStart(2,'0')} 확인: ${added}건 추가, ${matched}건 기존 일정과 일치`;
    }catch{gongRefreshStatus.textContent=lang==='ja'?'GONG日程を取得できませんでした。しばらくしてから再試行してください。':lang==='en'?'Could not load the GONG schedule. Please try again later.':'GONG 일정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'}
    finally{gongRefreshButton.disabled=false}
  });
}
