// 메인 3D 캔버스 — 시뮬레이션 구동(useFrame) + 렌더링.
import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { COLORS } from '../config';
import { sim } from '../sim';
import { useAppStore } from '../store';
import { Blocks } from './Blocks';
import { DropIndicator } from './DropIndicator';
import { RobotArm } from './RobotArm';
import { StageProps } from './StageProps';
import { Workbench } from './Workbench';

// 정면에서 살짝 비켜난 시점 — 좌우(X) 조작은 화면 가로와 거의 일치하면서 팔의 입체감이 드러난다.
// 좌측 HUD 에 가리지 않도록 주시점을 왼쪽으로 옮겨 씬을 화면 오른쪽으로 민다.
const CAMERA_POSITION: [number, number, number] = [1.7, 4.9, 8.9];
const CAMERA_TARGET: [number, number, number] = [-0.55, 0.9, 0.3];
/** HUD 텔레메트리 갱신 주기 (초) */
const HUD_SYNC_INTERVAL = 0.08;

/** 매 프레임 시뮬레이션을 진행한다. 우선순위 -1 로 등록해 메시 동기화보다 항상 먼저 실행된다. */
function SimDriver() {
  const acc = useRef(0);
  useFrame((_, delta) => {
    sim.update(delta);
    acc.current += delta;
    if (acc.current >= HUD_SYNC_INTERVAL) {
      acc.current = 0;
      useAppStore.getState().syncFromSim();
    }
  }, -1);
  return null;
}

/**
 * 렌더 프레임 제한기.
 * 고주사율 모니터(144/165/240Hz)에서 매 vsync 마다 렌더링하면 내장 GPU 가 포화되어
 * 같은 GPU 를 쓰는 손 추론이 10fps 대로 떨어진다. 주사율을 측정해 50~90fps 범위가 되도록
 * N 번째 vsync 마다만 한 프레임을 진행(advance)해서 추론에 GPU 여유를 남긴다.
 */
function FrameLimiter() {
  const advance = useThree((s) => s.advance);
  useEffect(() => {
    /** 시작 직후 이만큼은 렌더링 없이 vsync 간격만 잰다 (부하가 없어야 실제 주사율이 보인다) */
    const WARMUP_TICKS = 14;
    let raf = 0;
    let tick = 0;
    let every = 1;
    let prev = 0;
    let deltas: number[] = [];

    const estimate = (quantile: number) => {
      deltas.sort((x, y) => x - y);
      const interval = deltas[Math.floor(deltas.length * quantile)];
      deltas = [];
      const hz = Math.min(400, Math.max(30, 1000 / interval));
      every = Math.max(1, Math.floor((hz + 2) / 50));
    };

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (prev > 0) deltas.push(t - prev);
      prev = t;
      tick++;
      if (tick <= WARMUP_TICKS) {
        if (tick === WARMUP_TICKS) estimate(0.25);
        return;
      }
      // 렌더링하지 않는 틱이 섞여 있으면 하위 분위수가 곧 vsync 간격이다 (모니터 변경에도 따라간다)
      if (deltas.length >= 120) estimate(0.1);
      if (tick % every === 0) advance(t / 1000);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [advance]);
  return null;
}

function ViewReset() {
  const nonce = useAppStore((s) => s.viewResetNonce);
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  useEffect(() => {
    if (nonce === 0) return;
    camera.position.set(...CAMERA_POSITION);
    if (controls) {
      controls.target.set(...CAMERA_TARGET);
      controls.update();
    } else {
      camera.lookAt(...CAMERA_TARGET);
    }
  }, [nonce, camera, controls]);
  return null;
}

function Lights() {
  return (
    <>
      <hemisphereLight args={['#B6C4D8', '#0B1220', 1.1]} />
      <directionalLight
        position={[4.5, 9, 6]}
        intensity={2.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      >
        <orthographicCamera attach="shadow-camera" args={[-6.5, 6.5, 6.5, -6.5, 1, 26]} />
      </directionalLight>
      <directionalLight position={[-6, 4, -4]} intensity={0.7} color="#7DB4FF" />
      <pointLight position={[0, 2.4, 3.2]} intensity={6} distance={9} color="#FFD9B8" />
    </>
  );
}

export function Scene() {
  return (
    <Canvas
      shadows="percentage"
      frameloop="never"
      dpr={[1, 1.5]}
      camera={{ position: CAMERA_POSITION, fov: 40, near: 0.1, far: 120 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onCreated={(state) => {
        if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__r3f = state;
      }}
      fallback={
        <div className="flex h-full items-center justify-center text-slate-400">
          이 브라우저는 WebGL 을 지원하지 않아 3D 시뮬레이션을 표시할 수 없습니다.
        </div>
      }
    >
      <color attach="background" args={[COLORS.bg]} />
      <fog attach="fog" args={[COLORS.bg, 16, 34]} />
      <Lights />
      <FrameLimiter />
      <SimDriver />
      <ViewReset />
      <Workbench />
      <StageProps />
      <RobotArm />
      <Blocks />
      <DropIndicator />
      <OrbitControls
        makeDefault
        target={CAMERA_TARGET}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={4}
        maxDistance={18}
        minPolarAngle={0.15}
        maxPolarAngle={Math.PI / 2 - 0.06}
      />
    </Canvas>
  );
}
