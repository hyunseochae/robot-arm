// 미션 스테이지 정의 (FR-03) — 배치 데이터와 클리어 판정은 물리 엔진과 분리된 순수 로직으로 둔다.
import { COLORS } from '../config';

export type StageId = 'sandbox' | 'stage1' | 'stage2' | 'stage3';
export type Grade = 'S' | 'A' | 'B';

export const STAGE_ORDER: StageId[] = ['sandbox', 'stage1', 'stage2', 'stage3'];

export interface BlockDef {
  id: string;
  shape: 'box' | 'cylinder';
  /** box: [x, y, z] 전체 크기 / cylinder: [지름, 높이, 지름] */
  size: [number, number, number];
  color: string;
  tag?: 'cargo' | 'base' | 'top' | 'red' | 'blue';
  mass: number;
  /** 초기 스폰 위치 (블록 중심) — EC-04 리스폰 위치로도 쓰인다 */
  spawn: [number, number, number];
  yaw?: number;
}

export interface ZoneDef {
  id: string;
  center: [number, number];
  radius: number;
  color: string;
}

export interface TrayDef {
  id: string;
  tag: 'red' | 'blue';
  center: [number, number];
  /** 내부 크기 [가로 X, 세로 Z] */
  size: [number, number];
  wallHeight: number;
  wallThickness: number;
  color: string;
}

export interface PadDef {
  center: [number, number];
  size: number;
}

export interface StageLayout {
  blocks: BlockDef[];
  zones: ZoneDef[];
  trays: TrayDef[];
  pads: PadDef[];
}

export interface StageDef {
  id: StageId;
  label: string;
  title: string;
  objective: string;
  /** 제한 시간 (초). 없으면 무제한 */
  timeLimit?: number;
  /** 클리어 조건을 연속으로 유지해야 하는 시간 (초) */
  holdTime: number;
  /** 등급 기준: time ≤ S → S, time ≤ A → A, 그 외 B */
  grades?: { S: number; A: number };
  build: (random: () => number) => StageLayout;
}

const cube = (
  id: string,
  size: number,
  color: string,
  mass: number,
  x: number,
  z: number,
  tag?: BlockDef['tag'],
  yaw = 0,
): BlockDef => ({
  id,
  shape: 'box',
  size: [size, size, size],
  color,
  tag,
  mass,
  spawn: [x, size / 2, z],
  yaw,
});

