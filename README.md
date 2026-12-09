# HandTwin (핸드트윈)

**웹캠 핸드 트래킹 기반 가상 로봇 암 텔레오퍼레이션 시뮬레이터** — 별도 센서나 서버 없이, 노트북 웹캠과 브라우저만으로 손의 3D 관절 좌표를 실시간 추출해 3-DOF 로봇 암을 원격 조종합니다.

```
웹캠(640×480) → MediaPipe Hand Landmarker(21 랜드마크) → 스무딩(Lerp)·핀치 히스테리시스
   → 작업 공간 좌표 매핑·클램핑 → 해석적 IK(θ1, θ2, θ3) → cannon-es 물리 → Three.js 렌더
```

기획 문서는 [PRD.md](./PRD.md) 를 참고하세요.

## 실행

Node.js 20.19 이상(또는 22.12 이상)이 필요합니다.

```bash
npm install     # 의존성 설치 + MediaPipe WASM 복사 + 손 인식 모델(7.8MB) 다운로드
npm run dev     # http://localhost:5173
```

| 명령 | 설명 |
| :--- | :--- |
| `npm run dev` | 개발 서버 |
| `npm run build` | 타입 체크 후 `dist/` 로 프로덕션 빌드 |
| `npm run preview` | 빌드 결과 미리보기 |
| `npm test` | 단위·통합 테스트 (IK, 좌표 매핑, 핀치, 물리 위에서의 스테이지 클리어) |

> 웹캠은 **HTTPS 또는 localhost** 에서만 사용할 수 있습니다(`getUserMedia` 보안 요건).

## 조작법

| 웹캠 제스처 | 동작 |
| :--- | :--- |
| 손을 좌우 · 상하로 이동 | 그리퍼 X · Y 이동 |
| 손을 화면 쪽으로 밀기 / 몸 쪽으로 당기기 | 그리퍼가 안쪽(−Z) / 앞쪽(+Z)으로 이동 |
| 엄지–검지 맞대기(핀치) / 떼기 | 집기 / 놓기 |

| 키보드 (폴백) | 동작 |
| :--- | :--- |
| `W` `S` / `A` `D` / `Q` `E` | 전후(Z) / 좌우(X) / 상하(Y) 이동 |
| `Space` | 그리퍼 집기 · 놓기 토글 |
| `Shift` | 누르고 있는 동안 정밀(저속) 이동 |
| `R` / `V` / `Enter` | 스테이지 리셋 / 시점 초기화 / (클리어 후) 다음 스테이지 |
| 마우스 드래그 · 휠 | 시점 회전 · 줌 |

화면 요소: 블록이 **밝게 빛나면** 지금 그리퍼를 닫았을 때 잡히는 블록입니다. 바닥의 **링**은 그리퍼 바로 아래 지점(낙하 위치)을 나타내 깊이 가늠을 돕습니다. 텔레메트리의 `LIMIT` 은 작업 반경·바닥 한계에 걸려 목표가 보정되고 있다는 뜻입니다.

## 미션

| 모드 | 목표 | 클리어 조건 | 등급 (S / A) |
| :--- | :--- | :--- | :--- |
| Sandbox | 자유 연습 | — | — |
| Stage 1 | 파란 큐브를 초록 존으로 | 존 안에 정지 + 그리퍼 열림 1.0초 | 8초 / 15초 |
| Stage 2 | 큰 큐브 위에 작은 큐브 2단 적재 | 존 위에서 2.0초 균형 유지 | 20초 / 35초 |
| Stage 3 | 60초 안에 빨강 · 파랑 큐브 2개씩 분류 | 4개 모두 같은 색 트레이에 안착 | 30초 / 45초 |

타이머는 그리퍼를 처음 닫는 순간(또는 블록을 밀기 시작한 순간) 시작됩니다. 기록은 0.1초 단위로 `localStorage` 에 스테이지별 상위 5개가 저장됩니다.

## PRD 대응

| 요구사항 | 구현 위치 |
| :--- | :--- |
| FR-01 핸드 트래킹 · 매핑 · Lerp · 핀치 히스테리시스 · PiP | `src/input/handTracker.ts`, `handProcessing.ts`, `src/ui/WebcamPip.tsx` |
| FR-02 3-DOF 해석적 IK · 작업 반경 클램핑 | `src/sim/ik.ts` |
| FR-02 강체 물리 · `LockConstraint` 파지 | `src/sim/physics.ts` |
| FR-03 스테이지 · 클리어 판정 · 등급 · 리더보드 | `src/sim/stages.ts`, `src/sim/simulation.ts`, `src/lib/records.ts` |
| FR-04 키보드 폴백 | `src/input/useKeyboardControls.ts` |
| EC-01 웹캠 없음/권한 거부 → 토스트 + 키보드 자동 전환 | `src/store.ts` (`setControlMode`) |
| EC-02 손 이탈 → 좌표 · 그리퍼 상태 Hold | `src/sim/simulation.ts` (`update`) |
| EC-03 두 손 인식 → Primary Hand 고정 | `handProcessing.ts` (`selectPrimary`) |
| EC-04 블록 추락 → 리스폰 | `physics.ts` (`postStep`) |
| EC-05 감도 슬라이더 (0.05 ~ 0.50) | `src/ui/SettingsPanel.tsx` |

