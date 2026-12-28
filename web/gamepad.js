/*
  gamepad.js — 게임패드(버튼) 탭
    · 방향/액션 버튼 조작 — 탭 토글 한 가지 방식
      (한 번 누르면 계속 가고, 같은 방향을 다시 누르거나 ■를 누르면 정지)
    · 외장 키보드 조작 (W·A·S·D / 스페이스 정지 / 화살표 ↑↓ 속도)
    · 현재 속도 표시
  버튼 값은 ⚙️(환경설정) 패널에서 수정합니다.
*/

const KEY_LABELS = {
  up: '▲ 위',
  down: '▼ 아래',
  left: '◀ 왼쪽',
  right: '▶ 오른쪽',
  stop: '■ 정지',
  action1: 'A 액션',
  action2: 'B 액션',
};

// 외장 키보드 → 패드 키 매핑 (갤럭시 탭 키보드 커버/블루투스 키보드용)
//   주행은 W / A / S / D, 속도는 화살표 위·아래로 역할을 나눴습니다.
//   (화살표 좌우는 쓰지 않습니다 — 주행은 WASD 한 곳으로 모음)
const KEYBOARD_MAP = {
  // 주행 — WASD
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  // 정지
  Space: 'stop',
  Enter: 'stop',
  // 속도 올리기 / 내리기 — 화살표 위·아래
  ArrowUp: 'action1',
  ArrowDown: 'action2',
  // 보조: PgUp/PgDn 과 +, - 키도 속도 조절로 같이 받아둠
  PageUp: 'action1',
  PageDown: 'action2',
  NumpadAdd: 'action1',
  Equal: 'action1',
  NumpadSubtract: 'action2',
  Minus: 'action2',
};

