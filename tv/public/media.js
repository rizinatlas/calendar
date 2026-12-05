export function makePeer(iceServers = [], tlsOnly = false) {
  let servers = iceServers;
  if (tlsOnly) {
    servers = iceServers.flatMap(server => {
      const urls = [server.urls].flat().filter(url => /^turns:[^?]+:443\?transport=tcp$/i.test(url));
      return urls.length ? [{...server, urls}] : [];
    });
    if (!servers.length) throw new Error('TLS 중계 경로를 준비하지 못했습니다.');
  } else if (!servers.length) {
    servers = [{urls:'stun:stun.cloudflare.com:3478'}];
  }
  return new RTCPeerConnection({iceServers:servers, iceTransportPolicy:tlsOnly?'relay':'all', bundlePolicy:'max-bundle'});
}
export function waitFor(pc, event, ready, timeout = 18000) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer); pc.removeEventListener(event, changed); pc.removeEventListener('connectionstatechange', changed);
    };
    const changed = () => {
      if (ready()) { cleanup(); resolve(); }
      else if (['closed','failed'].includes(pc.connectionState)) { cleanup(); reject(new Error('영상 연결이 종료되었습니다.')); }
    };
    const timer = setTimeout(() => { cleanup(); reject(new Error('영상 연결 시간이 초과되었습니다. 네트워크를 확인해 주세요.')); },timeout);
    pc.addEventListener(event,changed); pc.addEventListener('connectionstatechange',changed); changed();
  });
}
export async function localSDP(pc, type) {
  await pc.setLocalDescription(type === 'offer' ? await pc.createOffer() : await pc.createAnswer());
  // Some networks never answer a UDP probe even when TLS has already produced a candidate.
  try {
    await waitFor(pc,'icegatheringstatechange',() => pc.iceGatheringState === 'complete',10000);
  } catch (error) {
    if (['failed','closed'].includes(pc.connectionState) || !/^a=candidate:/m.test(pc.localDescription?.sdp || '')) throw error;
  }
  return {type:pc.localDescription.type, sdp:pc.localDescription.sdp};
}
export function captureOptions(mode, quality) {
  const [height,fps] = quality.split('/').map(Number);
  return {
    video:{displaySurface:mode, height:{ideal:height,max:height}, frameRate:{ideal:fps,max:fps}},
    audio:{suppressLocalAudioPlayback:false}, selfBrowserSurface:'exclude', surfaceSwitching:'exclude',
    monitorTypeSurfaces:mode === 'monitor' ? 'include' : 'exclude',
    systemAudio:mode === 'browser' ? 'exclude' : 'include',
    windowAudio:mode === 'window' ? 'window' : 'exclude'
  };
}
export function checkCapture(stream,mode) {
  const video = stream.getVideoTracks()[0];
  if (!video || video.getSettings().displaySurface !== mode) throw new Error('선택한 공유 대상과 일치하는 탭·창·화면을 다시 선택해 주세요.');
  if (!stream.getAudioTracks().some(t=>t.readyState === 'live')) throw new Error('경기 소리가 선택되지 않았습니다. 경기 탭을 선택하고 탭 오디오 공유를 켜 주세요.');
  video.contentHint = 'motion';
  return stream;
}
