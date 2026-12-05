import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {WatchRoom,dayNumber,midnight} from '../src/room.mjs';
import worker from '../src/worker.mjs';
import {checkCapture,captureOptions,makePeer} from '../public/media.js';
import {preferredViewerAddress} from '../public/watermark.js';

const offer = {type:'offer',sdp:'v=0\r\nexample'};
const answer = {...offer,type:'answer'};
const tracks = [{kind:'video',mid:'0'},{kind:'audio',mid:'1'}];
test('watermark prefers a public IPv4 observed on the viewer connection and otherwise preserves IPv6',()=>{
  const original='2001:db8::a';
  const candidate=(address,type)=>'candidate:123 1 udp 100 '+address+' 3456 typ '+type;
  const publicCandidate=candidate('1.2.3.4','srflx');
  for(const native of ['192.0.2.10','::ffff:192.0.2.10','0:0:0:0:0:ffff:c000:020a']){
    assert.equal(preferredViewerAddress(native,publicCandidate),'192.0.2.10');
  }
  assert.equal(preferredViewerAddress(undefined,publicCandidate),'');
  assert.equal(preferredViewerAddress(original,''),original);
  for(const type of ['host','relay'])assert.equal(preferredViewerAddress(original,candidate('1.2.3.4',type)),original);
  for(const ip of ['10.0.0.1','127.0.0.1','100.64.1.7','172.16.1.2','192.168.1.4','169.254.1.2','240.1.1.1','192.0.2.30','2001:db8::1','999.1.1.1','x.local'])
    assert.equal(preferredViewerAddress(original,candidate(ip,'srflx')),original);
  const sdp=['v=0','a='+candidate('10.0.0.2','host'),'a='+publicCandidate,''].join('\r\n');
  assert.equal(preferredViewerAddress(original,sdp),'1.2.3.4');
  assert.equal(preferredViewerAddress(original,candidate('::ffff:0102:0304','srflx')),'1.2.3.4');
});
function setup(){
  const db = new DatabaseSync(':memory:');
  const sockets = [];
  const sql={exec(query,...args){
    const stmt=db.prepare(query);
    const rows=stmt.columns().length ? stmt.all(...args) : (stmt.run(...args),[]);
    return {toArray:()=>rows};
  }};
  let alarm=null;
  const storage={sql, getAlarm:async()=>alarm, setAlarm:async n=>{alarm=n;},transactionSync(fn){
    db.exec('BEGIN');try{fn();db.exec('COMMIT');}catch(err){db.exec('ROLLBACK');throw err;}
  }};
  const calls=[];
  const room=new WatchRoom({storage,getWebSockets:()=>sockets,waitUntil:p=>p.catch(()=>{})},{ADMIN_KEY:'testing-only'});
  room.api=async(path,method,body)=>{
    calls.push({path,method,body});
    if(path==='new')return {sessionId:'session-'+calls.length};
    if(path.endsWith('/tracks/new'))return {sessionDescription:body.tracks[0].location==='local'?answer:offer};
    return {};
  };
  function socket(studio=false){
    let state={actor:'actor'+sockets.length,nick:'guest-'+sockets.length,admin:false,studio};
    const s={received:[],serializeAttachment:data=>{state=structuredClone(data);},deserializeAttachment:()=>structuredClone(state),
      send(data){this.received.push(JSON.parse(data));},close(){}};
    sockets.push(s);return s;
  }
  return {room,sql,socket,calls,storage};
}
test('same-origin sockets only and publisher UI only on onair',async()=>{
  const assets={fetch:r=>new Response(new URL(r.url).pathname)};
  for(const [host,path] of [['tv.mma.gallery','/index.html'],['onair.mma.gallery','/studio.html']]){
    assert.equal(await (await worker.fetch(new Request('https://'+host),{ASSETS:assets})).text(),path);
  }
  assert.equal((await worker.fetch(new Request('https://tv.mma.gallery/studio.html'),{})).status,404);
  assert.equal((await worker.fetch(new Request('https://tv.mma.gallery/api/room',{headers:{Origin:'https://elsewhere.test'}}),{})).status,403);
});
test('anonymous chat is persisted and broadcast to both guests; message and rate limits apply',async()=>{
  const {room,socket,sql}=setup(),a=socket(),b=socket();
  await room.command(a,{op:'chat',text:'  경기 시작  '});
  assert.deepEqual(a.received,b.received);
  assert.equal(b.received[0].row.body,'경기 시작');
  assert.equal(sql.exec('SELECT * FROM chat').toArray().length,1);
  for(const text of ['   ','a'.repeat(401)]) await assert.rejects(room.command(a,{op:'chat',text}));
  for(let i=0;i<11;i++)await room.command(a,{op:'chat',text:'a'});
  await assert.rejects(room.command(a,{op:'chat',text:'a'}),/잠시 후/);
});
test('private greetings carry only the current viewer IP and code, never the shared chat or socket attachment',async t=>{
  const {room,sql}=setup();
  const sockets=[];
  const originalPair=Object.getOwnPropertyDescriptor(globalThis,'WebSocketPair');
  const originalResponse=globalThis.Response;
  globalThis.WebSocketPair=class {
    constructor(){
      this[0]={};
      this[1]={messages:[],send(data){this.messages.push(JSON.parse(data));},
        serializeAttachment(state){this.state=state;}};
    }
  };
  globalThis.Response=class {constructor(body,init){this.status=init.status;}};
  t.after(()=>{
    globalThis.Response=originalResponse;
    if(originalPair) Object.defineProperty(globalThis,'WebSocketPair',originalPair);
    else delete globalThis.WebSocketPair;
  });
  room.ctx.acceptWebSocket=s=>sockets.push(s);
  for(const [host,ip] of [['tv','192.0.2.38'],['tv','2001:db8::a'],['tv','192.0.2.38'],['onair','192.0.2.81']]){
    const req=new Request('https://'+host+'.mma.gallery/api/room',{headers:{'CF-Connecting-IP':ip,'X-Forwarded-For':'198.51.100.20'}});
    assert.equal((await room.fetch(req)).status,101);
    const {state,messages}=sockets.at(-1);
    assert.equal(JSON.stringify(state).includes(ip),false);
    if(host==='tv'){
      assert.equal(messages[0].watermark.ip,ip);
      assert.match(messages[0].watermark.code,/^[A-F0-9]{12}$/);
    }else assert.equal(messages[0].watermark,undefined);
  }
  assert.notEqual(sockets[0].messages[0].watermark.code,sockets[2].messages[0].watermark.code);
  assert.ok(sockets.every(s=>s.messages.length===1));
  assert.equal(sql.exec('SELECT * FROM chat').toArray().length,0);
});
test('KST midnight deletes persisted messages, clears connected viewers, preserves live broadcast',async()=>{
  const {room,socket,sql}=setup(),a=socket();
  const at=Date.parse('2026-12-05T14:59:59.999Z'),next=at+1;
  assert.equal(midnight(at),next);assert.equal(dayNumber(at)+1,dayNumber(next));
  room.rollDay(at);await room.command(a,{op:'chat',text:'1라운드'});
  a.serializeAttachment({...a.deserializeAttachment(),cast:{id:'onair',ready:true,until:Date.now()+50000}});
  room.rollDay(next);room.rollDay(next);
  assert.deepEqual(sql.exec('SELECT * FROM chat').toArray(),[]);
  assert.equal(a.received.filter(x=>x.type==='reset').length,1);
  assert.equal(room.live().id,'onair');
});
test('missed midnight alarm is repaired before processing the next chat',async()=>{
  const {room,socket,sql}=setup(),a=socket();room.rollDay(Date.now()-86400000);
  await room.command(a,{op:'chat',text:'yesterday'});
  await room.webSocketMessage(a,JSON.stringify({id:1,op:'chat',text:'today'}));
  assert.deepEqual(sql.exec('SELECT body FROM chat').toArray().map(r=>r.body),['today']);
});
test('studio authentication is required; one broadcaster; viewers subscribe only to the active publication',async()=>{
  const {room,socket,calls}=setup(),host=socket(true),guest=socket(),other=socket(true);
  const publish={op:'publish',description:offer,tracks};
  await assert.rejects(room.command(guest,publish));
  await assert.rejects(room.command(guest,{op:'auth',key:'testing-only'}));
  await assert.rejects(room.command(host,{op:'auth',key:'bad'}));
  for(const s of [host,other])await room.command(s,{op:'auth',key:'testing-only'});
  await assert.rejects(room.command(host,{...publish,tracks:[tracks[0]]}));
  const published=await room.command(host,publish);
  assert.equal(published.description.type,'answer');assert.equal(room.live(),null);
  await assert.rejects(room.command(other,publish));
  await room.command(host,{op:'ready',live:published.live});
  const view=await room.command(guest,{op:'watch',live:published.live,tracks:[{kind:'other'}]});
  assert.equal(view.description.type,'offer');
  assert.deepEqual(calls.at(-1).body.tracks.map(t=>t.trackName),['video','audio']);
  await assert.rejects(room.command(other,{op:'answer',token:view.token,description:answer}));
  await room.command(guest,{op:'answer',token:view.token,description:answer});
  assert.equal(calls.at(-1).method,'PUT');
  await assert.rejects(room.command(guest,{op:'stop',live:published.live}));
  await room.command(host,{op:'stop',live:published.live});
  assert.equal(room.live(),null);assert.ok(calls.at(-1).path.endsWith('/tracks/close'));
});
test('failed publication releases the slot; disconnect and alarm clear stale broadcasts',async()=>{
  const {room,socket}=setup(),s=socket(true);
  await room.command(s,{op:'auth',key:'testing-only'});
  const api=room.api;room.api=async()=>{throw new Error('offline');};
  await assert.rejects(room.command(s,{op:'publish',description:offer,tracks}));
  assert.equal(room.host(),undefined);room.api=api;
  for(const reason of ['close','alarm']){
    const pub=await room.command(s,{op:'publish',description:offer,tracks});
    await room.command(s,{op:'ready',live:pub.live});
    if(reason==='close') room.webSocketClose(s,1000);
    else{const u=s.deserializeAttachment();u.cast.until=0;s.serializeAttachment(u);await room.alarm();}
    assert.equal(room.live(),null);
  }
});
test('tab capture excludes browser chrome; source mismatch and missing game audio fail before publication',()=>{
  assert.equal(captureOptions('browser','720/30').video.displaySurface,'browser');
  assert.equal(captureOptions('browser','720/30').monitorTypeSurfaces,'exclude');
  const t={getSettings:()=>({displaySurface:'browser'})};
  const stream={getVideoTracks:()=>[t],getAudioTracks:()=>[{readyState:'live'}]};
  assert.equal(checkCapture(stream,'browser'),stream);assert.equal(t.contentHint,'motion');
  assert.throws(()=>checkCapture(stream,'monitor'));
  assert.throws(()=>checkCapture({...stream,getAudioTracks:()=>[]},'browser'),/오디오/);
});

