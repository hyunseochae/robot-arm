// 시뮬레이션 오케스트레이터: 입력(웹캠/키보드) → 스무딩 → 좌표 매핑·클램핑 → IK → 물리 → 미션 판정.
// React/UI 에 의존하지 않으며, 렌더러와 HUD 는 매 프레임 이 객체의 상태를 읽어 간다.
import { HOME_TARGET, KEYBOARD, PHYSICS, ROBOT, HAND } from '../config';
import {
  calibrateScaleRef,
  mapHandToWorkspace,
  type HandSample,
} from '../input/handProcessing';
import { clampTarget, solveIK, type JointAngles, type Vec3Like } from './ik';
import { PhysicsWorld, type SimBlock } from './physics';
import {
  STAGES,
  evaluateStage,
  gradeFor,
  type Grade,
  type StageEval,
  type StageId,
  type StageLayout,
} from './stages';

export type ControlMode = 'webcam' | 'keyboard';
export type MissionStatus = 'free' | 'ready' | 'running' | 'cleared' | 'failed';
export type GripperState = 'OPEN' | 'CLOSED' | 'GRASPED';

export interface ClearResult {
  stageId: StageId;
  time: number;
  grade: Grade;
  mode: ControlMode;
}

export interface KeyState {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  slow: boolean;
}

export class Simulation {
  readonly physics = new PhysicsWorld();

  stageId: StageId = 'sandbox';
  layout: StageLayout = { blocks: [], zones: [], trays: [], pads: [] };
  /** 레이아웃이 바뀔 때마다 증가 — 3D 씬이 이 값을 구독해 오브젝트를 다시 만든다 */
  layoutVersion = 0;

  /** 클램핑까지 끝난 현재 End-Effector 목표 좌표 (= TCP 위치) */
  readonly target: Vec3Like = { ...HOME_TARGET };
  readonly angles: JointAngles = { theta1: 0, theta2: 0, theta3: 0 };
  /** 작업 반경/바닥 제한에 걸려 목표가 보정되고 있는가 */
  limited = false;
  gripperClosed = false;

  status: MissionStatus = 'free';
  elapsed = 0;
  hold = 0;
  evaluation: StageEval = { satisfied: false, done: 0, total: 0 };

  controlMode: ControlMode = 'keyboard';
  smoothing: number = HAND.smoothingDefault;
  invertDepth = false;
  depthScaleRef: number = HAND.depthScaleRef;

  readonly keys: KeyState = {
    forward: false,
    back: false,
    left: false,
    right: false,
    up: false,
    down: false,
    slow: false,
  };
  /** 최신 손 추적 샘플 (웹캠 모드). null 이면 추적 꺼짐 */
  hand: HandSample | null = null;

  /** TCP 바로 아래 표면 지점 */
  readonly drop: Vec3Like = { x: 0, y: 0, z: 0 };
  hasDrop = false;
  /** 지금 그리퍼를 닫으면 잡힐 블록 */
  candidate: SimBlock | null = null;

  onCleared: ((result: ClearResult) => void) | null = null;
  onFailed: ((stageId: StageId) => void) | null = null;
  onRespawn: ((block: SimBlock) => void) | null = null;