function initGamepad() {
  let mapping = loadMapping();

  const tabEl = document.getElementById('gamepad-tab');
  const buttons = tabEl.querySelectorAll('.pad-btn');

  const settingsBtn = document.getElementById('gamepad-settings-btn');
  const settingsModal = document.getElementById('gamepad-settings-modal');
  const settingsList = document.getElementById('gamepad-settings-list');
  const settingsResetBtn = document.getElementById('gamepad-settings-reset');
  const settingsCloseBtn = document.getElementById('gamepad-settings-close');

  const speedValueEl = document.getElementById('speed-value');
  const speedBarFill = document.getElementById('speed-bar-fill');
  const speedSourceEl = document.getElementById('speed-source');

  const DIRECTION_KEYS = ['up', 'down', 'left', 'right'];

  // 지금 켜져 있는(계속 주행 중인) 방향 키
  let activeDirection = null;
  // 키보드로 누르고 있는 키들 — 여러 키를 동시에 눌렀다 뗄 때 꼬이지 않도록 추적
  const heldKeyboardKeys = new Set();

  /* ---------- 공통: 명령 전송 ---------- */

  // 전송한 명령은 Car에도 알려서(회신 없는 옛 펌웨어용 예상값 계산) 화면을 갱신
  function sendCommand(value) {
    if (!value) return;
    Car.noteSentCommand(value);
    BLE.send(value + '\n').catch(() => {});
  }

  function isConnected() {
    return BLE.getState() === 'connected';
  }

  /* ---------- 버튼 라벨 ---------- */

  function renderLabels() {
    buttons.forEach((btn) => {
      const key = btn.dataset.key;
      const valueEl = btn.querySelector('.pad-btn-value');
      if (valueEl) valueEl.textContent = mapping[key];
    });
  }

  function renderSettingsList() {
    settingsList.querySelectorAll('input[data-key]').forEach((input) => {
      input.value = mapping[input.dataset.key];
    });
  }

  function buildSettingsList() {
    settingsList.innerHTML = '';
    Object.keys(KEY_LABELS).forEach((key) => {
      const row = document.createElement('div');
      row.className = 'settings-row';

      const label = document.createElement('label');
      label.textContent = KEY_LABELS[key];
      label.setAttribute('for', `settings-input-${key}`);

      const input = document.createElement('input');
      input.type = 'text';
      input.id = `settings-input-${key}`;
      input.dataset.key = key;
      input.value = mapping[key];

      input.addEventListener('change', () => {
        const value = input.value.trim();
        mapping[key] = value || mapping[key];
        input.value = mapping[key];
        saveMapping(mapping);
        renderLabels();
      });

      row.appendChild(label);
      row.appendChild(input);
      settingsList.appendChild(row);
    });
  }

  /* ---------- 주행 상태 표시 ---------- */

  // 지금 어느 방향으로 가고 있는지를 해당 버튼의 'engaged' 클래스로 표시
  function setEngaged(key) {
    activeDirection = key;
    buttons.forEach((btn) => {
      const isDirection = DIRECTION_KEYS.includes(btn.dataset.key);
      btn.classList.toggle('engaged', isDirection && btn.dataset.key === key);
    });
  }

  /* ---------- 조작 ---------- */

  // 방향 버튼을 눌렀을 때 — 탭 토글 방식.
  // 한 번 누르면 계속 그 방향으로 가고, 같은 방향을 다시 누르면 정지,
  // 다른 방향을 누르면 그 방향으로 바뀝니다. 손을 떼는 것과는 무관합니다.
  function pressDirection(key) {
    if (activeDirection === key) {
      stopDriving();
      return;
    }
    setEngaged(key);
    sendCommand(mapping[key]);
  }

  function stopDriving() {
    setEngaged(null);
    sendCommand(mapping.stop);
  }

  // 액션 버튼(기본 U/D 속도 조절)은 모드와 상관없이 누를 때 한 번만 전송
  function pressAction(key) {
    sendCommand(mapping[key]);
  }

  function handlePressStart(key) {
    if (!isConnected()) return;

    if (key === 'stop') {
      stopDriving();
    } else if (DIRECTION_KEYS.includes(key)) {
      pressDirection(key);
    } else {
      pressAction(key);
    }
  }

  /* ---------- 속도 표시 (조절은 A/B 버튼과 PgUp/PgDn 키로) ---------- */

  function renderSpeed(state) {
    speedValueEl.textContent = state.speed;
    speedBarFill.style.width = `${((state.speed - Car.SPEED_MIN) / (Car.SPEED_MAX - Car.SPEED_MIN)) * 100}%`;

    speedSourceEl.textContent = state.reported ? '차에서 받은 값' : '예상값';
    speedSourceEl.classList.toggle('reported', state.reported);
    speedSourceEl.classList.toggle('estimated', !state.reported);
  }

  function initSpeedPanel() {
    Car.onChange(renderSpeed);
  }

  /* ---------- 설정 패널 ---------- */

  settingsBtn.addEventListener('click', () => {
    renderSettingsList();
    settingsModal.classList.add('open');
  });
  settingsCloseBtn.addEventListener('click', () => {
    settingsModal.classList.remove('open');
  });
  settingsResetBtn.addEventListener('click', () => {
    // 브라우저 기본 confirm()은 앱(특히 Bluefy 등)마다 버튼 라벨이 이상하게
    // 나오는 경우가 있어, 직접 만든 확인 모달을 사용
    showConfirm('버튼 값을 기본값으로 되돌릴까요?', () => {
      mapping = resetMapping();
      renderLabels();
      renderSettingsList();
    });
  });


  /* ---------- 버튼 입력 (포인터 이벤트로 터치/마우스/펜 통합 처리) ---------- */

  buttons.forEach((btn) => {
    const key = btn.dataset.key;

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.classList.add('pressed');
      // 버튼 밖으로 손가락이 나가도 pointerup을 이 버튼에서 받도록 고정
      if (btn.setPointerCapture) {
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
      }
      handlePressStart(key);
    });

    // 탭 토글 방식이라 손을 떼는 것 자체는 아무 명령도 보내지 않습니다.
    // 눌린 모양(.pressed)만 풀어 줍니다.
    const onPointerEnd = (e) => {
      if (!btn.classList.contains('pressed')) return;
      e.preventDefault();
      btn.classList.remove('pressed');
    };

    btn.addEventListener('pointerup', onPointerEnd);
    btn.addEventListener('pointercancel', onPointerEnd);
    // 포인터 캡처가 안 되는 환경(구형 브라우저)에서의 보조 처리
    btn.addEventListener('pointerleave', onPointerEnd);
  });

  /* ---------- 외장 키보드 입력 ---------- */

  function isTypingTarget(target) {
    return target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
  }

  function keyboardEnabled(e) {
    if (isTypingTarget(e.target)) return false;                      // 터미널 입력 중
    if (!tabEl.classList.contains('active')) return false;           // 게임패드 탭이 아닐 때
    if (settingsModal.classList.contains('open')) return false;      // 설정 패널 열려 있을 때
    if (document.getElementById('confirm-modal').classList.contains('open')) return false;
    return true;
  }

  document.addEventListener('keydown', (e) => {
    const key = KEYBOARD_MAP[e.code];
    if (!key || !keyboardEnabled(e)) return;

    e.preventDefault();

    // 속도 키(PgUp/PgDn)는 길게 누르면 단계적으로 계속 오르내리는 편이 편하므로
    // 자동 반복을 그대로 살리고, 방향 키는 반복 전송이 의미 없으므로 무시
    const isSpeedKey = key === 'action1' || key === 'action2';
    if (e.repeat) {
      if (isSpeedKey) handlePressStart(key);
      return;
    }
    if (heldKeyboardKeys.has(e.code)) return;
    heldKeyboardKeys.add(e.code);

    const btn = tabEl.querySelector(`.pad-btn[data-key="${key}"]`);
    if (btn) btn.classList.add('pressed');
    handlePressStart(key);
  });

  document.addEventListener('keyup', (e) => {
    const key = KEYBOARD_MAP[e.code];
    if (!key) return;
    if (!heldKeyboardKeys.delete(e.code)) return;

    const btn = tabEl.querySelector(`.pad-btn[data-key="${key}"]`);
    if (btn) btn.classList.remove('pressed');
  });

  // 탭 전환이나 화면 전환으로 keyup을 놓치는 경우 대비 — 눌린 상태를 정리
  window.addEventListener('blur', () => {
    heldKeyboardKeys.clear();
    buttons.forEach((btn) => btn.classList.remove('pressed'));
  });

  /* ---------- 연결 상태 반영 ---------- */

  BLE.onStateChange((state) => {
    tabEl.classList.toggle('disabled', state !== 'connected');
    if (state !== 'connected') {
      heldKeyboardKeys.clear();
      buttons.forEach((btn) => btn.classList.remove('pressed'));
      setEngaged(null); // 연결이 끊기면 방향 유지 표시도 초기화
    }
  });

  buildSettingsList();
  renderLabels();
  renderSettingsList();
  initSpeedPanel();
}
