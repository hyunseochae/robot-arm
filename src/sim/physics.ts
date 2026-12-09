// cannon-es 강체 물리 월드 (FR-02).
//  - 작업대/베이스/트레이: Static
//  - 그리퍼(팜 + 핑거 2개): Kinematic — IK 결과 포즈를 속도로 추종시켜 구속/접촉 해석이 안정적으로 되게 한다
//  - 블록: Dynamic. 파지 시 LockConstraint 로 팜에 고정, 해제 시 즉시 제거
import * as CANNON from 'cannon-es';
import { GRIPPER, PHYSICS, TABLE } from '../config';
import { wrapAngle } from './ik';
import type { BlockDef, BlockSnapshot, StageLayout, TrayDef } from './stages';

const GROUP_STATIC = 1;
const GROUP_BLOCK = 2;
const GROUP_GRIPPER = 4;
/** 파지 중인 블록 — 그리퍼와는 충돌하지 않고 바닥/다른 블록과만 충돌한다 */
const GROUP_HELD = 8;

const MASK_BLOCK = GROUP_STATIC | GROUP_BLOCK | GROUP_GRIPPER | GROUP_HELD;
const MASK_HELD = GROUP_STATIC | GROUP_BLOCK | GROUP_HELD;
const MASK_GRIPPER = GROUP_BLOCK;
const MASK_RAY = GROUP_STATIC | GROUP_BLOCK;

const PALM_CENTER_Y = GRIPPER.palmBottomAboveTcp + GRIPPER.palmHeight / 2;
const FINGER_CENTER_Y = GRIPPER.palmBottomAboveTcp - GRIPPER.fingerLength / 2;
/** 파지 직후 블록을 핑거 사이 중앙으로 끌어오는 시간 */
const CENTERING_TIME = 0.14;
const SURFACE_CLEARANCE = 0.006;
/** 이 거리 안의 블록은 잠들지 않게 해서 느리게 움직이는 그리퍼가 통과하지 못하게 한다 */
const WAKE_RADIUS = 1.4;

export interface SimBlock {
  def: BlockDef;
  body: CANNON.Body;
}

export interface GripperPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface HeldState {
  block: SimBlock;
  constraint: CANNON.LockConstraint;
  pivotX0: number;
  offsetX: number;
  t: number;
  halfExtent: number;
}

interface ReleasingState {
  block: SimBlock;
  halfExtent: number;
  t: number;
}

const Y_AXIS = new CANNON.Vec3(0, 1, 0);

export class PhysicsWorld {
  readonly world: CANNON.World;
  blocks: SimBlock[] = [];
  /** 핑거 안쪽 면의 현재 반간격 (렌더링에서 핑거 위치로 사용) */
  halfGap: number = GRIPPER.openHalfGap;
  closed = false;
  held: HeldState | null = null;
  onRespawn: ((block: SimBlock) => void) | null = null;

  private readonly matBlock = new CANNON.Material('block');
  private readonly matFloor = new CANNON.Material('floor');
  private readonly matGripper = new CANNON.Material('gripper');
  private readonly palm: CANNON.Body;
  private readonly fingerL: CANNON.Body;
  private readonly fingerR: CANNON.Body;
  private stageStatics: CANNON.Body[] = [];
  private releasing: ReleasingState[] = [];
  private fingerBlocked = false;
  private pose: GripperPose = { x: 0, y: 1.5, z: 1.4, yaw: 0 };

  // 재사용 임시 객체
  private readonly rayFrom = new CANNON.Vec3();
  private readonly rayTo = new CANNON.Vec3();
  private readonly rayResult = new CANNON.RaycastResult();
  private readonly tmpV = new CANNON.Vec3();
  private readonly tmpPalm = new CANNON.Vec3();
  private readonly tmpL = new CANNON.Vec3();
  private readonly tmpR = new CANNON.Vec3();

