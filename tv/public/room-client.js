export const el = id => document.getElementById(id);
export function connect(notify, disconnected) {
  let socket, sequence = 0, delay = 500;
  const pending = new Map();
  function open() {
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/room');
    socket.onmessage = e => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'hello') delay = 500;
      if (msg.type !== 'reply') { notify(msg); return; }
      const item = pending.get(msg.id);
      if (!item) return;
      clearTimeout(item.timer);
      pending.delete(msg.id);
      if (msg.error) item.reject(new Error(msg.error));
      else item.resolve(msg.result);
    };
    socket.onclose = () => {
      for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error('연결이 끊겼습니다.')); }
      pending.clear(); disconnected();
      setTimeout(open, delay);
      delay = Math.min(delay * 2, 12000);
    };
  }
  open();
  return (op, fields = {}) => new Promise((resolve,reject) => {
    if (socket.readyState !== WebSocket.OPEN) { reject(new Error('서버에 다시 연결하고 있습니다.')); return; }
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('서버 응답 시간이 초과되었습니다.')); }, 40000);
    pending.set(id,{resolve,reject,timer});
    socket.send(JSON.stringify({...fields, op, id}));
  });
}
