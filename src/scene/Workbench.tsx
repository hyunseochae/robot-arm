// 작업대 바닥(#1E293B) + 그리드(#334155) + 도달 가능 영역 외곽선.
import { Line } from '@react-three/drei';
import { useMemo } from 'react';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { COLORS, FLOOR_LIMIT_Y, ROBOT, TABLE, WORKSPACE } from '../config';
import { MAX_REACH, minRadiusAt } from '../sim/ik';

const GRID_STEP = 0.5;

function useGridGeometry() {
  return useMemo(() => {
    const pts: number[] = [];
    const y = 0.003;
    const nx = Math.floor(TABLE.halfX / GRID_STEP);
    const nz = Math.floor(TABLE.halfZ / GRID_STEP);
    for (let i = -nx; i <= nx; i++) {
      pts.push(i * GRID_STEP, y, -TABLE.halfZ, i * GRID_STEP, y, TABLE.halfZ);
    }
    for (let j = -nz; j <= nz; j++) {
      pts.push(-TABLE.halfX, y, j * GRID_STEP, TABLE.halfX, y, j * GRID_STEP);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    return g;
  }, []);
}

/** 바닥 높이에서 TCP 가 닿을 수 있는 영역의 외곽선 (작업 공간 박스 ∩ 최대 도달 반경) */
function reachOutline(): Array<[number, number, number]> {
  const h = FLOOR_LIMIT_Y + ROBOT.tcpDrop - ROBOT.shoulderHeight;
  const rMax = Math.sqrt(MAX_REACH * MAX_REACH - h * h);
  const pts: Array<[number, number, number]> = [];
  const n = 240;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const sx = Math.sin(a);
    const sz = Math.cos(a);
    const tx = Math.abs(sx) < 1e-6 ? Infinity : WORKSPACE.xMax / Math.abs(sx);
    const tz = Math.abs(sz) < 1e-6 ? Infinity : WORKSPACE.zMax / Math.abs(sz);
    const r = Math.min(rMax, tx, tz);
    pts.push([sx * r, 0.006, sz * r]);
  }
  return pts;
}

function circle(radius: number, y: number): Array<[number, number, number]> {
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    pts.push([Math.sin(a) * radius, y, Math.cos(a) * radius]);
  }
  return pts;
}

export function Workbench() {
  const grid = useGridGeometry();
  const outline = useMemo(reachOutline, []);
  const keepOut = useMemo(() => circle(minRadiusAt(FLOOR_LIMIT_Y), 0.006), []);
  const border = useMemo<Array<[number, number, number]>>(
    () => [
      [-TABLE.halfX, 0.004, -TABLE.halfZ],
      [TABLE.halfX, 0.004, -TABLE.halfZ],
      [TABLE.halfX, 0.004, TABLE.halfZ],
      [-TABLE.halfX, 0.004, TABLE.halfZ],
      [-TABLE.halfX, 0.004, -TABLE.halfZ],
    ],
    [],
  );

  return (
    <group>
      <mesh position={[0, -TABLE.thickness / 2, 0]} receiveShadow>
        <boxGeometry args={[TABLE.halfX * 2, TABLE.thickness, TABLE.halfZ * 2]} />
        <meshStandardMaterial color={COLORS.floor} roughness={0.92} metalness={0.05} />
      </mesh>
      <lineSegments geometry={grid}>
        <lineBasicMaterial color={COLORS.grid} />
      </lineSegments>
      <Line points={border} color="#475569" lineWidth={1.5} />
      <Line
        points={outline}
        color={COLORS.accent}
        lineWidth={1.2}
        dashed
        dashSize={0.14}
        gapSize={0.1}
        transparent
        opacity={0.5}
      />
      <Line
        points={keepOut}
        color="#64748B"
        lineWidth={1}
        dashed
        dashSize={0.08}
        gapSize={0.08}
        transparent
        opacity={0.6}
      />
    </group>
  );
}
