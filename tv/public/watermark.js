// Position against the visible picture, including when object-fit adds letterboxing.
export function createWatermark(video, mark) {
  let running = false, nextPulse, hidePulse;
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
    nextPulse = setTimeout(pulse, 30000 + Math.random() * 15000);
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

  function identify(identity) {
    stop();
    mark.textContent = identity?.code ? [identity.ip, '#' + identity.code].filter(Boolean).join(' · ') : '';
    start();
  }

  new ResizeObserver(position).observe(video);
  video.addEventListener('resize', position);
  video.addEventListener('playing', start);
  for (const event of ['pause','emptied','waiting']) video.addEventListener(event, stop);
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : start());
  return {identify, stop};
}