export const STAGES: Record<StageId, StageDef> = {
  sandbox: {
    id: 'sandbox',
    label: 'Sandbox',
    title: 'Sandbox — 자유 연습',
    objective: '시간 제한 없이 블록을 집고 쌓으며 조작감과 감도를 익혀 보세요.',
    holdTime: 0,
    build: () => ({
      blocks: [
        cube('sb-cube-l', 0.5, '#6366F1', 2.0, -1.95, 0.55),
        cube('sb-cube-m', 0.4, COLORS.blue, 1.2, -1.3, 1.45),
        {
          id: 'sb-cyl-wide',
          shape: 'cylinder',
          size: [0.42, 0.36, 0.42],
          color: '#A855F7',
          mass: 1.0,
          spawn: [-0.5, 0.18, 1.85],
        },
        cube('sb-cube-s', 0.34, '#FBBF24', 0.8, 0.35, 1.7, undefined, 0.3),
        {
          id: 'sb-brick',
          shape: 'box',
          size: [0.6, 0.24, 0.3],
          color: '#EC4899',
          mass: 1.0,
          spawn: [1.25, 0.12, 1.45],
          yaw: -0.65,
        },
        cube('sb-cube-xs', 0.3, COLORS.target, 0.6, 1.95, 0.6),
        {
          id: 'sb-cyl-tall',
          shape: 'cylinder',
          size: [0.3, 0.5, 0.3],
          color: '#22D3EE',
          mass: 0.8,
          spawn: [-0.15, 0.25, 1.15],
        },
      ],
      zones: [],
      trays: [],
      pads: [],
    }),
  },

  stage1: {
    id: 'stage1',
    label: 'Stage 1',
    title: 'Stage 1 — Pick & Place',
    objective: '파란 큐브를 집어 오른쪽 초록 구역 안에 내려놓으세요.',
    holdTime: 1.0,
    grades: { S: 8, A: 15 },
    build: () => ({
      blocks: [cube('s1-cube', 0.4, COLORS.blue, 1.0, -1.4, 1.2, 'cargo')],
      zones: [{ id: 's1-zone', center: [1.4, 1.2], radius: 0.55, color: COLORS.target }],
      trays: [],
      pads: [{ center: [-1.4, 1.2], size: 0.8 }],
    }),
  },

  stage2: {
    id: 'stage2',
    label: 'Stage 2',
    title: 'Stage 2 — 2단 블록 적재',
    objective: '큰 보라 큐브를 초록 구역에 놓고, 그 위에 작은 노란 큐브를 쌓으세요.',
    holdTime: 2.0,
    grades: { S: 20, A: 35 },
    build: () => ({
      blocks: [
        cube('s2-base', 0.5, '#8B5CF6', 2.0, -1.6, 0.8, 'base'),
        cube('s2-top', 0.34, '#FBBF24', 0.8, -0.2, 1.8, 'top'),
      ],
      zones: [{ id: 's2-zone', center: [1.4, 1.1], radius: 0.6, color: COLORS.target }],
      trays: [],
      pads: [
        { center: [-1.6, 0.8], size: 0.9 },
        { center: [-0.2, 1.8], size: 0.7 },
      ],
    }),
  },

  stage3: {
    id: 'stage3',
    label: 'Stage 3',
    title: 'Stage 3 — 컬러 분류 타임어택',
    objective: '60초 안에 빨간 큐브 2개와 파란 큐브 2개를 같은 색 트레이에 넣으세요.',
    timeLimit: 60,
    holdTime: 0.4,
    grades: { S: 30, A: 45 },
    build: (random) => {
      const size = 0.34;
      // 열린 그리퍼(폭 약 1m)가 이웃 큐브나 트레이 벽에 걸리지 않도록 충분히 띄워서 배치한다
      const spots = scatter(random, 4, { xMin: -0.6, xMax: 0.6, zMin: 0.95, zMax: 1.95 }, 0.75);
      const tags: Array<'red' | 'blue'> = ['red', 'blue', 'red', 'blue'];
      // 색상 순서도 섞는다
      for (let i = tags.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [tags[i], tags[j]] = [tags[j], tags[i]];
      }
      const counters = { red: 0, blue: 0 };
      const blocks = spots.map(([x, z], i) => {
        const tag = tags[i];
        counters[tag] += 1;
        return cube(
          `s3-${tag}-${counters[tag]}`,
          size,
          tag === 'red' ? COLORS.red : COLORS.blue,
          0.8,
          x,
          z,
          tag,
          (random() - 0.5) * 0.8,
        );
      });
      const tray = (tag: 'red' | 'blue', x: number): TrayDef => ({
        id: `s3-tray-${tag}`,
        tag,
        center: [x, 0.95],
        size: [1.2, 1.1],
        wallHeight: 0.08,
        wallThickness: 0.05,
        color: tag === 'red' ? COLORS.red : COLORS.blue,
      });
      return {
        blocks,
        zones: [],
        trays: [tray('red', -1.9), tray('blue', 1.9)],
        pads: [],
      };
    },
  },
};

/** 영역 안에 서로 minDist 이상 떨어진 n 개의 점을 무작위 배치 (실패 시 균등 격자로 폴백) */
function scatter(
  random: () => number,
  n: number,
  area: { xMin: number; xMax: number; zMin: number; zMax: number },
  minDist: number,
): Array<[number, number]> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const pts: Array<[number, number]> = [];
    let tries = 0;
    while (pts.length < n && tries < 200) {
      tries++;
      const x = area.xMin + random() * (area.xMax - area.xMin);
      const z = area.zMin + random() * (area.zMax - area.zMin);
      if (pts.every(([px, pz]) => Math.hypot(px - x, pz - z) >= minDist)) pts.push([x, z]);
    }
    if (pts.length === n) return pts;
  }
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    pts.push([
      area.xMin + t * (area.xMax - area.xMin),
      i % 2 === 0 ? area.zMin : area.zMax,
    ]);
  }
  return pts;
}

