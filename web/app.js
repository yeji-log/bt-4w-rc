/*
  app.js — 상단 연결 바 + 탭 전환 + 앱 초기화
*/

let toastTimer = null;

// alert()처럼 화면을 가로막지 않는 알림. 기기 선택 화면을 취소/뒤로가기 하고
// 돌아왔을 때도 터미널/게임패드 탭이 바로 그대로 보이도록 하기 위해 사용.
function showToast(message, isError = false) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('show');

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 3000);
}

// 브라우저 기본 confirm()을 대체하는 자체 확인 모달.
// (일부 앱/브라우저에서 confirm()의 버튼 라벨이 엉뚱하게 표시되는 문제를 피하기 위함)
function showConfirm(message, onConfirm) {
  const modal = document.getElementById('confirm-modal');
  const messageEl = document.getElementById('confirm-modal-message');
  const okBtn = document.getElementById('confirm-modal-ok');
  const cancelBtn = document.getElementById('confirm-modal-cancel');

  messageEl.textContent = message;
  modal.classList.add('open');

  function cleanup() {
    modal.classList.remove('open');
    okBtn.removeEventListener('click', handleOk);
    cancelBtn.removeEventListener('click', handleCancel);
  }
  function handleOk() {
    cleanup();
    onConfirm();
  }
  function handleCancel() {
    cleanup();
  }

  okBtn.addEventListener('click', handleOk);
  cancelBtn.addEventListener('click', handleCancel);
}

/*
  사용 안내(필독) 모달 — 블루투스에 연결하기 전에 반드시 거쳐야 하는 관문.
  안내 내용을 끝까지 스크롤해야 '확인했습니다'가 켜지고, 그 전에는 연결/재검색
  버튼이 잠깁니다.

  확인 여부를 저장하지 않을 뿐 아니라, 연결이 끊길 때마다 다시 잠급니다.
  한 모둠이 끝내고 연결을 끊으면 안내 화면이 저절로 다시 떠서, 다음 모둠
  학생들도 '다 쓴 뒤 건전지 1개 분리' 같은 안내를 처음부터 보게 됩니다.
*/
let introAcknowledged = false;
const introListeners = new Set();

// 안내 확인 상태가 바뀔 때(확인했을 때 / 다시 잠겼을 때) 알림 받기
function onIntroAcknowledged(fn) {
  introListeners.add(fn);
}

function initIntro() {
  const modal = document.getElementById('intro-modal');
  const body = document.getElementById('intro-body');
  const confirmBtn = document.getElementById('intro-confirm');
  const hint = document.getElementById('intro-scroll-hint');
  const openBtn = document.getElementById('intro-open-btn');

  function unlockConfirm() {
    confirmBtn.disabled = false;
    hint.textContent = '다 읽었습니다 👍';
    hint.classList.add('done');
  }

  function lockConfirm() {
    confirmBtn.disabled = true;
    hint.textContent = '↓ 끝까지 읽어 주세요';
    hint.classList.remove('done');
  }

  // 스크롤이 바닥에 닿았는지 확인. 화면이 커서 스크롤이 아예 생기지 않는
  // 경우에도(= 이미 전부 보이는 경우) 통과시킵니다.
  function checkScrolledToEnd() {
    if (confirmBtn.disabled === false) return;
    const reachedEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 8;
    if (reachedEnd) unlockConfirm();
  }

  function openIntro() {
    modal.classList.add('open');
    if (introAcknowledged) {
      unlockConfirm(); // 이미 확인한 뒤 다시 열어본 경우엔 바로 닫을 수 있게
    } else {
      body.scrollTop = 0;
      checkScrolledToEnd();
    }
  }

  // 다음 모둠을 위해 처음 상태로 되돌리고 안내를 다시 띄움
  function rearmIntro() {
    introAcknowledged = false;
    // 창을 먼저 열어야 합니다. 닫혀 있는(화면에 없는) 요소는 scrollTop이
    // 먹지 않아서, 앞 모둠이 끝까지 내려둔 위치가 그대로 남고 확인 버튼이
    // 바로 풀려 버립니다.
    modal.classList.add('open');
    lockConfirm();
    body.scrollTop = 0;
    checkScrolledToEnd(); // 큰 화면이라 스크롤이 없으면 바로 통과
    introListeners.forEach((fn) => fn()); // 연결 버튼 다시 잠그기
  }

  body.addEventListener('scroll', checkScrolledToEnd);
  window.addEventListener('resize', checkScrolledToEnd);
  checkScrolledToEnd(); // 처음 열렸을 때 한 번 (스크롤이 없는 큰 화면 대비)

  confirmBtn.addEventListener('click', () => {
    introAcknowledged = true;
    modal.classList.remove('open');
    introListeners.forEach((fn) => fn());
  });

  openBtn.addEventListener('click', openIntro);

  // 연결됐다가 끊어지면(모둠 교대, 차 전원 꺼짐 등) 안내를 다시 읽게 함.
  // 앱을 막 열었을 때의 'disconnected'에는 반응하지 않도록 이전 상태를 기억합니다.
  let hadConnected = false;
  BLE.onStateChange((state) => {
    if (state === 'connected') {
      hadConnected = true;
    } else if (state === 'disconnected' && hadConnected) {
      hadConnected = false;
      rearmIntro();
    }
  });
}

