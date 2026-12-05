import {el,connect} from './room-client.js';
import {captureOptions,checkCapture,makePeer,localSDP,waitFor} from './media.js';
const note = text => { el('studio-status').textContent=text; };
let source, pc, broadcast, pulse, meterTimer, audioContext, revision=0, busy=false, authenticated=false;
const call=connect(msg=>{
  if (msg.type==='hello' || msg.type==='live') {
    const live=msg.type==='hello'?msg.live:msg.id;
    el('air').textContent=live?'LIVE':'방송 대기'; el('air').classList.toggle('live',Boolean(live));
    if (msg.type==='live' && !live && broadcast && !busy) end('방송이 종료되었습니다.');
  }
},()=>{
  end('연결이 끊겼습니다. 다시 연결한 뒤 관리자 키로 입장해 주세요.');
  authenticated=false; el('panel').hidden=true; el('login').hidden=false;
});
function controls() {
  el('select-source').disabled=busy || !!broadcast;
  el('start').disabled=!source || busy || !!broadcast;
  el('stop').disabled=!source;
  el('mode').disabled=busy || !!source; el('quality').disabled=busy || !!source;
}
function end(message) {
  ++revision; clearInterval(pulse); clearInterval(meterTimer);
  const previous=broadcast; broadcast=null; busy=false;
  if (pc) {pc.onconnectionstatechange=null;pc.close();pc=null;}
  if (source) {for(const t of source.getTracks()){t.onended=null;t.stop();}source=null;}
  if (audioContext) {audioContext.close().catch(()=>{});audioContext=null;}
  el('preview').srcObject=null; el('preview-box').hidden=true; controls(); note(message);
  if(previous) call('stop',{live:previous}).catch(()=>{});
}
el('login').onsubmit=async e=>{
  e.preventDefault();
  const key=el('key').value;el('key').value='';
  try {
    await call('auth',{key});authenticated=true;el('panel').hidden=false;el('login').hidden=true;
    note('경기 탭을 선택하면 송출 전에 화면과 소리를 확인할 수 있습니다.');controls();
  }catch(err){note(err.message);}
};
el('source-form').onsubmit=e=>{
  e.preventDefault();
  try {
    const url=new URL(el('source-url').value);
    if (!['http:','https:'].includes(url.protocol)) throw new Error();
    window.open(url.href,'_blank','noopener,noreferrer');
    note('열린 경기 탭을 확인한 뒤 송출실로 돌아와 공유 화면을 선택해 주세요.');
  }catch{note('http 또는 https 웹페이지 주소를 입력해 주세요.');}
};
el('mode').onchange=()=>{
  el('share-help').textContent=el('mode').value==='browser'
    ? '경기 탭을 선택하고 ‘탭 오디오 공유’를 켜세요. 주소창과 다른 탭은 공유되지 않습니다.'
    : '창이나 디스플레이의 보이는 영역과 선택한 소리가 전송됩니다. 경기 플레이어를 전체화면으로 열고 메뉴·알림이 보이지 않는지 미리보기에서 확인하세요.';
};
function audioMeter(stream) {
  el('audio-note').replaceChildren('경기 오디오 연결됨');
  try {
    const context=audioContext=new AudioContext();
    const analyser=context.createAnalyser();analyser.fftSize=256;
    context.createMediaStreamSource(stream).connect(analyser);
    const level=document.createElement('meter');level.id='audio-level';level.max=1;level.setAttribute('aria-label','경기 오디오 레벨');el('audio-note').append(level);
    const samples=new Uint8Array(analyser.fftSize);
    context.resume().catch(()=>{});
    meterTimer=setInterval(()=>{analyser.getByteTimeDomainData(samples);let peak=0;for(const n of samples)peak=Math.max(peak,Math.abs(n-128)/128);level.value=peak;},180);
  }catch{ /* Some devices can share audio without an analyser. */ }
}
el('select-source').onclick=async()=>{
  if (!authenticated || busy || broadcast) return;
  end(''); const ticket=revision; let picked;
  busy=true; controls();
  try {
    if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('데스크톱 Chrome 또는 Edge의 HTTPS 페이지에서 송출실을 열어 주세요.');
    const mode=el('mode').value;
    picked=await navigator.mediaDevices.getDisplayMedia(captureOptions(mode,el('quality').value));
    if(ticket!==revision) {picked.getTracks().forEach(t=>t.stop());return;}
    source=checkCapture(picked,mode);
    for (const t of source.getTracks()) t.onended=()=>end('브라우저에서 화면 또는 소리 공유를 종료했습니다.');
    el('preview').srcObject=source;el('preview-box').hidden=false;
    audioMeter(source);
    note('경기 화면과 소리 레벨을 확인한 뒤 방송 시작을 누르세요.');
  }catch(err){
    picked?.getTracks().forEach(t=>t.stop());
    if(ticket===revision)note(err.name==='NotAllowedError'?'화면 선택이 취소되었거나 공유 권한이 꺼져 있습니다.':err.message);
  }finally{if(ticket===revision){busy=false;controls();}}
};
el('start').onclick=async()=>{
  if(!source || busy || broadcast)return;
  const ticket=revision;
  busy=true;controls();note('영상 중계 서버에 연결하고 있습니다.');
  try {
    const peer=pc=makePeer();
    const links=source.getTracks().map(track=>({track,tx:peer.addTransceiver(track,{direction:'sendonly',streams:[source]})}));
    const description=await localSDP(peer,'offer');
    if(ticket!==revision)return;
    const result=await call('publish',{description,tracks:links.map(({track,tx})=>({kind:track.kind,mid:tx.mid}))});
    if(ticket!==revision){call('stop',{live:result.live}).catch(()=>{});return;}
    broadcast=result.live;
    await peer.setRemoteDescription(result.description);
    await waitFor(peer,'connectionstatechange',()=>peer.connectionState==='connected',25000);
    if(ticket!==revision)return;
    await call('ready',{live:broadcast});
    if(ticket!==revision)return;
    peer.onconnectionstatechange=()=>{if(peer.connectionState==='failed')end('영상 연결이 끊겼습니다. 공유 화면을 다시 선택해 주세요.');};
    pulse=setInterval(()=>{
      if (peer.connectionState==='connected') call('heartbeat',{live:broadcast}).catch(err=>end(err.message));
    },20000);
    note('방송 중입니다. 시청자는 tv.mma.gallery에서 경기와 채팅을 볼 수 있습니다.');
  }catch(err){if(ticket===revision)end(err.message);}
  finally{if(ticket===revision){busy=false;controls();}}
};
el('stop').onclick=()=>end('화면과 경기 소리 송출을 종료했습니다.');
window.addEventListener('pagehide',()=>end(''));
