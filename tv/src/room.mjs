const DAY = 86400000;
export const dayNumber = (time) => Math.floor((time + 9 * 3600000) / DAY);
export const midnight = (time) => (dayNumber(time) + 1) * DAY - 9 * 3600000;
const HISTORY = 100;
const LEASE = 90000;
const stateOf = (s) => s.deserializeAttachment();
const save = (s, data) => s.serializeAttachment({ ...stateOf(s), ...data });
const send = (s, data) => { try { s.send(JSON.stringify(data)); } catch { /* Closing socket. */ } };
const check = (condition, message) => { if (!condition) throw new Error(message); };
async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
function sdp(value, type) {
  check(value?.type === type && typeof value.sdp === 'string' && value.sdp.startsWith('v=0') && value.sdp.length < 64000, '세션 정보가 올바르지 않습니다.');
  return { type, sdp: value.sdp };
}
export class WatchRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.db = ctx.storage.sql;
    this.db.exec('CREATE TABLE IF NOT EXISTS chat (id INTEGER PRIMARY KEY, nick TEXT, body TEXT, at INTEGER)');
    this.db.exec('CREATE TABLE IF NOT EXISTS calendar (id INTEGER PRIMARY KEY CHECK (id=1), day INTEGER)');
    this.db.exec('CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, n INTEGER, until INTEGER)');
  }
  sockets() { return this.ctx.getWebSockets(); }
  broadcast(data) { for (const socket of this.sockets()) send(socket, data); }
  host() { return this.sockets().find(s => stateOf(s)?.cast); }
  live() {
    const cast = stateOfSafe(this.host())?.cast;
    return cast?.ready && cast.until > Date.now() ? cast : null;
  }
  rollDay(now) {
    const day = dayNumber(now);
    const row = this.db.exec('SELECT day FROM calendar WHERE id=1').toArray()[0];
    if (row?.day === day) return;
    this.ctx.storage.transactionSync(() => {
      this.db.exec('DELETE FROM chat');
      this.db.exec('DELETE FROM limits WHERE until <= ?', now);
      this.db.exec('INSERT OR REPLACE INTO calendar VALUES (1,?)', day);
    });
    if (row) this.broadcast({ type: 'reset', day });
  }
  async schedule() {
    const now = Date.now();
    const expiry = stateOfSafe(this.host())?.cast?.until || Infinity;
    const next = Math.min(midnight(now), expiry);
    const existing = await this.ctx.storage.getAlarm();
    if (existing === null || existing <= now || existing > next) await this.ctx.storage.setAlarm(next);
  }
  async alarm() {
    const now = Date.now();
    this.rollDay(now);
    const host = this.host();
    if (host && stateOf(host).cast.until <= now) this.stop(host);
    if (this.sockets().length || this.db.exec('SELECT 1 FROM chat LIMIT 1').toArray().length) await this.schedule();
  }
  charge(key, max, period) {
    const now = Date.now();
    const row = this.db.exec('SELECT n,until FROM limits WHERE key=?', key).toArray()[0];
    if (row && row.until > now) {
      check(row.n < max, '요청이 많습니다. 잠시 후 다시 시도해 주세요.');
      this.db.exec('UPDATE limits SET n=n+1 WHERE key=?', key);
    } else this.db.exec('INSERT OR REPLACE INTO limits VALUES (?,1,?)', key, now + period);
  }
  async fetch(request) {
    const now = Date.now();
    const ip = request.headers.get('CF-Connecting-IP') || '';
    const actor = await digest(dayNumber(now) + '/' + (ip || 'local'));
    this.rollDay(Date.now());
    try { this.charge('join/'+actor, 100, 60000); }
    catch { return new Response(null, { status: 429 }); }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    const code = crypto.randomUUID().replaceAll('-', '').slice(0,12).toUpperCase();
    const nick = '관객-' + code.slice(0,6).toLowerCase();
    const studio = ['onair.mma.gallery','onair.localhost'].includes(new URL(request.url).hostname);
    pair[1].serializeAttachment({ nick, actor, studio, admin: false });
    const rows = this.db.exec('SELECT * FROM (SELECT * FROM chat ORDER BY id DESC LIMIT ?) ORDER BY id', HISTORY).toArray();
    const hello = {type:'hello', nick, rows, day:dayNumber(Date.now()), live:this.live()?.id || null};
    if (!studio) hello.watermark = {ip, code};
    send(pair[1], hello);
    await this.schedule();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  async api(path, method = 'POST', body) {
    const { SFU_APP_ID, SFU_APP_SECRET } = this.env;
    check(SFU_APP_ID && SFU_APP_SECRET, 'Cloudflare Realtime 송출 설정이 필요합니다.');
    const response = await fetch('https://rtc.live.cloudflare.com/v1/apps/' + encodeURIComponent(SFU_APP_ID) + '/sessions/' + path, {
      method, headers: { Authorization: 'Bearer ' + SFU_APP_SECRET, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000)
    });
    const result = await response.json().catch(() => ({}));
    check(response.ok && !result.errorCode && !result.tracks?.some(t => t.errorCode), '영상 중계 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    return result;
  }
  async iceServers() {
    const {TURN_KEY_ID, TURN_KEY_API_TOKEN} = this.env;
    if (!TURN_KEY_ID || !TURN_KEY_API_TOKEN) return [];
    try {
      const url = 'https://rtc.live.cloudflare.com/v1/turn/keys/' + encodeURIComponent(TURN_KEY_ID) + '/credentials/generate-ice-servers';
      const response = await fetch(url, {
        method: 'POST',
        headers: {Authorization: 'Bearer ' + TURN_KEY_API_TOKEN, 'Content-Type': 'application/json'},
        body: JSON.stringify({ttl: 12 * 3600}),
        signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const {iceServers} = await response.json();
      if (!Array.isArray(iceServers) || !iceServers.some(s => s.username && s.credential)) throw new Error('Invalid ICE configuration');
      return iceServers;
    } catch {
      console.warn('TURN credentials unavailable; using direct ICE.');
      return [];
    }
  }
  closeTracks(cast) {
    if (!cast?.session || !cast.tracks?.length) return;
    this.ctx.waitUntil(this.api(cast.session+'/tracks/close', 'PUT', { force:true, tracks:cast.tracks.map(t => ({mid:t.mid})) }).catch(() => {}));
  }
  stop(socket) {
    const cast = stateOf(socket)?.cast;
    if (!cast) return;
    save(socket, { cast:null });
    this.closeTracks(cast);
    if (cast.ready) this.broadcast({type:'live', id:null});
  }
  webSocketClose(socket, code) {
    this.stop(socket);
    try { socket.close(code === 1000 ? 1000 : 1001, 'closed'); } catch { /* Already closed. */ }
  }
  webSocketError(socket) { this.webSocketClose(socket, 1001); }
  async webSocketMessage(socket, raw) {
    let id;
    try {
      check(typeof raw === 'string' && raw.length <= 70000, '요청이 너무 큽니다.');
      const packet = JSON.parse(raw);
      id = packet.id;
      check(Number.isSafeInteger(id) && id > 0, '잘못된 요청입니다.');
      this.rollDay(Date.now());
      const result = await this.command(socket, packet);
      send(socket, {type:'reply', id, result:result || {}});
    } catch (err) {
      send(socket, {type:'reply', id, error:err instanceof SyntaxError ? '잘못된 요청입니다.' : String(err.message).slice(0,160)});
    }
  }
  async command(socket, msg) {
    const user = stateOf(socket);
    if (msg.op === 'chat') {
      const body = typeof msg.text === 'string' ? msg.text.trim() : '';
      check(body && body.length <= 400, '메시지는 1~400자로 입력해 주세요.');
      this.charge('chat/'+user.actor, 12, 10000);
      const at = Date.now();
      const row = this.db.exec('INSERT INTO chat (nick,body,at) VALUES (?,?,?) RETURNING *', user.nick, body, at).toArray()[0];
      this.broadcast({type:'chat', row, day:dayNumber(at)});
      return;
    }
    if (msg.op === 'auth') {
      check(user.studio, '송출실에서 로그인해 주세요.');
      this.charge('auth/'+user.actor, 8, 300000);
      check(this.env.ADMIN_KEY && typeof msg.key === 'string' && msg.key.length <= 512, '관리자 키를 확인해 주세요.');
      check(await digest(msg.key) === await digest(this.env.ADMIN_KEY), '관리자 키를 확인해 주세요.');
      save(socket, {admin:true});
      return;
    }
    if (msg.op === 'watch') return this.subscribe(socket, msg);
    if (msg.op === 'answer') {
      const view = user.view;
      check(view?.session && view.token === msg.token && this.live()?.id === view.live, '방송이 변경되었습니다.');
      save(socket, {view:null});
      await this.api(view.session+'/renegotiate', 'PUT', {sessionDescription:sdp(msg.description,'answer')});
      return;
    }
    check(user.admin, '관리자 모드에서만 송출할 수 있습니다.');
    if (msg.op === 'publisher-ice') {
      this.charge('publisher-ice/'+user.actor, 10, 60000);
      return {iceServers: await this.iceServers()};
    }
    if (msg.op === 'publish') return this.publish(socket,msg);
    if (msg.op === 'stop') { if (user.cast?.id === msg.live) this.stop(socket); return; }
    check(user.cast && user.cast.id === msg.live && user.cast.session, '송출 세션이 종료되었습니다.');
    if (msg.op === 'ready' || msg.op === 'heartbeat') {
      const ready = msg.op === 'ready' || user.cast.ready;
      save(socket, {cast:{...user.cast, ready, until:Date.now()+LEASE}});
      if (ready && !user.cast.ready) this.broadcast({type:'live', id:user.cast.id});
      return;
    }
    throw new Error('지원하지 않는 요청입니다.');
  }
  async publish(socket,msg) {
    const description = sdp(msg.description,'offer');
    const tracks = msg.tracks;
    check(Array.isArray(tracks) && tracks.length === 2 &&
      tracks.some(t => t.kind === 'video') && new Set(tracks.map(t=>t.kind)).size === tracks.length &&
      new Set(tracks.map(t=>t.mid)).size === tracks.length &&
      tracks.every(t => ['audio','video'].includes(t.kind) && typeof t.mid === 'string' && /^\d{1,4}$/.test(t.mid)), '영상 트랙을 확인해 주세요.');
    const existing = this.host();
    if (existing && stateOf(existing).cast.until <= Date.now()) this.stop(existing);
    check(!this.host(), '이미 송출 중인 관리자가 있습니다.');
    const cast = {id:crypto.randomUUID(), until:Date.now()+LEASE, ready:false,
      tracks:tracks.map(t => ({location:'local', mid:t.mid, trackName:t.kind}))};
    save(socket, {cast});
    try {
      await this.schedule();
      cast.session = (await this.api('new')).sessionId;
      check(cast.session, '송출 세션 생성에 실패했습니다.');
      const result = await this.api(cast.session+'/tracks/new','POST',{sessionDescription:description, tracks:cast.tracks});
      check(stateOfSafe(this.host())?.cast?.id === cast.id && stateOf(socket).cast?.id === cast.id, '송출이 취소되었습니다.');
      const answer = sdp(result.sessionDescription,'answer');
      save(socket, {cast});
      return {live:cast.id, description:answer};
    } catch (err) {
      if (stateOf(socket).cast?.id === cast.id) save(socket,{cast:null});
      this.closeTracks(cast);
      throw err;
    }
  }
  async subscribe(socket,msg) {
    const cast = this.live();
    check(cast && cast.id === msg.live, '현재 진행 중인 방송이 없습니다.');
    this.charge('watch/'+stateOf(socket).actor, 40, 60000);
    const token = crypto.randomUUID();
    save(socket,{view:{token,live:cast.id}});
    const session = (await this.api('new')).sessionId;
    check(session, '시청 세션을 만들지 못했습니다.');
    const tracks = cast.tracks.map(t => ({location:'remote', sessionId:cast.session, trackName:t.trackName}));
    const result = await this.api(session+'/tracks/new', 'POST', {tracks});
    const offer = sdp(result.sessionDescription,'offer');
    const iceServers = msg.turn === true ? await this.iceServers() : [];
    check(stateOf(socket).view?.token === token && this.live()?.id === cast.id, '방송이 변경되었습니다.');
    save(socket,{view:{token,live:cast.id,session}});
    return {token, description:offer, iceServers};
  }
}
function stateOfSafe(s) { return s ? stateOf(s) : null; }
