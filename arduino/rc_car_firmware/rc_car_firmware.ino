/*
  rc_car_firmware.ino
  4륜구동 RC카 — HM-10(BLE) 시리얼 명령 수신 → L298N으로 좌/우 모터 쌍 제어

  프로토콜 (터미널 탭 / 게임패드 탭 공통, 한 글자씩 즉시 처리):
    F   전진
    B   후진
    L   좌회전 (제자리 피벗)
    R   우회전 (제자리 피벗)
    S   정지
    U   속도 단계 증가 (+25, 최대 255)
    D   속도 단계 감소 (-25, 최소 100 — 모터가 멈추지 않는 선)
    V<숫자>  속도를 그 값으로 바로 설정 (예: V180). 숫자가 아닌 문자(개행 등)가
             오면 입력이 끝난 것으로 보고 적용합니다. 100~255 범위로 잘립니다.
    ?   현재 상태를 즉시 한 번 회신 (웹앱이 연결 직후 현재 속도를 받아올 때 사용)
  ※ 다른 문자(예: 웹앱이 붙이는 개행 '\n')는 무시되므로 별도 종료 문자 없이도 안전합니다.

  회신(웹앱 → 속도 표시용):
    상태가 바뀔 때마다 아래 한 줄을 HM-10으로 내보냅니다.
      STATE:<동작문자>,<속도>      예) STATE:F,200
    웹앱은 이 값을 받아 현재 속도/방향을 화면에 표시합니다. 이 회신을 무시하는
    옛 버전 웹앱이나 일반 블루투스 터미널 앱과도 문제없이 함께 쓸 수 있습니다.

  배선:
    HM-10 TX  → Arduino 10번 (SoftwareSerial RX)
    HM-10 RX  ← Arduino 11번 (SoftwareSerial TX)
      ⚠️ HM-10 RX는 3.3V 로직입니다. Arduino TX(5V)를 직결하면 모듈이 손상되거나
         통신이 불안정할 수 있으므로 저항 분배(예: 1kΩ+2kΩ) 또는 레벨시프터를 꼭 사용하세요.

    L298N (좌측 모터 2개 병렬 = OUT1/OUT2, 우측 모터 2개 병렬 = OUT3/OUT4)
      in1 → 2   in2 → 3   (좌측 방향)
      in3 → 4   in4 → 5   (우측 방향)
      ena → 9   (좌측 PWM 속도)
      enb → 6   (우측 PWM 속도)
*/

#include <SoftwareSerial.h>

// 블루투스 핀
SoftwareSerial BTSerial(10, 11);

// L298N 핀 정의
const int in1 = 2;
const int in2 = 3;
const int in3 = 4;
const int in4 = 5;
const int ena = 9; // 속도 제어 핀 (PWM)
const int enb = 6; // 속도 제어 핀 (PWM)

// 속도 범위 (웹앱 슬라이더의 최소/최대와 같은 값을 사용)
const int minSpeed = 100; // 최소 속도 (모터가 멈추지 않을 정도)
const int maxSpeed = 255; // 최대 속도

// 초기 속도 설정 (0 ~ 255)
int motorSpeed = 200;
const int speedStep = 25; // U/D 입력 시 변경될 속도 크기

// 현재 수행 중인 동작 기억 변수 (속도 변경 시 현재 동작 유지용)
char currentCommand = 'S';

// V<숫자> 명령으로 속도를 직접 입력받는 중인지 여부
bool readingSpeed = false;
int speedInput = 0;

void setup() {
  pinMode(in1, OUTPUT);
  pinMode(in2, OUTPUT);
  pinMode(in3, OUTPUT);
  pinMode(in4, OUTPUT);
  pinMode(ena, OUTPUT);
  pinMode(enb, OUTPUT);

  BTSerial.begin(9600);
  stopCar();
  reportState(); // 전원이 켜진 직후 상태를 한 번 알림
}