  private readonly desired: Vec3Like = { ...HOME_TARGET };
  private readonly raw: Vec3Like = { ...HOME_TARGET };
  private readonly clamped: Vec3Like = { ...HOME_TARGET };
  /** 리셋 직후 손이 이미 핀치 상태면, 한 번 폈다가 다시 쥘 때까지 무시한다 */
  private awaitPinchRelease = false;
  private random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
    this.physics.onRespawn = (block) => this.onRespawn?.(block);
    this.loadStage('sandbox');
  }

  // ───────────────────────── 스테이지 ─────────────────────────

  loadStage(id: StageId) {
    this.stageId = id;
    this.layout = STAGES[id].build(this.random);
    this.physics.loadLayout(this.layout);
    this.resetArm();
    this.status = id === 'sandbox' ? 'free' : 'ready';
    this.elapsed = 0;
    this.hold = 0;
    this.evaluation = evaluateStage(id, this.layout, this.physics.snapshot(), true);
    this.layoutVersion++;
  }

  /** [리셋 (R)] — 현재 스테이지의 오브젝트·타이머·로봇 자세 초기화 */
  reset() {
    this.loadStage(this.stageId);
  }

  private resetArm() {
    this.target.x = HOME_TARGET.x;
    this.target.y = HOME_TARGET.y;
    this.target.z = HOME_TARGET.z;
    this.gripperClosed = false;
    this.awaitPinchRelease = true;
    solveIK(this.target, 0, this.angles);
    this.physics.teleportGripper({ ...this.target, yaw: this.angles.theta1 });
    this.limited = false;
    this.candidate = null;
    this.hasDrop = this.physics.dropPoint(this.drop);
  }

  // ───────────────────────── 입력 ─────────────────────────

  setControlMode(mode: ControlMode) {
    this.controlMode = mode;
    if (mode === 'keyboard') this.hand = null;
    this.awaitPinchRelease = true;
  }

  /** 키보드 모드: Space — 그리퍼 집기/놓기 토글 */
  toggleGripper() {
    this.setGripper(!this.gripperClosed);
  }

  /** 깊이 영점 보정 — 현재 손 위치를 작업 구역 중앙 깊이로 삼는다 */
  calibrateDepth(): boolean {
    if (!this.hand || !this.hand.present) return false;
    this.depthScaleRef = calibrateScaleRef(this.hand.scale, this.invertDepth);
    return true;
  }

  get gripperState(): GripperState {
    if (this.physics.held) return 'GRASPED';
    return this.gripperClosed ? 'CLOSED' : 'OPEN';
  }

  private setGripper(closed: boolean) {
    if (closed === this.gripperClosed) return;
    this.gripperClosed = closed;
    this.physics.setClosed(closed);
    if (closed && this.status === 'ready') this.startRun();
  }

  private startRun() {
    this.status = 'running';
    this.elapsed = 0;
    this.hold = 0;
  }

  // ───────────────────────── 프레임 업데이트 ─────────────────────────

  update(frameDt: number) {
    const dt = Math.min(frameDt, PHYSICS.maxFrameDt);
    if (!(dt > 0)) return;

    const desired = this.desired;
    desired.x = this.target.x;
    desired.y = this.target.y;
    desired.z = this.target.z;

    if (this.controlMode === 'keyboard') {
      const k = this.keys;
      const f = k.slow ? KEYBOARD.slowFactor : 1;
      desired.x += ((k.right ? 1 : 0) - (k.left ? 1 : 0)) * KEYBOARD.moveSpeed * f * dt;
      // W = 전진(화면 안쪽, -Z) / S = 후진(+Z)
      desired.z += ((k.back ? 1 : 0) - (k.forward ? 1 : 0)) * KEYBOARD.moveSpeed * f * dt;
      desired.y += ((k.up ? 1 : 0) - (k.down ? 1 : 0)) * KEYBOARD.liftSpeed * f * dt;
    } else {
      const hand = this.hand;
      // EC-02: 손이 화각을 벗어나면 마지막 유효 좌표와 그리퍼 상태를 그대로 유지(Hold)
      if (hand && hand.present) {
        mapHandToWorkspace(
          hand,
          { depthScaleRef: this.depthScaleRef, invertDepth: this.invertDepth },
          this.raw,
        );
        // P_t = P_{t-1} + α (P_raw − P_{t-1}) — α 는 60Hz 기준, 프레임 레이트가 달라도 같은 응답을 내도록 보정
        const alpha = 1 - Math.pow(1 - this.smoothing, dt * 60);
        desired.x += alpha * (this.raw.x - desired.x);
        desired.y += alpha * (this.raw.y - desired.y);
        desired.z += alpha * (this.raw.z - desired.z);

        if (this.awaitPinchRelease) {
          if (!hand.pinched) this.awaitPinchRelease = false;
        } else {
          this.setGripper(hand.pinched);
        }
      }
    }

    // 목표점 속도 제한
    const dx = desired.x - this.target.x;
    const dy = desired.y - this.target.y;
    const dz = desired.z - this.target.z;
    const move = Math.hypot(dx, dy, dz);
    const maxMove = ROBOT.maxTargetSpeed * dt;
    if (move > maxMove) {
      const s = maxMove / move;
      desired.x = this.target.x + dx * s;
      desired.y = this.target.y + dy * s;
      desired.z = this.target.z + dz * s;
    }

    // 작업 반경 클램핑 → 표면 충돌 회피 → (높이가 바뀌었으면) 재클램핑
    const prevYaw = this.angles.theta1;
    let limited = clampTarget(desired, prevYaw, this.clamped);
    const yawGuess = Math.atan2(this.clamped.x, this.clamped.z);
    const minY = this.physics.minTcpHeight(
      this.clamped.x,
      this.clamped.z,
      yawGuess,
      this.target.y,
    );
    if (minY > this.clamped.y) {
      this.clamped.y = minY;
      clampTarget(this.clamped, prevYaw, this.clamped);
      limited = true;
    }
    this.limited = limited;
    this.target.x = this.clamped.x;
    this.target.y = this.clamped.y;
    this.target.z = this.clamped.z;

    solveIK(this.target, prevYaw, this.angles);

    this.physics.step(dt, {
      x: this.target.x,
      y: this.target.y,
      z: this.target.z,
      yaw: this.angles.theta1,
    });

    this.hasDrop = this.physics.dropPoint(this.drop);
    this.candidate =
      !this.gripperClosed && !this.physics.held ? this.physics.findGraspCandidate() : null;

    this.updateMission(dt);
  }

  private updateMission(dt: number) {
    const def = STAGES[this.stageId];
    const snaps = this.physics.snapshot();
    this.evaluation = evaluateStage(this.stageId, this.layout, snaps, !this.gripperClosed);

    if (this.status === 'ready') {
      // 그리퍼를 닫지 않고 블록을 밀기 시작해도 타이머가 시작된다
      for (const b of this.physics.blocks) {
        const p = b.body.position;
        if (Math.hypot(p.x - b.def.spawn[0], p.z - b.def.spawn[2]) > 0.08) {
          this.startRun();
          break;
        }
      }
      return;
    }
    if (this.status !== 'running') return;

    this.elapsed += dt;
    this.hold = this.evaluation.satisfied ? this.hold + dt : 0;

    if (this.evaluation.satisfied && this.hold >= def.holdTime) {
      this.status = 'cleared';
      const time = Math.floor(this.elapsed * 10) / 10;
      this.elapsed = time;
      this.onCleared?.({
        stageId: this.stageId,
        time,
        grade: gradeFor(def, time),
        mode: this.controlMode,
      });
    } else if (def.timeLimit !== undefined && this.elapsed >= def.timeLimit) {
      this.status = 'failed';
      this.elapsed = def.timeLimit;
      this.onFailed?.(this.stageId);
    }
  }

  /** 클리어 조건 유지 진행도 0..1 */
  get holdProgress(): number {
    const holdTime = STAGES[this.stageId].holdTime;
    if (this.status === 'cleared') return 1;
    if (holdTime <= 0 || this.status !== 'running') return 0;
    return Math.min(1, this.hold / holdTime);
  }
}
