import {el,connect} from './room-client.js';
import {makePeer,localSDP} from './media.js';
const video = el('viewer'), lines = el('messages');
const tlsOnly = new URLSearchParams(location.search).get('relay') === 'tls';
let pc, liveId, day, attempt = 0, wake, clock, joining = false;
const today = () => Math.floor((Date.now()+32400000)/86400000);
function resetClock() {
  clearTimeout(clock);
  if (day != null && today() > day) { lines.replaceChildren(); day = today(); }
  clock = setTimeout(resetClock, (today()+1)*86400000-32400000-Date.now()+50);
}
document.addEventListener('visibilitychange',resetClock);
function row(message) {
  const entry = document.createElement('div'), nick = document.createElement('b');
  entry.className = 'line'; nick.textContent = message.nick;
  const atEnd = lines.scrollHeight-lines.scrollTop-lines.clientHeight < 50;
  entry.append(nick,document.createTextNode(message.body)); lines.append(entry);
  while (lines.childElementCount > 150) lines.firstElementChild.remove();
  if (atEnd) lines.scrollTop = lines.scrollHeight;
}
function slate(title,note,retry=false) {
  el('player-title').textContent=title; el('player-note').textContent=note; el('slate').hidden=false;
  el('retry').hidden=!retry; el('player').classList.remove('playing'); el('sound').disabled=true;
}
function clearPeer() {
  clearTimeout(wake); joining=false;
  if (pc) { pc.onconnectionstatechange=null; pc.ontrack=null; pc.close(); pc=null; }
  video.srcObject=null;
}
function setLive(id,force=false) {
  if (liveId===id && !force) return;
  ++attempt; clearPeer(); liveId=id;
  el('air').textContent=id?'LIVE':'방송 대기'; el('air').classList.toggle('live',!!id);
  if (id) watch();
  else slate('방송 대기 중','방송이 시작되면 이곳에 경기 화면이 표시됩니다.');
}
function failed(ticket) {
  if (ticket!==attempt) return;
  ++attempt; clearPeer();
  slate('영상 재연결 중','연결을 다시 시도하고 있습니다.',true);
  wake=setTimeout(watch,7000);
}
async function watch() {
  if (!liveId || joining) return;
  clearTimeout(wake); clearPeer(); joining=true;
  const ticket=++attempt;
  try {
    slate('방송 연결 중','경기 화면을 불러오고 있습니다.');
    const offer=await call('watch',{live:liveId,turn:true});
    if (ticket!==attempt) return;
    const peer=pc=makePeer(offer.iceServers,tlsOnly), stream=new MediaStream();
    peer.ontrack=e=>{stream.addTrack(e.track); video.srcObject=stream; video.play().catch(()=>{});};
    peer.onconnectionstatechange=()=>{
      if (peer.connectionState==='failed') failed(ticket);
      if (peer.connectionState==='disconnected') { clearTimeout(wake); wake=setTimeout(()=>failed(ticket),8000); }
      if (peer.connectionState==='connected') clearTimeout(wake);
    };
    await peer.setRemoteDescription(offer.description);
    const description=await localSDP(peer,'answer');
    if (ticket!==attempt) return;
    await call('answer',{token:offer.token,description});
    if (ticket!==attempt) return;
    joining=false;
    if (video.readyState<2 || video.paused) {
      slate('방송 연결 중','경기 영상의 첫 화면을 기다리고 있습니다.',true);
      wake=setTimeout(()=>{if (video.readyState<2 || video.paused) failed(ticket);},15000);
    }
  } catch { failed(ticket); }
}
video.onplaying=()=>{
  if (!liveId || !pc) return;
  clearTimeout(wake); el('slate').hidden=true; el('player').classList.add('playing'); el('sound').disabled=false;
};
const call=connect(msg=>{
  if (msg.type==='hello') {
    day=msg.day; lines.replaceChildren(); msg.rows.forEach(row); lines.scrollTop=lines.scrollHeight; resetClock();
    el('nickname').textContent=msg.nick; el('connection').textContent='연결됨';
    el('message').disabled=false; el('send').disabled=false; setLive(msg.live);
  } else if (msg.type==='chat') {
    if (msg.day!==day) {lines.replaceChildren();day=msg.day;}
    row(msg.row);
  } else if (msg.type==='reset') {lines.replaceChildren();day=msg.day;resetClock();}
  else if (msg.type==='live') setLive(msg.id);
},()=>{
  el('connection').textContent='재연결 중'; el('message').disabled=true; el('send').disabled=true;
  setLive(null,true);
});
el('chat-form').onsubmit=async e=>{
  e.preventDefault();const input=el('message'), text=input.value.trim();if(!text)return;
  input.value='';
  try {await call('chat',{text});el('chat-note').textContent='매일 00:00 (한국·일본 시간) 대화가 초기화됩니다.';}
  catch(err){if(!input.value)input.value=text;el('chat-note').textContent=err.message;}
};
el('sound').onclick=async()=>{video.muted=!video.muted;await video.play().catch(()=>{});el('sound').textContent=video.muted?'소리 켜기':'소리 끄기';};
el('retry').onclick=()=>{setLive(liveId,true);};
el('full').onclick=async()=>{
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (el('player').requestFullscreen) await el('player').requestFullscreen();
    else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
  } catch {el('chat-note').textContent='이 기기에서는 전체화면을 사용할 수 없습니다.';}
};
document.onfullscreenchange=()=>{el('full').textContent=document.fullscreenElement?'전체화면 종료':'전체화면';};
