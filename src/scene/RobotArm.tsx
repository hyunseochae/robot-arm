// 3-DOF 산업용 로봇 암 (FR-02) — 계층 구조: Base Yaw → Shoulder Pitch → Elbow Pitch → 수평 유지 그리퍼.
import { RoundedBox } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { Color, type Group, type MeshStandardMaterial } from 'three';
import { COLORS, GRIPPER, ROBOT } from '../config';
import { sim } from '../sim';

const { L1, L2, shoulderHeight, tcpDrop } = ROBOT;
const HALF_PI = Math.PI / 2;

// 손목 피벗 기준 그리퍼 부품 높이
const PALM_Y = -(tcpDrop - GRIPPER.palmBottomAboveTcp - GRIPPER.palmHeight / 2);
const FINGER_Y = -(tcpDrop - GRIPPER.palmBottomAboveTcp + GRIPPER.fingerLength / 2);
const CONNECTOR_H = tcpDrop - GRIPPER.palmBottomAboveTcp - GRIPPER.palmHeight;

const LED_OPEN = new Color('#38BDF8');
const LED_ACTIVE = new Color(COLORS.accent);
const PAD_IDLE = new Color('#0B1220');

function Joint({ radius, length }: { radius: number; length: number }) {
  return (
    <group rotation={[0, 0, HALF_PI]}>
      <mesh castShadow>
        <cylinderGeometry args={[radius, radius, length, 40]} />
        <meshStandardMaterial color={COLORS.accent} roughness={0.42} metalness={0.25} />
      </mesh>
      {/* 축 캡 */}
      <mesh>
        <cylinderGeometry args={[radius * 0.52, radius * 0.52, length + 0.02, 28]} />
        <meshStandardMaterial color={COLORS.steelDark} roughness={0.5} metalness={0.6} />
      </mesh>
    </group>
  );
}

function Finger({ side }: { side: -1 | 1 }) {
  const t = GRIPPER.fingerThickness;
  return (
    <>
      <mesh castShadow>
        <boxGeometry args={[t, GRIPPER.fingerLength, GRIPPER.fingerDepth]} />
        <meshStandardMaterial color="#94A3B8" roughness={0.4} metalness={0.55} />
      </mesh>
      {/* 안쪽 그립 패드 */}
      <mesh position={[-side * (t / 2 + 0.004), -0.06, 0]} userData={{ pad: true }}>
        <boxGeometry args={[0.012, GRIPPER.fingerLength - 0.14, GRIPPER.fingerDepth - 0.03]} />
        <meshStandardMaterial color={PAD_IDLE} roughness={0.9} emissive={COLORS.accent} emissiveIntensity={0} />
      </mesh>
    </>
  );
}