function initConnectionBar() {
  const connectBtn = document.getElementById('connect-btn');
  const rescanBtn = document.getElementById('rescan-btn');
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');

  const STATE_LABEL = {
    disconnected: '연결 안 됨',
    connecting: '연결 중…',
    connected: '연결됨',
  };

  // Web Bluetooth는 백그라운드에서 기기 목록을 계속 스캔해 보여주는 커스텀 UI를
  // 만들 수 없고(브라우저 보안 정책), 매번 브라우저 자체의 기기 선택 팝업을 새로
  // 띄우는 것 자체가 "다시 검색"입니다. 그래서 새로고침 버튼도 결국 같은
  // requestDevice() 호출을 다시 트리거합니다.
  async function attemptConnect() {
    // 안내를 아직 확인하지 않았다면 연결 대신 안내 화면을 다시 띄움
    if (!introAcknowledged) {
      document.getElementById('intro-open-btn').click();
      return;
    }

    try {
      await BLE.connect();
    } catch (err) {
      // 사용자가 기기 선택 화면(iOS Bluefy / 안드로이드 Chrome이 직접 그리는
      // 시스템 레벨 팝업, 우리 코드가 손댈 수 없는 영역)에서 취소/뒤로가기 한
      // 경우도 NotFoundError로 여기 들어옴 — 정상 흐름.
      // alert() 대신 비차단 토스트로 "다시 찾는 법"만 살짝 알려주고,
      // 터미널/게임패드 탭은 막힘 없이 바로 그대로 보이게 함.
      if (err.name === 'NotFoundError') {
        showToast('기기를 못 찾았어요. HM-10 전원·거리 확인 후 🔄 새로고침으로 다시 찾아보세요.');
        return;
      }

      // 그 외 실제 오류(연결 실패, 미지원 브라우저 등)
      showToast(err.message || '연결에 실패했습니다. 새로고침 버튼으로 다시 검색해보세요.', true);
    }
  }

  let currentState = BLE.getState();

  function renderConnectionBar(state) {
    // 안내를 아직 확인하지 않았으면 연결 버튼을 잠그고 그 이유를 상태 줄에 표시
    const locked = !introAcknowledged && state === 'disconnected';

    statusText.textContent = locked ? '사용 안내를 읽어 주세요' : (STATE_LABEL[state] || state);
    statusDot.className = `status-dot status-${state}`;

    if (state === 'connecting') {
      connectBtn.disabled = true;
      connectBtn.textContent = '연결 중…';
    } else if (state === 'connected') {
      connectBtn.disabled = false;
      connectBtn.textContent = '연결 해제';
    } else {
      connectBtn.disabled = locked;
      connectBtn.textContent = '연결하기';
    }

    // 새로고침(다시 검색)은 아직 연결되지 않은 상태에서만 의미가 있음
    rescanBtn.disabled = state !== 'disconnected' || locked;
    rescanBtn.classList.toggle('spinning', state === 'connecting');

    connectBtn.classList.toggle('locked', locked);
    rescanBtn.classList.toggle('locked', locked);
  }

  BLE.onStateChange((state) => {
    currentState = state;
    renderConnectionBar(state);
  });

  // 안내를 확인하는 순간 잠금을 풀어줌
  onIntroAcknowledged(() => renderConnectionBar(currentState));

  connectBtn.addEventListener('click', () => {
    if (BLE.getState() === 'connected') {
      BLE.disconnect();
      return;
    }
    attemptConnect();
  });

  rescanBtn.addEventListener('click', attemptConnect);
}

