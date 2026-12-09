// 스테이지 소품: 목표 존(초록 반투명), 분류 트레이, 스폰 패드.
import { Line } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { DoubleSide, type MeshBasicMaterial } from 'three';
import { sim } from '../sim';
import type { PadDef, TrayDef, ZoneDef } from '../sim/stages';
import { useAppStore } from '../store';

function Zone({ zone }: { zone: ZoneDef }) {
  const fill = useRef<MeshBasicMaterial>(null);
  const shell = useRef<MeshBasicMaterial>(null);
  const ring = useMemo(() => {
    const pts: Array<[number, number, number]> = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      pts.push([Math.sin(a) * zone.radius, 0, Math.cos(a) * zone.radius]);
    }
    return pts;
  }, [zone.radius]);

  useFrame(({ clock }) => {
    // 블록이 놓이면 밝아지고, 유지 카운트 중에는 맥동한다
    const placed = sim.evaluation.done > 0;
    const holding = sim.holdProgress > 0 && sim.status === 'running';
    const pulse = holding ? 0.12 * Math.sin(clock.elapsedTime * 9) : 0;
    const target = (sim.status === 'cleared' ? 0.6 : placed ? 0.5 : 0.35) + pulse;
    if (fill.current) fill.current.opacity += (target - fill.current.opacity) * 0.2;
    if (shell.current) shell.current.opacity = fill.current ? fill.current.opacity * 0.4 : 0.14;
  });

  return (
    <group position={[zone.center[0], 0, zone.center[1]]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
        <circleGeometry args={[zone.radius, 64]} />
        <meshBasicMaterial
          ref={fill}
          color={zone.color}
          transparent
          opacity={0.35}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, 0.09, 0]}>
        <cylinderGeometry args={[zone.radius, zone.radius, 0.18, 64, 1, true]} />
        <meshBasicMaterial
          ref={shell}
          color={zone.color}
          transparent
          opacity={0.14}
          side={DoubleSide}
          depthWrite={false}
        />
      </mesh>
      <Line points={ring} position={[0, 0.012, 0]} color={zone.color} lineWidth={2.5} />
    </group>
  );
}

function Tray({ tray }: { tray: TrayDef }) {
  const [w, d] = tray.size;
  const t = tray.wallThickness;
  const h = tray.wallHeight;
  const wall = <meshStandardMaterial color={tray.color} roughness={0.55} metalness={0.1} />;
  return (
    <group position={[tray.center[0], 0, tray.center[1]]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.007, 0]}>
        <planeGeometry args={[w, d]} />
        <meshBasicMaterial color={tray.color} transparent opacity={0.22} depthWrite={false} />
      </mesh>
      {[1, -1].map((s) => (
        <mesh key={`z${s}`} position={[0, h / 2, s * (d / 2 + t / 2)]} castShadow receiveShadow>
          <boxGeometry args={[w + 2 * t, h, t]} />
          {wall}
        </mesh>
      ))}
      {[1, -1].map((s) => (
        <mesh key={`x${s}`} position={[s * (w / 2 + t / 2), h / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[t, h, d]} />
          {wall}
        </mesh>
      ))}
    </group>
  );
}

function Pad({ pad }: { pad: PadDef }) {
  const half = pad.size / 2;
  const pts = useMemo<Array<[number, number, number]>>(
    () => [
      [-half, 0, -half],
      [half, 0, -half],
      [half, 0, half],
      [-half, 0, half],
      [-half, 0, -half],
    ],
    [half],
  );
  return (
    <group position={[pad.center[0], 0.006, pad.center[1]]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[pad.size, pad.size]} />
        <meshBasicMaterial color="#64748B" transparent opacity={0.12} depthWrite={false} />
      </mesh>
      <Line points={pts} color="#64748B" lineWidth={1.2} dashed dashSize={0.08} gapSize={0.06} />
    </group>
  );
}

export function StageProps() {
  const version = useAppStore((s) => s.layoutVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => sim.layout, [version]);
  return (
    <group key={version}>
      {layout.pads.map((p, i) => (
        <Pad key={i} pad={p} />
      ))}
      {layout.zones.map((z) => (
        <Zone key={z.id} zone={z} />
      ))}
      {layout.trays.map((t) => (
        <Tray key={t.id} tray={t} />
      ))}
    </group>
  );
}