// ───────────────────────── 클리어 판정 ─────────────────────────

export interface BlockSnapshot {
  id: string;
  tag?: BlockDef['tag'];
  size: [number, number, number];
  x: number;
  y: number;
  z: number;
  speed: number;
  angularSpeed: number;
  held: boolean;
}

export interface StageEval {
  /** 클리어 조건을 지금 이 순간 만족하는가 (holdTime 동안 유지되어야 클리어) */
  satisfied: boolean;
  /** 진행도 표시용 */
  done: number;
  total: number;
}

const REST_SPEED = 0.12;
const REST_ANGULAR = 0.6;

const isResting = (b: BlockSnapshot) =>
  !b.held && b.speed < REST_SPEED && b.angularSpeed < REST_ANGULAR;

export function insideTray(b: BlockSnapshot, tray: TrayDef): boolean {
  const margin = 0.04;
  return (
    Math.abs(b.x - tray.center[0]) <= tray.size[0] / 2 - margin &&
    Math.abs(b.z - tray.center[1]) <= tray.size[1] / 2 - margin &&
    b.y < 0.95 &&
    b.y > 0
  );
}

export function evaluateStage(
  id: StageId,
  layout: StageLayout,
  blocks: BlockSnapshot[],
  gripperOpen: boolean,
): StageEval {
  switch (id) {
    case 'stage1': {
      const zone = layout.zones[0];
      const b = blocks.find((x) => x.tag === 'cargo');
      if (!zone || !b) return { satisfied: false, done: 0, total: 1 };
      const inZone = Math.hypot(b.x - zone.center[0], b.z - zone.center[1]) <= zone.radius;
      const onFloor = b.y < b.size[1] * 0.5 + 0.08 && b.y > 0;
      const placed = inZone && onFloor && !b.held;
      return {
        satisfied: placed && isResting(b) && gripperOpen,
        done: placed ? 1 : 0,
        total: 1,
      };
    }
    case 'stage2': {
      const zone = layout.zones[0];
      const base = blocks.find((x) => x.tag === 'base');
      const top = blocks.find((x) => x.tag === 'top');
      if (!zone || !base || !top) return { satisfied: false, done: 0, total: 2 };
      const baseHalf = base.size[1] / 2;
      const topHalf = top.size[1] / 2;
      const baseInZone =
        Math.hypot(base.x - zone.center[0], base.z - zone.center[1]) <= zone.radius;
      const baseOnFloor = Math.abs(base.y - baseHalf) < 0.06;
      const basePlaced = baseInZone && baseOnFloor && !base.held;
      // 상단 큐브: 하단 큐브 윗면에 얹혀 있고(Y), 중심이 하단 큐브 윗면 안쪽에 있어야 한다
      const stackedY = Math.abs(top.y - (base.y + baseHalf + topHalf)) < 0.06;
      const overlap = Math.hypot(top.x - base.x, top.z - base.z) < baseHalf;
      const stacked = basePlaced && stackedY && overlap && !top.held;
      return {
        satisfied: stacked && isResting(base) && isResting(top) && gripperOpen,
        done: (basePlaced ? 1 : 0) + (stacked ? 1 : 0),
        total: 2,
      };
    }
    case 'stage3': {
      const targets = blocks.filter((b) => b.tag === 'red' || b.tag === 'blue');
      let done = 0;
      let settled = true;
      for (const b of targets) {
        const tray = layout.trays.find((t) => t.tag === b.tag);
        if (tray && !b.held && insideTray(b, tray)) {
          done++;
          if (!isResting(b)) settled = false;
        }
      }
      return {
        satisfied: targets.length > 0 && done === targets.length && settled,
        done,
        total: targets.length,
      };
    }
    default:
      return { satisfied: false, done: 0, total: 0 };
  }
}

export function gradeFor(def: StageDef, time: number): Grade {
  if (!def.grades) return 'B';
  if (time <= def.grades.S) return 'S';
  if (time <= def.grades.A) return 'A';
  return 'B';
}

export function nextStage(id: StageId): StageId | null {
  const i = STAGE_ORDER.indexOf(id);
  return i >= 0 && i < STAGE_ORDER.length - 1 ? STAGE_ORDER[i + 1] : null;
}