export function RobotArm() {
  const yaw = useRef<Group>(null);
  const shoulder = useRef<Group>(null);
  const elbow = useRef<Group>(null);
  const wrist = useRef<Group>(null);
  const fingerL = useRef<Group>(null);
  const fingerR = useRef<Group>(null);
  const led = useRef<MeshStandardMaterial>(null);

  useFrame(() => {
    const a = sim.angles;
    if (yaw.current) yaw.current.rotation.y = a.theta1;
    // 로컬 +Z 로 뻗은 링크를 X축 기준으로 들어 올리려면 음의 회전이 필요하다
    if (shoulder.current) shoulder.current.rotation.x = -a.theta2;
    if (elbow.current) elbow.current.rotation.x = -a.theta3;
    // 그리퍼 수평 유지: 누적 피치를 손목에서 상쇄
    if (wrist.current) wrist.current.rotation.x = a.theta2 + a.theta3;

    const off = sim.physics.halfGap + GRIPPER.fingerThickness / 2;
    const state = sim.gripperState;
    const glow = state === 'GRASPED' ? 1.6 : state === 'CLOSED' ? 0.7 : 0;
    for (const [ref, side] of [
      [fingerL, -1],
      [fingerR, 1],
    ] as const) {
      const g = ref.current;
      if (!g) continue;
      g.position.x = side * off;
      g.traverse((o) => {
        if (o.userData.pad) {
          const m = (o as unknown as { material: MeshStandardMaterial }).material;
          m.emissiveIntensity += (glow - m.emissiveIntensity) * 0.25;
        }
      });
    }
    if (led.current) {
      const target = state === 'OPEN' ? LED_OPEN : LED_ACTIVE;
      led.current.emissive.lerp(target, 0.25);
      led.current.color.lerp(target, 0.25);
    }
  });

  return (
    <group>
      {/* ── 고정 베이스 페데스탈 ── */}
      <mesh position={[0, 0.03, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[0.52, 0.54, 0.06, 48]} />
        <meshStandardMaterial color={COLORS.steelDark} roughness={0.55} metalness={0.5} />
      </mesh>
      <mesh position={[0, 0.23, 0]} castShadow>
        <cylinderGeometry args={[0.36, 0.43, 0.34, 48]} />
        <meshStandardMaterial color={COLORS.steel} roughness={0.5} metalness={0.45} />
      </mesh>
      <mesh position={[0, 0.415, 0]}>
        <cylinderGeometry args={[0.372, 0.372, 0.03, 48]} />
        <meshStandardMaterial color={COLORS.accent} roughness={0.4} metalness={0.2} />
      </mesh>

      {/* ── θ1: Base Yaw ── */}
      <group ref={yaw}>
        <mesh position={[0, 0.5, 0]} castShadow>
          <cylinderGeometry args={[0.33, 0.35, 0.14, 48]} />
          <meshStandardMaterial color={COLORS.link} roughness={0.45} metalness={0.3} />
        </mesh>
        {[-1, 1].map((s) => (
          <RoundedBox
            key={s}
            args={[0.07, 0.46, 0.36]}
            radius={0.025}
            smoothness={3}
            position={[s * 0.215, 0.69, 0]}
            castShadow
          >
            <meshStandardMaterial color={COLORS.steel} roughness={0.5} metalness={0.45} />
          </RoundedBox>
        ))}

        {/* ── θ2: Shoulder Pitch ── */}
        <group ref={shoulder} position={[0, shoulderHeight, 0]}>
          <Joint radius={0.19} length={0.52} />
          <RoundedBox
            args={[0.22, 0.24, L1 - 0.06]}
            radius={0.05}
            smoothness={4}
            position={[0, 0, L1 / 2]}
            castShadow
          >
            <meshStandardMaterial color={COLORS.link} roughness={0.42} metalness={0.3} />
          </RoundedBox>
          <mesh position={[0, 0.123, L1 / 2]}>
            <boxGeometry args={[0.06, 0.006, L1 - 0.5]} />
            <meshStandardMaterial color={COLORS.steelDark} roughness={0.6} />
          </mesh>

          {/* ── θ3: Elbow Pitch ── */}
          <group ref={elbow} position={[0, 0, L1]}>
            <Joint radius={0.16} length={0.38} />
            <RoundedBox
              args={[0.16, 0.18, L2 - 0.06]}
              radius={0.04}
              smoothness={4}
              position={[0, 0, L2 / 2]}
              castShadow
            >
              <meshStandardMaterial color={COLORS.link} roughness={0.42} metalness={0.3} />
            </RoundedBox>
            <mesh position={[0, 0.093, L2 / 2]}>
              <boxGeometry args={[0.045, 0.006, L2 - 0.5]} />
              <meshStandardMaterial color={COLORS.steelDark} roughness={0.6} />
            </mesh>

            {/* ── 손목: 수평 유지형 2-Finger 평행 그리퍼 ── */}
            <group ref={wrist} position={[0, 0, L2]}>
              <Joint radius={0.115} length={0.28} />
              <mesh position={[0, -CONNECTOR_H / 2, 0]} castShadow>
                <cylinderGeometry args={[0.065, 0.075, CONNECTOR_H, 24]} />
                <meshStandardMaterial color={COLORS.steel} roughness={0.5} metalness={0.5} />
              </mesh>
              <RoundedBox
                args={[GRIPPER.palmWidth, GRIPPER.palmHeight, GRIPPER.palmDepth]}
                radius={0.025}
                smoothness={3}
                position={[0, PALM_Y, 0]}
                castShadow
              >
                <meshStandardMaterial color={COLORS.steelDark} roughness={0.5} metalness={0.5} />
              </RoundedBox>
              {/* 상태 LED: 열림=하늘색, 닫힘/파지=오렌지 */}
              <mesh position={[0, PALM_Y, GRIPPER.palmDepth / 2 + 0.002]}>
                <boxGeometry args={[0.34, 0.03, 0.006]} />
                <meshStandardMaterial
                  ref={led}
                  color={LED_OPEN}
                  emissive={LED_OPEN}
                  emissiveIntensity={1.8}
                  toneMapped={false}
                />
              </mesh>
              <group ref={fingerL} position={[-GRIPPER.openHalfGap, FINGER_Y, 0]}>
                <Finger side={-1} />
              </group>
              <group ref={fingerR} position={[GRIPPER.openHalfGap, FINGER_Y, 0]}>
                <Finger side={1} />
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}
