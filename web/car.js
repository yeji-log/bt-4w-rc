/*
  car.js — RC카의 "지금 상태"(동작 방향 / 속도)를 한곳에서 관리

  속도는 두 가지 경로로 알 수 있습니다.
   1) 회신값(reported) — 새 펌웨어가 상태가 바뀔 때마다 "STATE:F,200" 한 줄을
      보내줍니다. 이 값이 실제 아두이노의 속도이므로 가장 정확합니다.
   2) 예상값(estimated) — 옛 펌웨어는 회신을 보내지 않으므로, 웹앱이 보낸
      U(+25)/D(-25)/V(직접설정) 명령을 펌웨어와 똑같은 규칙으로 따라 계산합니다.
      실제 값과 다를 수 있어 화면에 '예상값'이라고 표시합니다.
  두 경로 모두 지원하므로 펌웨어를 아직 새로 올리지 않은 차도 그대로 조종됩니다.
*/

// 아두이노 펌웨어(rc_car_firmware.ino)와 반드시 같은 값을 사용해야 함
const SPEED_MIN = 100;
const SPEED_MAX = 255;
const SPEED_STEP = 25;
const SPEED_DEFAULT = 200;

const DIRECTION_LABELS = {
  F: '전진',
  B: '후진',
  L: '좌회전',
  R: '우회전',
  S: '정지',
};

const Car = (() => {
  let speed = SPEED_DEFAULT;
  let direction = 'S';
  let speedReported = false; // 펌웨어 회신으로 받은 값인지(true) 예상값인지(false)

  const listeners = new Set();

  function clampSpeed(value) {
    return Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(value)));
  }

  function notify() {
    const snapshot = getState();
    listeners.forEach((fn) => fn(snapshot));
  }

  function onChange(fn) {
    listeners.add(fn);
    fn(getState()); // 등록 즉시 현재 상태 한 번 전달 (UI 초기화용)
    return () => listeners.delete(fn);
  }

  function getState() {
    return {
      speed,
      direction,
      directionLabel: DIRECTION_LABELS[direction] || direction,
      reported: speedReported,
    };
  }

  function getSpeed() {
    return speed;
  }

  // 펌웨어가 보낸 "STATE:F,200" 형태의 회신을 반영. 해당 형식이 아니면 false.
  function applyReport(line) {
    const match = /^STATE:([A-Z]),(\d{1,3})$/.exec(line.trim());
    if (!match) return false;

    direction = match[1];
    speed = clampSpeed(Number(match[2]));
    speedReported = true;
    notify();
    return true;
  }

  // 웹앱이 어떤 명령을 보냈는지 알려주면, 회신이 없는 옛 펌웨어를 위해
  // 같은 규칙으로 상태를 따라 계산합니다. (회신이 오면 그 값으로 덮어써짐)
  function noteSentCommand(text) {
    const command = String(text).trim().toUpperCase();
    if (!command) return;

    const speedSet = /^V(\d{1,3})$/.exec(command);
    if (speedSet) {
      speed = clampSpeed(Number(speedSet[1]));
      notify();
      return;
    }

    switch (command) {
      case 'U':
        speed = clampSpeed(speed + SPEED_STEP);
        notify();
        break;
      case 'D':
        speed = clampSpeed(speed - SPEED_STEP);
        notify();
        break;
      case 'F':
      case 'B':
      case 'L':
      case 'R':
      case 'S':
        direction = command;
        notify();
        break;
      default:
        break; // 사용자가 터미널에서 보낸 그 밖의 문자열은 상태에 영향 없음
    }
  }

  // 연결이 끊기면 다음 연결 때 옛/새 펌웨어를 다시 판별해야 하므로 초기화
  function reset() {
    speed = SPEED_DEFAULT;
    direction = 'S';
    speedReported = false;
    notify();
  }

  return {
    onChange,
    getState,
    getSpeed,
    applyReport,
    noteSentCommand,
    reset,
    clampSpeed,
    SPEED_MIN,
    SPEED_MAX,
    SPEED_STEP,
  };
})();
