// TCP 에서 바로 아래 표면까지 내린 가이드 라인 + 착지 링.
// 단일 시점에서는 깊이(Z)를 가늠하기 어려우므로, 그리퍼가 "지금 어디 위에 있는지"를 바닥에 투영해 준다.
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { Color, type Mesh, type MeshBasicMaterial } from 'three';
import { COLORS, GRIPPER } from '../config';
import { sim } from '../sim';

const IDLE = new Color('#E2E8F0');
const READY = new Color(COLORS.accent);
const HOLDING = new Color(COLORS.target);

export function DropIndicator() {
  const beam = useRef<Mesh>(null);
  const ring = useRef<Mesh>(null);
  const dot = useRef<Mesh>(null);

  useFrame(() => {
    const b = beam.current;
    const r = ring.current;
    const d = dot.current;
    if (!b || !r || !d) return;
    const visible = sim.hasDrop;
    b.visible = r.visible = d.visible = visible;
    if (!visible) return;

    const top = sim.target.y - GRIPPER.tipBelowTcp;
    const bottom = sim.drop.y;
    const len = Math.max(0.001, top - bottom);
    b.position.set(sim.drop.x, bottom + len / 2, sim.drop.z);
    b.scale.y = len;
    r.position.set(sim.drop.x, bottom + 0.011, sim.drop.z);
    d.position.set(sim.drop.x, bottom + 0.012, sim.drop.z);

    const color = sim.physics.held ? HOLDING : sim.candidate ? READY : IDLE;
    (r.material as MeshBasicMaterial).color.lerp(color, 0.3);
    (d.material as MeshBasicMaterial).color.lerp(color, 0.3);
    (b.material as MeshBasicMaterial).color.lerp(color, 0.3);
  });

  return (
    <group>
      <mesh ref={beam}>
        <cylinderGeometry args={[0.006, 0.006, 1, 8]} />
        <meshBasicMaterial color={IDLE} transparent opacity={0.45} depthWrite={false} />
      </mesh>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.13, 0.155, 48]} />
        <meshBasicMaterial color={IDLE} transparent opacity={0.85} depthWrite={false} />
      </mesh>
      <mesh ref={dot} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.025, 20]} />
        <meshBasicMaterial color={IDLE} transparent opacity={0.9} depthWrite={false} />
      </mesh>
    </group>
  );
}