  constructor() {
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, PHYSICS.gravity, 0) });
    world.allowSleep = true;
    (world.solver as CANNON.GSSolver).iterations = 24;
    (world.solver as CANNON.GSSolver).tolerance = 1e-5;
    world.defaultContactMaterial.friction = 0.5;
    world.defaultContactMaterial.restitution = 0.05;
    world.addContactMaterial(
      new CANNON.ContactMaterial(this.matBlock, this.matFloor, { friction: 0.6, restitution: 0.08 }),
    );
    world.addContactMaterial(
      new CANNON.ContactMaterial(this.matBlock, this.matBlock, { friction: 0.7, restitution: 0.03 }),
    );
    world.addContactMaterial(
      new CANNON.ContactMaterial(this.matGripper, this.matBlock, { friction: 0.25, restitution: 0 }),
    );
    this.world = world;

    // 작업대 바닥 (윗면이 y = 0)
    const table = new CANNON.Body({
      type: CANNON.Body.STATIC,
      material: this.matFloor,
      shape: new CANNON.Box(new CANNON.Vec3(TABLE.halfX, TABLE.thickness / 2, TABLE.halfZ)),
      position: new CANNON.Vec3(0, -TABLE.thickness / 2, 0),
      collisionFilterGroup: GROUP_STATIC,
    });
    world.addBody(table);

    // 로봇 베이스 페데스탈
    const base = new CANNON.Body({
      type: CANNON.Body.STATIC,
      material: this.matFloor,
      shape: new CANNON.Cylinder(0.44, 0.44, 0.9, 16),
      position: new CANNON.Vec3(0, 0.45, 0),
      collisionFilterGroup: GROUP_STATIC,
    });
    world.addBody(base);

    const kinematic = (half: CANNON.Vec3) => {
      const body = new CANNON.Body({
        mass: 0,
        type: CANNON.Body.KINEMATIC,
        material: this.matGripper,
        shape: new CANNON.Box(half),
        collisionFilterGroup: GROUP_GRIPPER,
        collisionFilterMask: MASK_GRIPPER,
      });
      body.allowSleep = false;
      world.addBody(body);
      return body;
    };
    this.palm = kinematic(
      new CANNON.Vec3(GRIPPER.palmWidth / 2, GRIPPER.palmHeight / 2, GRIPPER.palmDepth / 2),
    );
    const fingerHalf = new CANNON.Vec3(
      GRIPPER.fingerThickness / 2,
      GRIPPER.fingerLength / 2,
      GRIPPER.fingerDepth / 2,
    );
    this.fingerL = kinematic(fingerHalf);
    this.fingerR = kinematic(fingerHalf.clone());
    this.teleportGripper(this.pose);
  }

  // ───────────────────────── 스테이지 로드 ─────────────────────────

  loadLayout(layout: StageLayout) {
    if (this.held) {
      this.world.removeConstraint(this.held.constraint);
      this.held = null;
    }
    this.releasing = [];
    for (const b of this.blocks) this.world.removeBody(b.body);
    for (const s of this.stageStatics) this.world.removeBody(s);
    this.blocks = [];
    this.stageStatics = [];
    this.closed = false;
    this.fingerBlocked = false;
    this.halfGap = GRIPPER.openHalfGap;

    for (const def of layout.blocks) {
      const shape =
        def.shape === 'box'
          ? new CANNON.Box(new CANNON.Vec3(def.size[0] / 2, def.size[1] / 2, def.size[2] / 2))
          : new CANNON.Cylinder(def.size[0] / 2, def.size[0] / 2, def.size[1], 20);
      const body = new CANNON.Body({
        mass: def.mass,
        material: this.matBlock,
        shape,
        linearDamping: 0.08,
        angularDamping: 0.3,
        allowSleep: true,
        sleepSpeedLimit: 0.08,
        sleepTimeLimit: 0.7,
        collisionFilterGroup: GROUP_BLOCK,
        collisionFilterMask: MASK_BLOCK,
      });
      const block: SimBlock = { def, body };
      this.placeAtSpawn(block, 0);
      this.world.addBody(body);
      this.blocks.push(block);
    }

    for (const tray of layout.trays) {
      const body = this.buildTray(tray);
      this.world.addBody(body);
      this.stageStatics.push(body);
    }
  }

  private buildTray(tray: TrayDef): CANNON.Body {
    const [w, d] = tray.size;
    const t = tray.wallThickness;
    const h = tray.wallHeight;
    const body = new CANNON.Body({
      type: CANNON.Body.STATIC,
      material: this.matFloor,
      position: new CANNON.Vec3(tray.center[0], 0, tray.center[1]),
      collisionFilterGroup: GROUP_STATIC,
    });
    const longWall = new CANNON.Box(new CANNON.Vec3(w / 2 + t, h / 2, t / 2));
    const sideWall = new CANNON.Box(new CANNON.Vec3(t / 2, h / 2, d / 2));
    body.addShape(longWall, new CANNON.Vec3(0, h / 2, d / 2 + t / 2));
    body.addShape(longWall, new CANNON.Vec3(0, h / 2, -(d / 2 + t / 2)));
    body.addShape(sideWall, new CANNON.Vec3(w / 2 + t / 2, h / 2, 0));
    body.addShape(sideWall, new CANNON.Vec3(-(w / 2 + t / 2), h / 2, 0));
    return body;
  }

  private placeAtSpawn(block: SimBlock, lift: number) {
    const { def, body } = block;
    body.position.set(def.spawn[0], def.spawn[1] + lift, def.spawn[2]);
    body.quaternion.setFromAxisAngle(Y_AXIS, def.yaw ?? 0);
    body.velocity.setZero();
    body.angularVelocity.setZero();
    body.force.setZero();
    body.torque.setZero();
    body.wakeUp();
  }

  // ───────────────────────── 그리퍼 ─────────────────────────

  get gripperPose(): Readonly<GripperPose> {
    return this.pose;
  }

  /** 그리퍼를 속도 없이 즉시 이동 (리셋용) */
  teleportGripper(pose: GripperPose) {
    this.pose = { ...pose };
    this.computeGripperTargets(pose, this.halfGap);
    const bodies = [this.palm, this.fingerL, this.fingerR];
    const targets = [this.tmpPalm, this.tmpL, this.tmpR];
    for (let i = 0; i < 3; i++) {
      bodies[i].position.copy(targets[i]);
      bodies[i].quaternion.setFromAxisAngle(Y_AXIS, pose.yaw);
      bodies[i].velocity.setZero();
      bodies[i].angularVelocity.setZero();
    }
  }

  private computeGripperTargets(pose: GripperPose, halfGap: number) {
    const s = Math.sin(pose.yaw);
    const c = Math.cos(pose.yaw);
    const off = halfGap + GRIPPER.fingerThickness / 2;
    this.tmpPalm.set(pose.x, pose.y + PALM_CENTER_Y, pose.z);
    // 그리퍼 로컬 X(개폐축)의 월드 방향 = (cos yaw, 0, -sin yaw)
    this.tmpL.set(pose.x - c * off, pose.y + FINGER_CENTER_Y, pose.z + s * off);
    this.tmpR.set(pose.x + c * off, pose.y + FINGER_CENTER_Y, pose.z - s * off);
  }

  /** 그리퍼 개폐 명령. OPEN→CLOSE 순간에 감지 영역 안의 블록을 파지하고, CLOSE→OPEN 순간에 즉시 놓는다. */
  setClosed(closed: boolean) {
    if (closed === this.closed) return;
    this.closed = closed;
    if (closed) {
      const candidate = this.findGraspCandidate();
      if (candidate) this.attach(candidate);
    } else if (this.held) {
      this.release();
    }
  }

  /** 핑거 사이 Trigger Bounding Box 안에 중심이 들어온 블록 중 TCP 에 가장 가까운 것 */
  findGraspCandidate(): SimBlock | null {
    const { x, y, z, yaw } = this.pose;
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    const trig = GRIPPER.trigger;
    const halfX = Math.min(trig.halfX, this.halfGap);
    let best: SimBlock | null = null;
    let bestD = Infinity;
    for (const block of this.blocks) {
      if (this.held?.block === block) continue;
      const p = block.body.position;
      const dx = p.x - x;
      const dy = p.y - y;
      const dz = p.z - z;
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      if (Math.abs(lx) > halfX || Math.abs(lz) > trig.halfZ) continue;
      if (dy < trig.yMin || dy > trig.yMax) continue;
      const d = lx * lx + dy * dy + lz * lz;
      if (d < bestD) {
        bestD = d;
        best = block;
      }
    }
    return best;
  }

  private attach(block: SimBlock) {
    const body = block.body;
    this.releasing = this.releasing.filter((r) => r.block !== block);
    body.wakeUp();
    body.allowSleep = false;
    body.collisionFilterGroup = GROUP_HELD;
    body.collisionFilterMask = MASK_HELD;

    const constraint = new CANNON.LockConstraint(this.palm, body, {
      maxForce: GRIPPER.lockMaxForce,
    });
    constraint.collideConnected = false;
    this.world.addConstraint(constraint);

    const p = body.position;
    const dx = p.x - this.pose.x;
    const dz = p.z - this.pose.z;
    const offsetX = dx * Math.cos(this.pose.yaw) - dz * Math.sin(this.pose.yaw);
    this.held = {
      block,
      constraint,
      pivotX0: constraint.pivotA.x,
      offsetX,
      t: 0,
      halfExtent: this.extentAlongClosingAxis(block),
    };
  }

  private release() {
    if (!this.held) return;
    const { block, constraint, halfExtent } = this.held;
    this.world.removeConstraint(constraint);
    block.body.allowSleep = true;
    block.body.wakeUp();
    // 핑거가 블록 폭보다 충분히 벌어진 뒤에 그리퍼와의 충돌을 복구한다 (끼임 반발 방지)
    this.releasing.push({ block, halfExtent, t: 0 });
    this.held = null;
  }

  private restoreCollision(block: SimBlock) {
    block.body.collisionFilterGroup = GROUP_BLOCK;
    block.body.collisionFilterMask = MASK_BLOCK;
  }

  /** 그리퍼 개폐축 방향으로 블록이 차지하는 반폭 — 핑거가 블록 표면에서 멈추는 위치 */
  private extentAlongClosingAxis(block: SimBlock): number {
    const ax = Math.cos(this.pose.yaw);
    const az = -Math.sin(this.pose.yaw);
    const q = block.body.quaternion;
    const v = this.tmpV;
    const proj = (lx: number, ly: number, lz: number) => {
      q.vmult(v.set(lx, ly, lz), v);
      return v.x * ax + v.z * az;
    };
    const [sx, sy, sz] = block.def.size;
    if (block.def.shape === 'box') {
      return (
        (Math.abs(proj(1, 0, 0)) * sx) / 2 +
        (Math.abs(proj(0, 1, 0)) * sy) / 2 +
        (Math.abs(proj(0, 0, 1)) * sz) / 2
      );
    }
    const along = Math.abs(proj(0, 1, 0));
    return (along * sy) / 2 + (sx / 2) * Math.sqrt(Math.max(0, 1 - along * along));
  }

  // ───────────────────────── 표면 충돌 회피 (레이캐스트) ─────────────────────────

  /**
   * 그리퍼가 (x, z, yaw) 에 있을 때 핑거 끝단/팜 하단이 아래 표면을 누르지 않는 최소 TCP 높이.
   * Kinematic 그리퍼가 블록을 바닥으로 짓눌러 물리 해가 발산하는 것을 원천 차단한다.
   */
  minTcpHeight(x: number, z: number, yaw: number, currentY: number): number {
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    let need = -Infinity;

    const sample = (lx: number, lz: number, bottom: number) => {
      const wx = x + c * lx + s * lz;
      const wz = z - s * lx + c * lz;
      this.rayFrom.set(wx, currentY + bottom + 0.05, wz);
      this.rayTo.set(wx, -0.5, wz);
      this.rayResult.reset();
      const hit = this.world.raycastClosest(
        this.rayFrom,
        this.rayTo,
        { collisionFilterMask: MASK_RAY, skipBackfaces: true },
        this.rayResult,
      );
      if (hit) {
        const required = this.rayResult.hitPointWorld.y - bottom + SURFACE_CLEARANCE;
        if (required > need) need = required;
      }
    };

    const tip = -GRIPPER.tipBelowTcp;
    const inner = this.halfGap + 0.004;
    const outer = this.halfGap + GRIPPER.fingerThickness - 0.004;
    const fz = GRIPPER.fingerDepth / 2 - 0.015;
    for (const side of [-1, 1]) {
      for (const lz of [-fz, 0, fz]) {
        sample(side * inner, lz, tip);
        sample(side * outer, lz, tip);
      }
    }
    const palmBottom = GRIPPER.palmBottomAboveTcp;
    const pz = GRIPPER.palmDepth / 2 - 0.02;
    const span = Math.max(0, this.halfGap - 0.03);
    for (const k of [-1, -0.5, 0, 0.5, 1]) {
      sample(k * span, -pz, palmBottom);
      sample(k * span, pz, palmBottom);
    }
    return need;
  }

  /** TCP 바로 아래 표면 지점 (낙하 지점 인디케이터용). 작업대 밖이면 null */
  dropPoint(out: { x: number; y: number; z: number }): boolean {
    const { x, y, z } = this.pose;
    this.rayFrom.set(x, y - GRIPPER.tipBelowTcp + 0.01, z);
    this.rayTo.set(x, -0.5, z);
    this.rayResult.reset();
    const hit = this.world.raycastClosest(
      this.rayFrom,
      this.rayTo,
      { collisionFilterMask: MASK_RAY, skipBackfaces: true },
      this.rayResult,
    );
    if (!hit) return false;
    out.x = x;
    out.y = this.rayResult.hitPointWorld.y;
    out.z = z;
    return true;
  }

  // ───────────────────────── 스텝 ─────────────────────────

  /**
   * dt 만큼 시뮬레이션 진행. 그리퍼는 현재 포즈에서 goal 까지 서브스텝마다 보간된 속도로 이동한다.
   */
  step(dt: number, goal: GripperPose) {
    const n = Math.max(1, Math.ceil(dt / PHYSICS.maxSubStep - 1e-6));
    const h = dt / n;
    const start = this.pose;
    const dyaw = wrapAngle(goal.yaw - start.yaw);
    const sub: GripperPose = { x: 0, y: 0, z: 0, yaw: 0 };
    let prevYaw = start.yaw;

    this.keepNearbyAwake(goal);

    for (let i = 1; i <= n; i++) {
      const a = i / n;
      sub.x = start.x + (goal.x - start.x) * a;
      sub.y = start.y + (goal.y - start.y) * a;
      sub.z = start.z + (goal.z - start.z) * a;
      sub.yaw = start.yaw + dyaw * a;

      this.updateFingers(h);
      this.updateHeld(h);

      this.computeGripperTargets(sub, this.halfGap);
      const yawRate = (sub.yaw - prevYaw) / h;
      this.drive(this.palm, this.tmpPalm, yawRate, h);
      this.drive(this.fingerL, this.tmpL, yawRate, h);
      this.drive(this.fingerR, this.tmpR, yawRate, h);

      this.world.step(h);

      // 적분 오차 제거: 목표 포즈로 스냅
      this.snap(this.palm, this.tmpPalm, sub.yaw);
      this.snap(this.fingerL, this.tmpL, sub.yaw);
      this.snap(this.fingerR, this.tmpR, sub.yaw);
      prevYaw = sub.yaw;

      this.scanFingerContacts(sub.yaw);
    }

    this.pose = { x: goal.x, y: goal.y, z: goal.z, yaw: goal.yaw };
    this.postStep();
  }

  private drive(body: CANNON.Body, target: CANNON.Vec3, yawRate: number, h: number) {
    body.velocity.set(
      (target.x - body.position.x) / h,
      (target.y - body.position.y) / h,
      (target.z - body.position.z) / h,
    );
    body.angularVelocity.set(0, yawRate, 0);
  }

  private snap(body: CANNON.Body, target: CANNON.Vec3, yaw: number) {
    body.position.copy(target);
    body.quaternion.setFromAxisAngle(Y_AXIS, yaw);
  }

  private updateFingers(h: number) {
    let targetGap: number;
    if (this.held) targetGap = Math.min(GRIPPER.openHalfGap, this.held.halfExtent + 0.004);
    else if (this.closed) targetGap = GRIPPER.closedHalfGap;
    else targetGap = GRIPPER.openHalfGap;

    const maxStep = GRIPPER.fingerSpeed * h;
    if (targetGap < this.halfGap) {
      // 닫히는 중 — 파지하지 않은 블록에 닿으면 그 자리에서 멈춘다 (블록을 찌그러뜨리지 않음)
      if (!this.held && this.fingerBlocked) return;
      this.halfGap = Math.max(targetGap, this.halfGap - maxStep);
    } else {
      this.halfGap = Math.min(targetGap, this.halfGap + maxStep);
    }
  }

  private updateHeld(h: number) {
    const held = this.held;
    if (held && held.t < CENTERING_TIME) {
      held.t = Math.min(CENTERING_TIME, held.t + h);
      const k = held.t / CENTERING_TIME;
      const e = k * k * (3 - 2 * k);
      held.constraint.pivotA.x = held.pivotX0 - held.offsetX * e;
    }
    if (this.releasing.length > 0) {
      this.releasing = this.releasing.filter((r) => {
        r.t += h;
        if (this.halfGap >= r.halfExtent + 0.03 || r.t > 0.3) {
          this.restoreCollision(r.block);
          return false;
        }
        return true;
      });
    }
  }

  /** 핑거 안쪽 면이 블록에 닿아 있는지 검사 → 닫힘 동작 정지 판단에 사용 */
  private scanFingerContacts(yaw: number) {
    this.fingerBlocked = false;
    const ax = Math.cos(yaw);
    const az = -Math.sin(yaw);
    const innerFace = GRIPPER.fingerThickness / 2 - 0.01;
    for (const c of this.world.contacts) {
      let finger: CANNON.Body | null = null;
      let r: CANNON.Vec3 | null = null;
      if (c.bi === this.fingerL || c.bi === this.fingerR) {
        finger = c.bi;
        r = c.ri;
      } else if (c.bj === this.fingerL || c.bj === this.fingerR) {
        finger = c.bj;
        r = c.rj;
      }
      if (!finger || !r) continue;
      // 접촉점의 개폐축 방향 오프셋: L 핑거는 +쪽, R 핑거는 -쪽이 안쪽 면
      const along = r.x * ax + r.z * az;
      const inward = finger === this.fingerL ? along : -along;
      if (inward >= innerFace) {
        this.fingerBlocked = true;
        return;
      }
    }
  }

  private keepNearbyAwake(goal: GripperPose) {
    for (const block of this.blocks) {
      if (this.held?.block === block) continue;
      const p = block.body.position;
      const near = Math.hypot(p.x - goal.x, p.z - goal.z) < WAKE_RADIUS;
      if (near) {
        block.body.allowSleep = false;
        if (block.body.sleepState !== CANNON.Body.AWAKE) block.body.wakeUp();
      } else {
        block.body.allowSleep = true;
      }
    }
  }

  private postStep() {
    for (const block of this.blocks) {
      const body = block.body;
      const p = body.position;

      // EC-04: 작업대 밖으로 추락 / 반경 초과 / 수치 발산 → 초기 스폰 위치로 리스폰
      const lost =
        !Number.isFinite(p.x + p.y + p.z) ||
        p.y < PHYSICS.respawnBelowY ||
        Math.hypot(p.x, p.z) > PHYSICS.respawnRadius;
      if (lost) {
        this.respawn(block);
        continue;
      }

      const v = body.velocity;
      const speed = v.length();
      if (speed > PHYSICS.maxLinearSpeed) v.scale(PHYSICS.maxLinearSpeed / speed, v);
      const w = body.angularVelocity;
      const spin = w.length();
      if (spin > PHYSICS.maxAngularSpeed) w.scale(PHYSICS.maxAngularSpeed / spin, w);
    }
  }

  private respawn(block: SimBlock) {
    if (this.held?.block === block) {
      this.world.removeConstraint(this.held.constraint);
      this.held = null;
    }
    this.releasing = this.releasing.filter((r) => r.block !== block);
    this.restoreCollision(block);
    block.body.allowSleep = true;
    this.placeAtSpawn(block, 0.3);
    this.onRespawn?.(block);
  }

  // ───────────────────────── 조회 ─────────────────────────

  snapshot(): BlockSnapshot[] {
    return this.blocks.map((b) => ({
      id: b.def.id,
      tag: b.def.tag,
      size: b.def.size,
      x: b.body.position.x,
      y: b.body.position.y,
      z: b.body.position.z,
      speed: b.body.velocity.length(),
      angularSpeed: b.body.angularVelocity.length(),
      held: this.held?.block === b,
    }));
  }
}
