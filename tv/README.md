# MMA Gallery TV

비정기 격투기 같이 보기를 위한 독립 Cloudflare Worker입니다. 시청 주소는 **https://tv.mma.gallery**, 송출실은 **https://onair.mma.gallery**입니다. 두 호스트가 하나의 공개방을 사용합니다.

## 방송하기

1. PC Chrome 또는 Edge에서 송출실에 접속해 관리자 키를 입력합니다.
2. 같은 브라우저의 다른 탭에서 경기를 열어 둡니다.
3. **공유 화면 선택**에서 경기 탭을 직접 지정하고 **탭 오디오 공유**를 켭니다. 브라우저의 주소창과 다른 탭은 캡처 영역 밖에 있습니다. 일반 앱 창이나 전체 디스플레이를 고르면 그 표면에 보이는 UI도 포함됩니다. 이 경우 경기 플레이어를 먼저 전체화면으로 열고 미리보기를 확인합니다.
4. 미리보기 영상과 소리 레벨을 확인하고 **방송 시작**을 누릅니다. 캡처된 오디오 트랙이 있어야 시작할 수 있습니다. OS나 브라우저에서 창 오디오를 지원하지 않을 때는 웹페이지 탭 공유를 사용합니다. 마이크·카메라 권한은 사용하지 않습니다.
5. 시청자는 TV 페이지를 열고 **소리 켜기**를 누릅니다. 하단의 **전체화면**은 시청자 기기에만 적용됩니다. **공유 종료** 또는 브라우저의 공유 중지로 방송을 끝냅니다. 방송 중에는 송출실 탭을 열어 둡니다.

## 데이터와 연결

- 시청 화면은 해당 접속의 IP와 시청자 코드를 경기 영상 상단·하단에 번갈아 표시합니다. 재생을 시작할 때 한 번, 이후 5초마다 약 2초간 나타납니다. 각 시청자의 정보는 해당 연결로만 보내며 앱은 워터마크용 IP 대장을 저장하지 않습니다. 이 표시는 화면 캡처에 식별 단서를 남기는 플레이어 오버레이입니다.
- 접속 주소는 IPv4를 우선합니다. 시청방에 IPv6로 접속한 경우, 시청자의 기존 WebRTC 연결에서 Cloudflare가 확인한 공인 IPv4 후보(srflx)가 있으면 이를 사용합니다. 확인되지 않으면 시청방의 실제 IPv6를 유지합니다. 브라우저 내부에서만 표시하며 별도의 주소 조회 요청은 발생하지 않습니다.

- GitHub의 이 폴더가 채팅과 송출 페이지의 소스입니다. Cloudflare Worker, SQLite 기반 Durable Object, WebSocket으로 익명 채팅을 제공합니다. 방문할 때 임시 닉네임을 부여합니다.
- 매일 **00:00 KST/JST (15:00 UTC)** 에 서버가 채팅 테이블을 비우고 접속자에게 초기화를 보냅니다. 비활성 상태에서 알람이 지연되더라도 다음 접속이나 메시지를 처리하기 전에 날짜를 검사합니다. 입장 시 당일 최근 100개를 불러옵니다. 일자 변경은 방송 세션에 영향을 주지 않습니다. 앱의 채팅 기록 삭제이며 Cloudflare의 플랫폼 복구 정책은 별도로 적용됩니다.
- 영상은 WebRTC로 Cloudflare Realtime SFU에 한 번 송출됩니다. 서버가 발행을 승인한 관리자 연결 하나만 허용하며 시청자는 현재 공개된 트랙만 구독할 수 있습니다. 키는 송출실의 암호 입력칸에서 WSS로 전달되며 브라우저 저장소에 기록하지 않습니다. 다시 연결할 때에는 재인증합니다.
- 송출자와 시청자의 브라우저는 직접 연결과 Cloudflare TURN 중계 중 사용 가능한 경로를 선택합니다. Worker는 인증된 관리자와 방송을 구독하는 시청자에게만 유효기간 12시간의 중계 접속 정보를 발급합니다. 발급에 실패하면 일반 접속은 직접 연결을 시도합니다.
- 방송 중 `https://tv.mma.gallery/?relay=tls`로 접속하면 TURN over TLS(443)만 사용해 해당 망에서 중계 재생을 확인할 수 있습니다.
- 소스 URL, 영상 파일, 오디오는 저장하지 않습니다.

## Cloudflare 배포

준비물은 Cloudflare의 활성 mma.gallery 영역, Workers/Durable Objects 권한, Realtime SFU 앱 한 개입니다. SFU 앱의 **App ID**와 **App Secret**을 준비합니다. 비밀 값은 GitHub에 커밋하지 않습니다.

Node.js 22.13 이상에서 저장소를 내려받고 아래 명령을 실행합니다. 두 도메인은 wrangler.jsonc의 Custom Domains에 지정돼 있습니다. 동일 이름의 기존 DNS 레코드나 다른 서비스가 있으면 대상을 확인한 뒤 연결합니다.

```sh
cd tv
npm test
npx wrangler@4 login
npx wrangler@4 deploy
npx wrangler@4 secret put ADMIN_KEY
npx wrangler@4 secret put SFU_APP_ID
npx wrangler@4 secret put SFU_APP_SECRET
npx wrangler@4 secret put TURN_KEY_ID
npx wrangler@4 secret put TURN_KEY_API_TOKEN
```

ADMIN_KEY에는 비밀번호 관리자로 생성한 충분히 긴 무작위 값을 사용합니다. 설정 전에는 관리자 인증과 송출이 닫혀 있습니다. Cloudflare 대시보드에서 GitHub 저장소를 연결해 배포할 때는 **루트 디렉터리 tv**, 배포 명령 **npx wrangler@4 deploy**를 사용합니다. 두 호스트는 같은 Worker를 가리켜야 합니다.

TURN_KEY_ID와 TURN_KEY_API_TOKEN은 Cloudflare Realtime의 TURN Server에서 만든 키의 ID와 API Token입니다. 로컬 개발에서는 tv/.dev.vars에 개발용 값을 지정한 뒤 `npm run dev`를 실행합니다. 시청 주소는 http://localhost:8787, 관리자 주소는 http://onair.localhost:8787 입니다. 실제 중계 검증에는 개발용 SFU와 TURN 자격 증명이 필요합니다.