## 구조

```
src/
├─ config.ts              작업 공간 · 로봇 · 그리퍼 · 임계값 상수
├─ sim/                   UI 와 무관한 시뮬레이션 코어 (Node 에서 그대로 테스트 가능)
│  ├─ ik.ts               역기구학 · 클램핑 · 순기구학
│  ├─ physics.ts          cannon-es 월드, Kinematic 그리퍼, 파지 · 해제, 리스폰
│  ├─ stages.ts           스테이지 배치 데이터와 클리어 판정 (순수 함수)
│  └─ simulation.ts       입력 → 스무딩 → IK → 물리 → 미션 판정 오케스트레이션
├─ input/
│  ├─ handProcessing.ts   랜드마크 → 제어 신호 (순수 함수)
│  ├─ handTracker.ts      카메라 스트림 · 추론 루프
│  ├─ handWorker.ts       추론 전용 Web Worker
│  ├─ landmarkBackend.ts  Worker 백엔드 + 메인 스레드 폴백
│  └─ perfTuner.ts        추론 성능 적응기
├─ scene/                 react-three-fiber 3D 씬
├─ ui/                    HUD (헤더 · 미션 · 텔레메트리 · PiP · 모달)
└─ store.ts               zustand UI 상태
```

### 설계 메모

- **그리퍼는 Kinematic 바디**입니다. IK 결과 포즈를 매 서브스텝 속도로 추종시키기 때문에 `LockConstraint` 로 잡은 블록이 지연 없이 따라옵니다. 구속력은 유한(600N)하게 두어, 잡은 블록을 바닥에 눌러도 물리 해가 발산하지 않습니다.
- **블록을 짓누르지 않는 그리퍼.** 매 프레임 핑거 끝단 · 팜 하단에서 아래로 레이캐스트해, 그리퍼가 블록이나 트레이 벽 위에서 멈춥니다. Kinematic 바디가 블록을 바닥 속으로 밀어 넣어 튕겨 나가는 현상을 원천 차단합니다.
- **스무딩 α 는 60Hz 기준**이며 프레임 레이트가 달라도 같은 응답이 나오도록 `1 − (1 − α)^(dt·60)` 로 보정합니다.
- **핀치 거리 d** 는 손 크기로 정규화해 카메라와의 거리에 관계없이 같은 임계값(0.045 / 0.060)을 씁니다. 놓기는 2프레임 연속일 때만 확정해 한 프레임 노이즈로 블록을 떨어뜨리지 않습니다.
- **깊이(Z)** 는 같은 랜드마크 쌍의 화면상 거리와 실제 거리의 비율로 추정합니다. 카메라 화각마다 값이 달라지므로 설정 패널에 `깊이 영점 보정` 과 `깊이 반전` 을 두었습니다.

### 성능

손 추론은 Web Worker 에서 실행되어 3D 렌더링을 막지 않습니다. 내장 GPU 환경에서는 렌더링과 추론이 같은 GPU 를 나눠 쓰므로 두 가지 장치를 두었습니다.

- **렌더 프레임 제한** — 모니터 주사율을 측정해 50~90fps 범위로만 렌더링합니다(예: 165Hz → 55fps).
- **추론 적응(PerfTuner)** — 추론이 30ms 를 넘으면 `두 손 감지 → 한 손 추적 → GPU/CPU 중 빠른 쪽` 순으로 자동 조정합니다.

참고 측정값(Intel UHD 내장 그래픽, 165Hz, 프로덕션 빌드, 합성 카메라 입력): 렌더 약 50fps, 손 추적 약 28fps.

문제 해결용 URL 파라미터: `?delegate=cpu` 또는 `?delegate=gpu`, `?hands=1` 또는 `?hands=2` 로 추론 설정을 고정할 수 있습니다.

## 배포

`vite.config.ts` 의 `base` 가 상대 경로(`./`)라서 도메인 루트와 하위 경로 어디에 올려도 그대로 동작합니다.

- **Vercel** — 저장소를 연결하면 됩니다(Framework: Vite, Build: `npm run build`, Output: `dist`).
- **GitHub Pages** — `.github/workflows/deploy.yml` 이 포함되어 있습니다. 저장소 *Settings → Pages → Source* 를 **GitHub Actions** 로 바꾸고 `main` 에 푸시하면 배포됩니다.

`public/mediapipe`, `public/models` 는 `npm install` 때 자동 생성되므로 Git 에 올리지 않습니다. 모델 다운로드에 실패한 환경에서는 런타임에 공식 CDN 에서 모델을 받아옵니다.

## 개인정보

웹캠 영상은 브라우저 안에서만 처리되며 어디로도 전송 · 저장되지 않습니다. 키보드 모드로 전환하면 카메라 스트림을 즉시 종료합니다.
