function dottedIPv4(address) {
  if (!address) return '';
  if (address.includes(':')) {
    // Canonicalization also handles e.g. ::ffff:192.0.2.10 and ::ffff:c000:20a.
    let canonical;
    try { canonical = new URL('http://[' + address + ']').hostname; }
    catch { return ''; }
    const match = /^\[::ffff:([\da-f]+):([\da-f]+)\]$/i.exec(canonical);
    if (!match) return '';
    const hi = parseInt(match[1],16), lo = parseInt(match[2],16);
    return [hi >>> 8, hi & 255, lo >>> 8, lo & 255].join('.');
  }
  const octets = address.split('.');
  return octets.length === 4 && octets.every(n => /^(0|[1-9]\d{0,2})$/.test(n) && Number(n) <= 255) ? address : '';
}

function isPublicIPv4(address) {
  const [a,b,c] = address.split('.').map(Number);
  return a > 0 && a < 224 && a !== 10 && a !== 127 &&
    !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && (b === 168 ||
      (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) &&
    !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) &&
    !(a === 203 && b === 0 && c === 113);
}

// A local srflx candidate carries the address observed by our existing STUN/TURN service.
export function preferredViewerAddress(original, localCandidates = '') {
  const direct = dottedIPv4(original);
  if (direct || !original?.includes(':')) return direct;
  for (const line of localCandidates.split(/\r?\n/)) {
    const match = /^(?:a=)?candidate:\S+\s+\d+\s+\S+\s+\d+\s+(\S+)\s+\d+\s+typ\s+srflx(?:\s|$)/i.exec(line);
    const address = match && dottedIPv4(match[1]);
    if (address && isPublicIPv4(address)) return address;
  }
  return original;
}

// Position against the visible picture, including when object-fit adds letterboxing.
export function createWatermark(video, mark) {
  let running = false, nextPulse, hidePulse;
  let viewer, address;
  let top = Math.random() < 0.5, horizontal = 0.5;

  function position() {
    if (mark.hidden || !video.videoWidth || !video.videoHeight) return;
    const w = video.clientWidth, h = video.clientHeight;
    const scale = Math.min(w / video.videoWidth, h / video.videoHeight);
    const pictureW = video.videoWidth * scale, pictureH = video.videoHeight * scale;
    const margin = Math.min(12, pictureW * .04);
    mark.style.maxWidth = Math.max(1, pictureW - 2 * margin) + 'px';
    const left = (w - pictureW) / 2 + margin;
    const freeW = Math.max(0, pictureW - 2 * margin - mark.offsetWidth);
    const freeH = Math.max(0, pictureH - mark.offsetHeight);
    mark.style.left = (left + horizontal * freeW) + 'px';
    mark.style.top = ((h - pictureH) / 2 + freeH * (top ? .06 : .91)) + 'px';
  }

  function pulse() {
    horizontal = Math.random();
    mark.hidden = false;
    position();
    hidePulse = setTimeout(() => {
      mark.hidden = true;
      top = !top;
    }, 2200);
    nextPulse = setTimeout(pulse, 5000);
  }

  function stop() {
    running = false;
    clearTimeout(nextPulse);
    clearTimeout(hidePulse);
    mark.hidden = true;
  }

  function start() {
    if (running || !mark.textContent || video.paused || video.readyState < 2 || document.hidden) return;
    running = true;
    nextPulse = setTimeout(pulse, 700);
  }

  function render() {
    const label = address && ((address.includes(':') ? 'IPv6 ' : 'IPv4 ') + address);
    mark.textContent = viewer?.code ? [label, '#' + viewer.code].filter(Boolean).join(' · ') : '';
    position();
  }

  function identify(identity) {
    viewer = identity;
    stop();
    address = preferredViewerAddress(identity?.ip);
    render();
    start();
  }

  function useLocalCandidates(candidates) {
    if (!address?.includes(':') || !candidates) return;
    const preferred = preferredViewerAddress(address, candidates);
    if (preferred !== address) {
      address = preferred;
      render();
    }
  }

  new ResizeObserver(position).observe(video);
  video.addEventListener('resize', position);
  video.addEventListener('playing', start);
  for (const event of ['pause','emptied','waiting']) video.addEventListener(event, stop);
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : start());
  return {identify, stop, useLocalCandidates};
}
