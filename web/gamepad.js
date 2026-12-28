/*
  gamepad.js — 게임패드(버튼) 탭
    · 방향/액션 버튼 조작 (탭 토글 / 누르는 동안만 두 가지 방식 지원)
    · 외장 키보드 조작 (방향키·WASD / 스페이스 정지 / +,- 속도)
    · 현재 속도 표시 + 슬라이더로 속도 직접 설정
  버튼 값과 조작 방식은 ⚙️(환경설정) 패널에서 한 화면에서 수정합니다.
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

const DRIVE_MODE_LABELS = {
  toggle: '탭 토글',
  hold: '누르는 동안만',
};

// 외장 키보드 → 패드 키 매핑 (갤럭시 탭 키보드 커버/블루투스 키보드용)
const KEYBOARD_MAP = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  Space: 'stop',
  Enter: 'stop',
  NumpadAdd: 'action1',
  Equal: 'action1',
  NumpadSubtract: 'action2',
  Minus: 'action2',
};

// 슬라이더를 끌 때 BLE로 너무 자주 쓰지 않도록 하는 최소 간격(ms)
const SPEED_SEND_INTERVAL = 150;

function initGamepad() {
  let mapping = loadMapping();
  let settings = loadSettings();

  const tabEl = document.getElementById('gamepad-tab');
  const buttons = tabEl.querySelectorAll('.pad-btn');

  const modeBadge = document.getElementById('drive-mode-badge');
  const settingsBtn = document.getElementById('gamepad-settings-btn');
  const settingsModal = document.getElementById('gamepad-settings-modal');
  const settingsList = document.getElementById('gamepad-settings-list');
  const settingsResetBtn = document.getElementById('gamepad-settings-reset');
  const settingsCloseBtn = document.getElementById('gamepad-settings-close');
  const modeRadios = document.querySelectorAll('input[name="drive-mode"]');

  const speedValueEl = document.getElementById('speed-value');
  const speedBarFill = document.getElementById('speed-bar-fill');
  const speedSlider = document.getElementById('speed-slider');
  const speedSourceEl = document.getElementById('speed-source');
  const directionValueEl = document.getElementById('direction-value');

  const DIRECTION_KEYS = ['up', 'down', 'left', 'right'];

  // 지금 눌려 있는(또는 켜져 있는) 방향 키. '누르는 동안만' 모드에서 손을 뗐을 때
  // 정지 명령을 한 번만 보내기 위해서도 사용합니다.
  let activeDirection = null;
  // 키보드로 누르고 있는 키들 — 여러 키를 동시에 눌렀다 뗄 때 꼬이지 않도록 추적
  const heldKeyboardKeys = new Set();

  /* ---------- 공통: 명령 전송 ---------- */

  // 전송한 명령은 Car에도 알려서(회신 없는 옛 펌웨어용 예상값 계산) 화면을 갱신
  function sendCommand(value) {
    if (!value) return;
    // U/D 등 다른 명령으로 속도가 바뀌면, 슬라이더의 '같은 값 중복 전송 방지'를
    // 풀어줘야 같은 숫자로 되돌릴 때도 명령이 제대로 나갑니다
    if (!/^V\d+$/i.test(String(value).trim())) lastSpeedSent = null;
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

  function renderModeBadge() {
    modeBadge.textContent = DRIVE_MODE_LABELS[settings.driveMode] || settings.driveMode;
  }

  function renderSettingsList() {
    settingsList.querySelectorAll('input[data-key]').forEach((input) => {
      input.value = mapping[input.dataset.key];
    });
    modeRadios.forEach((radio) => {
      radio.checked = radio.value === settings.driveMode;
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

  // 방향 버튼을 누르기 시작했을 때
  function pressDirection(key) {
    if (settings.driveMode === 'hold') {
      // 누르는 동안만: 이미 같은 방향을 누르고 있으면 중복 전송하지 않음
      if (activeDirection === key) return;
      setEngaged(key);
      sendCommand(mapping[key]);
      return;
    }

    // 탭 토글: 켜져 있던 방향을 다시 누르면 정지, 다른 방향이면 그 방향으로 전환
    if (activeDirection === key) {
      stopDriving();
      return;
    }
    setEngaged(key);
    sendCommand(mapping[key]);
  }

  // 방향 버튼에서 손을 뗐을 때 ('누르는 동안만' 모드에서만 정지)
  function releaseDirection(key) {
    if (settings.driveMode !== 'hold') return;
    if (activeDirection !== key) return;
    stopDriving();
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

  function handlePressEnd(key) {
    if (!isConnected()) return;
    if (DIRECTION_KEYS.includes(key)) releaseDirection(key);
  }

  /* ---------- 속도 패널 ---------- */

  let sliderDragging = false;
  let lastSpeedSentAt = 0;
  let lastSpeedSent = null;
  let pendingSpeedTimer = null;

  function renderSpeed(state) {
    speedValueEl.textContent = state.speed;
    speedBarFill.style.width = `${((state.speed - Car.SPEED_MIN) / (Car.SPEED_MAX - Car.SPEED_MIN)) * 100}%`;
    directionValueEl.textContent = state.directionLabel;

    speedSourceEl.textContent = state.reported ? '차에서 받은 값' : '예상값';
    speedSourceEl.classList.toggle('reported', state.reported);
    speedSourceEl.classList.toggle('estimated', !state.reported);

    // 슬라이더를 끌고 있는 동안에는 손가락 위치를 빼앗지 않도록 건드리지 않음
    if (!sliderDragging) speedSlider.value = String(state.speed);
  }

  // V<속도> 명령으로 아두이노 속도를 직접 지정. 슬라이더를 끄는 동안 BLE가
  // 밀리지 않도록 최소 간격을 두고 보내되, 마지막 값은 반드시 한 번 보냅니다.
  function sendSpeed(value, immediate = false) {
    clearTimeout(pendingSpeedTimer);
    if (value === lastSpeedSent) return; // 같은 값을 연달아 보내지 않음

    const run = () => {
      lastSpeedSentAt = Date.now();
      lastSpeedSent = value;
      sendCommand(`V${value}`);
    };

    const elapsed = Date.now() - lastSpeedSentAt;
    if (immediate || elapsed >= SPEED_SEND_INTERVAL) {
      run();
    } else {
      pendingSpeedTimer = setTimeout(run, SPEED_SEND_INTERVAL - elapsed);
    }
  }

  function initSpeedPanel() {
    speedSlider.addEventListener('pointerdown', () => { sliderDragging = true; });
    speedSlider.addEventListener('pointerup', () => { sliderDragging = false; });
    speedSlider.addEventListener('pointercancel', () => { sliderDragging = false; });

    speedSlider.addEventListener('input', () => {
      const value = Car.clampSpeed(Number(speedSlider.value));
      speedValueEl.textContent = value;
      speedBarFill.style.width = `${((value - Car.SPEED_MIN) / (Car.SPEED_MAX - Car.SPEED_MIN)) * 100}%`;
      if (isConnected()) sendSpeed(value);
    });

    speedSlider.addEventListener('change', () => {
      sliderDragging = false;
      const value = Car.clampSpeed(Number(speedSlider.value));
      if (isConnected()) sendSpeed(value, true);
    });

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
    showConfirm('버튼 값과 조작 방식을 기본값으로 되돌릴까요?', () => {
      mapping = resetMapping();
      settings = resetSettings();
      renderLabels();
      renderModeBadge();
      renderSettingsList();
    });
  });

  modeRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      settings.driveMode = radio.value;
      saveSettings(settings);
      renderModeBadge();

      // 모드를 바꾸는 순간 달리고 있었다면 안전하게 멈추고 시작
      if (activeDirection && isConnected()) stopDriving();
      else setEngaged(null);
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

    const onPointerEnd = (e) => {
      if (!btn.classList.contains('pressed')) return;
      e.preventDefault();
      btn.classList.remove('pressed');
      handlePressEnd(key);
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
    if (e.repeat) return;              // 길게 눌렀을 때의 자동 반복은 무시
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
    handlePressEnd(key);
  });

  // 탭 전환이나 화면 전환으로 keyup을 놓치는 경우 대비 — 눌린 상태를 정리
  window.addEventListener('blur', () => {
    heldKeyboardKeys.clear();
    buttons.forEach((btn) => btn.classList.remove('pressed'));
    if (settings.driveMode === 'hold' && activeDirection && isConnected()) stopDriving();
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
  renderModeBadge();
  renderSettingsList();
  initSpeedPanel();
}
