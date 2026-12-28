/*
  storage.js — 게임패드 버튼 매핑 값과 조작 설정을 localStorage에 저장/복원
  새로고침하거나 나중에 다시 접속해도 학생이 설정한 값이 유지됩니다.
*/

const MAPPING_STORAGE_KEY = 'rccar-gamepad-mapping-v1';
const SETTINGS_STORAGE_KEY = 'rccar-gamepad-settings-v1';

// 아두이노 펌웨어(rc_car_firmware.ino)의 기본 명령 체계와 맞춘 기본값
// F/B/L/R/S: 이동, U: 속도 단계 증가(+25), D: 속도 단계 감소(-25)
const DEFAULT_MAPPING = {
  up: 'F',
  down: 'B',
  left: 'L',
  right: 'R',
  stop: 'S',
  action1: 'U', // 속도 올리기
  action2: 'D', // 속도 내리기
};

// driveMode
//   'toggle' — 한 번 탭하면 다른 방향/정지를 누를 때까지 계속 주행 (기본)
//   'hold'   — 누르고 있는 동안만 주행하고 손을 떼면 바로 정지
const DEFAULT_SETTINGS = {
  driveMode: 'toggle',
};

function loadMapping() {
  try {
    const raw = localStorage.getItem(MAPPING_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MAPPING };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_MAPPING, ...parsed };
  } catch (err) {
    console.warn('버튼 매핑 값을 불러오지 못해 기본값을 사용합니다.', err);
    return { ...DEFAULT_MAPPING };
  }
}

function saveMapping(mapping) {
  try {
    localStorage.setItem(MAPPING_STORAGE_KEY, JSON.stringify(mapping));
  } catch (err) {
    console.warn('버튼 매핑 값을 저장하지 못했습니다.', err);
  }
}

function resetMapping() {
  try {
    localStorage.removeItem(MAPPING_STORAGE_KEY);
  } catch (err) {
    console.warn('버튼 매핑 값을 초기화하지 못했습니다.', err);
  }
  return { ...DEFAULT_MAPPING };
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch (err) {
    console.warn('게임패드 설정을 불러오지 못해 기본값을 사용합니다.', err);
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch (err) {
    console.warn('게임패드 설정을 저장하지 못했습니다.', err);
  }
}

function resetSettings() {
  try {
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
  } catch (err) {
    console.warn('게임패드 설정을 초기화하지 못했습니다.', err);
  }
  return { ...DEFAULT_SETTINGS };
}