test('TURN credentials are issued for authorized publishers and current viewers only',async t=>{
  const {room,socket}=setup(), host=socket(true), guest=socket();
  room.env.TURN_KEY_ID='test-id'; room.env.TURN_KEY_API_TOKEN='test-secret';
  const servers=[{urls:['turns:turn.cloudflare.com:443?transport=tcp'],username:'viewer',credential:'temporary'}];
  const mint=t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'https://rtc.live.cloudflare.com/v1/turn/keys/test-id/credentials/generate-ice-servers');
    assert.equal(options.headers.Authorization,'Bearer test-secret');
    assert.equal(JSON.parse(options.body).ttl,43200);
    return Response.json({iceServers:servers},{status:201});
  });
  await assert.rejects(room.command(guest,{op:'publisher-ice'}));
  await assert.rejects(room.command(guest,{op:'watch',live:'offline',turn:true}));
  assert.equal(mint.mock.callCount(),0);
  await room.command(host,{op:'auth',key:'testing-only'});
  assert.deepEqual((await room.command(host,{op:'publisher-ice'})).iceServers,servers);
  const {live}=await room.command(host,{op:'publish',description:offer,tracks});
  await room.command(host,{op:'ready',live});
  assert.deepEqual((await room.command(guest,{op:'watch',live,turn:true})).iceServers,servers);
  assert.deepEqual((await room.command(guest,{op:'watch',live})).iceServers,[]);
  assert.equal(mint.mock.callCount(),2);
  mint.mock.mockImplementation(async()=>new Response(null,{status:503}));
  const direct=await room.command(guest,{op:'watch',live,turn:true});
  assert.equal(direct.description.type,'offer');
  assert.deepEqual(direct.iceServers,[]);
});

test('normal connections keep all ICE paths and the diagnostic link requires TLS relay on 443',t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'RTCPeerConnection');
  globalThis.RTCPeerConnection=class {constructor(config){this.config=config;}};
  t.after(()=>{
    if (original) Object.defineProperty(globalThis,'RTCPeerConnection',original);
    else delete globalThis.RTCPeerConnection;
  });
  const tls='turns:turn.cloudflare.com:443?transport=tcp';
  const servers=[{urls:'stun:stun.cloudflare.com:3478'},{
    urls:['turn:turn.cloudflare.com:3478?transport=udp',tls],username:'u',credential:'temporary'
  }];
  assert.deepEqual(makePeer(servers).config.iceServers,servers);
  assert.equal(makePeer().config.iceTransportPolicy,'all');
  assert.deepEqual(makePeer(servers,true).config,{
    iceServers:[{...servers[1],urls:[tls]}],iceTransportPolicy:'relay',bundlePolicy:'max-bundle'
  });
  assert.throws(()=>makePeer([],true),/TLS/);
});
