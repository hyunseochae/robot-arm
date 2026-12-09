// HandTwin 전역 상수 — 단위는 모두 미터(m) / 라디안(rad) / 초(s).
// 좌표계: Three.js 기본 (Y-up). 로봇 베이스가 원점, +Z 가 관찰자(기본 카메라) 쪽, +X 가 화면 오른쪽.

/** PRD FR-01: 손 좌표가 매핑되는 3D 작업 공간 */
export const WORKSPACE = {
  xMin: -2.5,
  xMax: 2.5,
  yMin: 0.2,
  yMax: 3.0,
  zMin: -2.0,
  zMax: 2.0,
} as const;

/** PRD FR-02: End-Effector 가 내려갈 수 있는 최저 높이 (바닥 관통 방지) */
export const FLOOR_LIMIT_Y = 0.15;

export const ROBOT = {
  /** 상완 링크 길이 L1 */
  L1: 1.6,
  /** 전완 링크 길이 L2 */
  L2: 1.5,
  /** 숄더 피벗 높이 */
  shoulderHeight: 0.7,
  /** 최대 도달 거리 = (L1 + L2) × reachFactor */
  reachFactor: 0.95,
  /** 손목 피벗 → TCP(그리퍼 파지 중심) 수직 거리. 그리퍼는 항상 수평을 유지한다. */
  tcpDrop: 0.55,
  /** 베이스 회전축 특이점 회피용 최소 수평 반경 */
  axisMinRadius: 0.35,
  /** 낮은 높이에서 베이스 페데스탈과의 간섭을 막는 최소 수평 반경 */
  baseKeepOutRadius: 0.8,
  keepOutLowY: 1.0,
  keepOutHighY: 1.5,
  /** 목표점 최대 이동 속도 (손이 화면에 다시 들어올 때 순간이동 방지) */
  maxTargetSpeed: 5.0,
} as const;

export const GRIPPER = {
  palmWidth: 1.0,
  palmHeight: 0.1,
  palmDepth: 0.26,
  /** TCP 기준 팜 하단 높이 */
  palmBottomAboveTcp: 0.35,
  fingerThickness: 0.06,
  fingerDepth: 0.22,
  fingerLength: 0.5,
  /** TCP 기준 핑거 끝단이 내려오는 거리 */
  tipBelowTcp: 0.15,
  /** 핑거 안쪽 면의 중심선으로부터 거리 (열림 / 닫힘) */
  openHalfGap: 0.42,
  closedHalfGap: 0.015,
  /** 핑거 개폐 속도 (m/s) */
  fingerSpeed: 2.8,
  /** 파지 감지 영역 (TCP 기준 그리퍼 로컬 좌표: x=개폐축, y=상하, z=반경 방향) */
  trigger: { halfX: 0.3, yMin: -0.15, yMax: 0.3, halfZ: 0.18 },
  /** LockConstraint 최대 구속력 — 들고 있는 블록을 바닥에 눌러도 폭발하지 않도록 유한하게 둔다 */
  lockMaxForce: 600,
} as const;

/** 작업대(테이블) 크기 — 이 밖으로 밀려난 블록은 추락 후 리스폰된다 (EC-04) */
export const TABLE = {
  halfX: 3.6,
  halfZ: 2.9,
  thickness: 0.4,
} as const;

export const PHYSICS = {
  gravity: -9.81,
  maxSubStep: 1 / 120,
  maxFrameDt: 1 / 20,
  /** EC-04 리스폰 기준 */
  respawnBelowY: -1.0,
  respawnRadius: 6.0,
  maxLinearSpeed: 8,
  maxAngularSpeed: 20,
} as const;

/** 키보드 폴백 제어 속도 (m/s) */
export const KEYBOARD = {
  moveSpeed: 1.8,
  liftSpeed: 1.4,
  slowFactor: 0.35,
} as const;

/** PRD FR-01: 핀치 히스테리시스 임계값 & 스무딩 기본값 */
export const HAND = {
  pinchClose: 0.045,
  pinchOpen: 0.06,
  /** 핀치 거리 정규화 기준 손바닥 길이(손목→중지 MCP, 화면 높이 대비). 이 거리에서 d 는 화면 정규화 좌표와 같다. */
  refPalm: 0.2,
  smoothingDefault: 0.2,
  smoothingMin: 0.05,
  smoothingMax: 0.5,
  /** 화면 가장자리에서는 추적이 끊기므로 중앙 영역만 작업 공간 전체로 매핑한다 */
  activeX: [0.15, 0.85],
  activeY: [0.12, 0.88],
  /** 깊이 추정: 손 스케일(화면 높이 정규화 거리 / 실제 m). 기준 스케일에서 Z=0 */
  depthScaleRef: 3.0,
  /** 스케일이 이 배율만큼 커지거나 작아지면 Z 가 작업 공간 끝(±2m)에 닿는다 */
  depthRangeFactor: 1.5,
  /** 손이 사라진 뒤 Primary Hand 고정을 해제하기까지의 시간 */
  primaryLostTimeout: 0.5,
  /** 같은 손으로 간주하는 프레임 간 최대 중심 이동 거리 (정규화) */
  primaryMaxJump: 0.28,
} as const;

export const COLORS = {
  bg: '#0F172A',
  floor: '#1E293B',
  grid: '#334155',
  accent: '#F97316',
  target: '#10B981',
  link: '#CBD5E1',
  steel: '#475569',
  steelDark: '#334155',
  red: '#EF4444',
  blue: '#3B82F6',
} as const;

export const HOME_TARGET = { x: 0, y: 1.5, z: 1.4 } as const;