void loop() {
  if (BTSerial.available()) {
    char command = BTSerial.read();

    // V<숫자> 입력을 받는 중이면 숫자를 모으고, 숫자가 아닌 문자가 오면 적용
    if (readingSpeed) {
      if (command >= '0' && command <= '9') {
        speedInput = speedInput * 10 + (command - '0');
        if (speedInput > 999) speedInput = 999; // 자릿수 폭주 방지
        return;
      }
      applySpeedInput();
      // 여기서 멈추지 않고, 입력을 끝낸 이 문자도 아래에서 명령으로 해석합니다
      // (예: "V180F" → 속도 180 적용 후 바로 전진)
    }

    switch (command) {
      case 'F':
      case 'B':
      case 'L':
      case 'R':
      case 'S':
        currentCommand = command; // 동작 명령 기억
        executeCommand(currentCommand);
        reportState();
        break;

      case 'U': // 속도 증가
        motorSpeed += speedStep;
        if (motorSpeed > maxSpeed) {
          motorSpeed = maxSpeed; // 최대 속도 제한
        }
        // 현재 움직이는 중이었다면 바뀐 속도 즉시 적용
        if (currentCommand != 'S') {
          setSpeed(motorSpeed);
        }
        reportState();
        break;

      case 'D': // 속도 감소
        motorSpeed -= speedStep;
        if (motorSpeed < minSpeed) {
          motorSpeed = minSpeed; // 최소 속도 제한 (모터가 멈추지 않을 정도)
        }
        // 현재 움직이는 중이었다면 바뀐 속도 즉시 적용
        if (currentCommand != 'S') {
          setSpeed(motorSpeed);
        }
        reportState();
        break;

      case 'V': // 속도 직접 설정 시작 (뒤따라오는 숫자를 모음)
        readingSpeed = true;
        speedInput = 0;
        break;

      case '?': // 현재 상태 조회
        reportState();
        break;
    }
  }
}

// V<숫자>로 모은 값을 실제 속도로 반영
void applySpeedInput() {
  readingSpeed = false;

  if (speedInput > 0) {
    motorSpeed = constrain(speedInput, minSpeed, maxSpeed);
    // 현재 움직이는 중이었다면 바뀐 속도 즉시 적용
    if (currentCommand != 'S') {
      setSpeed(motorSpeed);
    }
    reportState();
  }
  speedInput = 0;
}

// 현재 동작/속도를 웹앱으로 회신 (예: "STATE:F,200")
void reportState() {
  BTSerial.print(F("STATE:"));
  BTSerial.print(currentCommand);
  BTSerial.print(',');
  BTSerial.println(motorSpeed);
}

// 명령어 실행 함수
void executeCommand(char cmd) {
  switch (cmd) {
    case 'F': moveForward(); break;
    case 'B': moveBackward(); break;
    case 'L': turnLeft(); break;
    case 'R': turnRight(); break;
    case 'S': stopCar(); break;
  }
}

// 모터 속도 적용 함수
void setSpeed(int speed) {
  analogWrite(ena, speed);
  analogWrite(enb, speed);
}

void moveForward() {
  setSpeed(motorSpeed);
  digitalWrite(in1, HIGH); digitalWrite(in2, LOW);
  digitalWrite(in3, HIGH); digitalWrite(in4, LOW);
}

void moveBackward() {
  setSpeed(motorSpeed);
  digitalWrite(in1, LOW); digitalWrite(in2, HIGH);
  digitalWrite(in3, LOW); digitalWrite(in4, HIGH);
}

// 좌회전 (제자리 피벗: 왼쪽 바퀴 전진, 오른쪽 바퀴 후진)
void turnLeft() {
  setSpeed(motorSpeed);
  digitalWrite(in1, HIGH); digitalWrite(in2, LOW);
  digitalWrite(in3, LOW);  digitalWrite(in4, HIGH);
}

// 우회전 (제자리 피벗: 왼쪽 바퀴 후진, 오른쪽 바퀴 전진)
void turnRight() {
  setSpeed(motorSpeed);
  digitalWrite(in1, LOW);  digitalWrite(in2, HIGH);
  digitalWrite(in3, HIGH); digitalWrite(in4, LOW);
}

void stopCar() {
  setSpeed(0);
  digitalWrite(in1, LOW); digitalWrite(in2, LOW);
  digitalWrite(in3, LOW); digitalWrite(in4, LOW);
}
