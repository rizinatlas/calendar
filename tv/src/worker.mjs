import { WatchRoom } from './room.mjs';
export { WatchRoom };

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    const studio = ['onair.mma.gallery','onair.localhost'].includes(url.hostname);
    if (!studio && !['tv.mma.gallery','localhost','127.0.0.1','tv.localhost'].includes(url.hostname)) return new Response(null, {status:404});
    if (url.pathname === '/') {
      url.pathname = studio ? '/studio.html' : '/index.html';
      return env.ASSETS.fetch(new Request(url, request));
    }
    if (url.pathname.endsWith('.html') || (!studio && url.pathname === '/studio.js')) return new Response(null, {status:404});
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (url.pathname !== '/api/room') return new Response(null, { status: 404 });
    if (request.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 });
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(null, { status: 426 });
    }
    return env.ROOM.get(env.ROOM.idFromName('public')).fetch(request);
  }
};