/*
  펌웨어가 보내는 상태 회신("STATE:F,200")을 받아 현재 속도/방향에 반영.
  BLE 알림은 20바이트 단위로 쪼개져 올 수 있으므로 개행을 만날 때까지 모았다가
  한 줄씩 해석합니다. 회신을 보내지 않는 옛 펌웨어라면 아무 일도 일어나지 않고,
  웹앱이 보낸 명령으로 계산한 예상값이 그대로 표시됩니다.
*/
function initCarTelemetry() {
  let buffer = '';

  BLE.onData((chunk) => {
    buffer += chunk;

    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      Car.applyReport(line);
      newlineIndex = buffer.indexOf('\n');
    }

    // 개행 없이 긴 쓰레기 데이터가 계속 들어와 메모리가 늘어나지 않도록 제한
    if (buffer.length > 256) buffer = buffer.slice(-64);
  });

  BLE.onStateChange((state) => {
    if (state === 'connected') {
      buffer = '';
      // 연결 직후 현재 속도를 물어봄 — 새 펌웨어라면 STATE:... 로 답해줍니다
      BLE.send('?\n').catch(() => {});
    } else if (state === 'disconnected') {
      buffer = '';
      Car.reset();
    }
  });
}

/*
  화면 자동 꺼짐 방지 (Screen Wake Lock)
  블루투스가 연결되어 있는 동안에는 화면이 저절로 어두워지거나 꺼지지 않게 합니다.
  (전원 버튼으로 직접 끄는 것은 웹에서 막을 수 없습니다 — 그건 안드로이드 '앱 고정'
  기능을 쓰세요.) 지원하지 않는 브라우저나 절전 모드에서는 조용히 넘어갑니다.
*/
function initWakeLock() {
  if (!('wakeLock' in navigator)) return;

  let sentinel = null;

  async function acquire() {
    if (sentinel) return;
    try {
      sentinel = await navigator.wakeLock.request('screen');
      // 화면이 가려지면 브라우저가 자동으로 해제하므로 상태를 비워둠
      sentinel.addEventListener('release', () => {
        sentinel = null;
      });
    } catch (err) {
      // 절전 모드 등으로 거부될 수 있음 — 조종에는 지장이 없으므로 무시
      sentinel = null;
    }
  }

  function release() {
    if (!sentinel) return;
    const current = sentinel;
    sentinel = null;
    current.release().catch(() => {});
  }

  BLE.onStateChange((state) => {
    if (state === 'connected') acquire();
    else release();
  });

  // 다른 앱에 갔다가 돌아오면 자동 해제된 상태이므로 다시 요청
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && BLE.getState() === 'connected') acquire();
  });
}

/*
  홈 화면에 설치(PWA). 설치 가능한 상태일 때만 연결 바에 '앱 설치' 버튼이 나타납니다.
  Chrome 메뉴의 '앱 설치'와 같은 동작이며, 설치하면 주소창 없는 전체화면 + 가로 고정으로 열립니다.
*/
function initInstallPrompt() {
  const installBtn = document.getElementById('install-btn');
  let deferredPrompt = null;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // 브라우저 기본 배너 대신 우리 버튼으로 안내
    deferredPrompt = e;
    installBtn.hidden = false;
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    installBtn.hidden = true;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installBtn.hidden = true;
    showToast('홈 화면에 설치했습니다. 이제 아이콘으로 열면 돼요.');
  });
}

// 오프라인에서도 열리도록 서비스워커 등록 (실패해도 앱 동작에는 영향 없음)
function initServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('서비스워커 등록에 실패했습니다. 오프라인 기능만 빠집니다.', err);
    });
  });
}

function initTabs() {
  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;

      tabButtons.forEach((b) => b.classList.toggle('active', b === btn));
      tabPanels.forEach((panel) => panel.classList.toggle('active', panel.id === target));
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initIntro();
  initConnectionBar();
  initTabs();
  initCarTelemetry();
  initTerminal();
  initGamepad();
  initWakeLock();
  initInstallPrompt();
  initServiceWorker();
});
