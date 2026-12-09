// 조작 대상 블록 — 물리 바디의 위치/자세를 매 프레임 메시에 복사한다.
import { RoundedBox } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import type { Group, MeshStandardMaterial } from 'three';
import { sim } from '../sim';
import type { SimBlock } from '../sim/physics';
import { useAppStore } from '../store';

function BlockMesh({ block }: { block: SimBlock }) {
  const group = useRef<Group>(null);
  const material = useRef<MeshStandardMaterial>(null);
  const { def } = block;

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const p = block.body.position;
    const q = block.body.quaternion;
    g.position.set(p.x, p.y, p.z);
    g.quaternion.set(q.x, q.y, q.z, q.w);

    const m = material.current;
    if (m) {
      // 잡을 수 있는 블록(파지 후보)은 밝게, 잡고 있는 블록은 은은하게 발광
      const held = sim.physics.held?.block === block;
      const target = held ? 0.3 : sim.candidate === block ? 0.65 : 0;
      m.emissiveIntensity += (target - m.emissiveIntensity) * 0.3;
    }
  });

  const mat = (
    <meshStandardMaterial
      ref={material}
      color={def.color}
      emissive={def.color}
      emissiveIntensity={0}
      roughness={0.48}
      metalness={0.08}
    />
  );

  return (
    <group ref={group} position={def.spawn}>
      {def.shape === 'box' ? (
        <RoundedBox args={def.size} radius={0.022} smoothness={3} castShadow receiveShadow>
          {mat}
        </RoundedBox>
      ) : (
        <mesh castShadow receiveShadow>
          <cylinderGeometry args={[def.size[0] / 2, def.size[0] / 2, def.size[1], 40]} />
          {mat}
        </mesh>
      )}
    </group>
  );
}

export function Blocks() {
  const version = useAppStore((s) => s.layoutVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const blocks = useMemo(() => [...sim.physics.blocks], [version]);
  return (
    <>
      {blocks.map((b) => (
        <BlockMesh key={`${version}:${b.def.id}`} block={b} />
      ))}
    </>
  );
}
