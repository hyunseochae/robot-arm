// UI 상태 스토어. 시뮬레이션(sim)은 프레임마다 스스로 진행되고,
// HUD 는 syncFromSim() 으로 주기적으로 스냅샷만 받아 간다 (React 리렌더를 60Hz 에서 분리).
import { create } from 'zustand';
import { HAND } from './config';
import { handTracker, TrackerError, type TrackerStatus } from './input/handTracker';
import { addRecord, clearRecords, loadRecords, type Records } from './lib/records';
import { sim } from './sim';
import type { ClearResult, ControlMode, GripperState, MissionStatus } from './sim/simulation';
import type { StageId } from './sim/stages';

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'warn' | 'success';
}

export interface Telemetry {
  /** 관절 각도 (도) */
  yaw: number;
  shoulder: number;
  elbow: number;
  x: number;
  y: number;
  z: number;
  gripper: GripperState;
  limited: boolean;
}

export interface LastResult extends ClearResult {
  isBest: boolean;
  previousBest?: number;
  rank: number;
}

const SETTINGS_KEY = 'handtwin.settings.v1';

interface SavedSettings {
  smoothing: number;
  invertDepth: boolean;
  depthScaleRef: number;
  introSeen: boolean;
}

function loadSettings(): SavedSettings {
  const fallback: SavedSettings = {
    smoothing: HAND.smoothingDefault,
    invertDepth: false,
    depthScaleRef: HAND.depthScaleRef,
    introSeen: false,
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<SavedSettings>;
    const num = (v: unknown, lo: number, hi: number, d: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
    return {
      smoothing: num(p.smoothing, HAND.smoothingMin, HAND.smoothingMax, fallback.smoothing),
      invertDepth: p.invertDepth === true,
      depthScaleRef: num(p.depthScaleRef, 0.5, 12, fallback.depthScaleRef),
      introSeen: p.introSeen === true,
    };
  } catch {
    return fallback;
  }
}

const saved = loadSettings();
sim.smoothing = saved.smoothing;
sim.invertDepth = saved.invertDepth;
sim.depthScaleRef = saved.depthScaleRef;

function persistSettings(introSeen: boolean) {
  try {
    const data: SavedSettings = {
      smoothing: sim.smoothing,
      invertDepth: sim.invertDepth,
      depthScaleRef: sim.depthScaleRef,
      introSeen,
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(data));
  } catch {
    // 무시
  }
}

const RAD2DEG = 180 / Math.PI;

function readTelemetry(): Telemetry {
  return {
    yaw: sim.angles.theta1 * RAD2DEG,
    shoulder: sim.angles.theta2 * RAD2DEG,
    elbow: sim.angles.theta3 * RAD2DEG,
    x: sim.target.x,
    y: sim.target.y,
    z: sim.target.z,
    gripper: sim.gripperState,
    limited: sim.limited,
  };
}

interface AppState {
  stageId: StageId;
  controlMode: ControlMode;
  status: MissionStatus;
  elapsed: number;
  holdProgress: number;
  done: number;
  total: number;
  telemetry: Telemetry;
  layoutVersion: number;

  handStatus: TrackerStatus;
  smoothing: number;
  invertDepth: boolean;

  records: Records;
  lastResult: LastResult | null;
  toasts: Toast[];
  helpOpen: boolean;
  introSeen: boolean;
  recordsOpen: boolean;
  /** 증가할 때마다 3D 카메라 시점을 기본값으로 되돌린다 */
  viewResetNonce: number;

  selectStage: (id: StageId) => void;
  reset: () => void;
  setControlMode: (mode: ControlMode) => Promise<void>;
  setSmoothing: (value: number) => void;
  setInvertDepth: (value: boolean) => void;
  calibrateDepth: () => void;
  resetView: () => void;
  pushToast: (text: string, tone?: Toast['tone']) => void;
  dismissToast: (id: number) => void;
  setHelpOpen: (open: boolean) => void;
  setRecordsOpen: (open: boolean) => void;
  clearAllRecords: () => void;
  syncFromSim: () => void;
}

let toastSeq = 0;
let lastRespawnToast = 0;

export const useAppStore = create<AppState>((set, get) => ({
  stageId: sim.stageId,
  controlMode: sim.controlMode,
  status: sim.status,
  elapsed: 0,
  holdProgress: 0,
  done: 0,
  total: 0,
  telemetry: readTelemetry(),
  layoutVersion: sim.layoutVersion,

  handStatus: 'off',
  smoothing: saved.smoothing,
  invertDepth: saved.invertDepth,

  records: loadRecords(),
  lastResult: null,
  toasts: [],
  helpOpen: !saved.introSeen,
  introSeen: saved.introSeen,
  recordsOpen: false,
  viewResetNonce: 0,

  selectStage: (id) => {
    sim.loadStage(id);
    set({ lastResult: null });
    get().syncFromSim();
  },

  reset: () => {
    sim.reset();
    set({ lastResult: null });
    get().syncFromSim();
  },

  setControlMode: async (mode) => {
    if (mode === 'keyboard') {
      handTracker.stop();
      sim.setControlMode('keyboard');
      set({ controlMode: 'keyboard' });
      return;
    }
    if (get().controlMode === 'webcam' && handTracker.status !== 'off') return;

    sim.setControlMode('webcam');
    set({ controlMode: 'webcam' });
    try {
      const started = await handTracker.start();
      // 로딩 중에 사용자가 다시 키보드로 바꿨으면 아무것도 하지 않는다
      if (!started || get().controlMode !== 'webcam') return;
      sim.hand = handTracker.sample;
    } catch (err) {
      if (get().controlMode !== 'webcam') return;
      // EC-01: 앱을 멈추지 않고 키보드 폴백으로 자동 전환
      sim.setControlMode('keyboard');
      set({ controlMode: 'keyboard' });
      const reason = err instanceof TrackerError ? err.reason : 'camera';
      get().pushToast(
        reason === 'model'
          ? '핸드 트래킹 모델을 불러오지 못해 키보드 제어 모드로 자동 전환됩니다'
          : '웹캠을 사용할 수 없어 키보드 제어 모드로 자동 전환됩니다',
        'warn',
      );
      if (!(err instanceof TrackerError)) console.error(err);
    }
  },

  setSmoothing: (value) => {
    const v = Math.min(HAND.smoothingMax, Math.max(HAND.smoothingMin, value));
    sim.smoothing = v;
    set({ smoothing: v });
    persistSettings(get().introSeen);
  },

  setInvertDepth: (value) => {
    sim.invertDepth = value;
    set({ invertDepth: value });
    persistSettings(get().introSeen);
  },

  calibrateDepth: () => {
    if (sim.calibrateDepth()) {
      persistSettings(get().introSeen);
      get().pushToast('현재 손 위치를 작업 구역 깊이로 보정했습니다', 'success');
    } else {
      get().pushToast('손이 화면에 보일 때 다시 시도해 주세요', 'info');
    }
  },

  resetView: () => set((s) => ({ viewResetNonce: s.viewResetNonce + 1 })),

  pushToast: (text, tone = 'info') => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone }] }));
    window.setTimeout(() => get().dismissToast(id), 4500);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  setHelpOpen: (open) => {
    if (!open && !get().introSeen) {
      set({ helpOpen: false, introSeen: true });
      persistSettings(true);
      return;
    }
    set({ helpOpen: open });
  },

  setRecordsOpen: (open) => set({ recordsOpen: open }),

  clearAllRecords: () => set({ records: clearRecords() }),

  syncFromSim: () => {
    const s = get();
    const patch: Partial<AppState> = { telemetry: readTelemetry() };
    if (s.stageId !== sim.stageId) patch.stageId = sim.stageId;
    if (s.status !== sim.status) patch.status = sim.status;
    if (s.layoutVersion !== sim.layoutVersion) patch.layoutVersion = sim.layoutVersion;
    if (s.done !== sim.evaluation.done) patch.done = sim.evaluation.done;
    if (s.total !== sim.evaluation.total) patch.total = sim.evaluation.total;
    const elapsed = Math.floor(sim.elapsed * 10) / 10;
    if (s.elapsed !== elapsed) patch.elapsed = elapsed;
    const hold = Math.round(sim.holdProgress * 50) / 50;
    if (s.holdProgress !== hold) patch.holdProgress = hold;
    set(patch);
  },
}));

// ───────────────────────── 시뮬레이션/트래커 이벤트 연결 ─────────────────────────

sim.onCleared = (result) => {
  const state = useAppStore.getState();
  const { records, isBest, previousBest, rank } = addRecord(state.records, result.stageId, {
    time: result.time,
    grade: result.grade,
    mode: result.mode,
    date: new Date().toISOString(),
  });
  useAppStore.setState({ records, lastResult: { ...result, isBest, previousBest, rank } });
  state.syncFromSim();
};

sim.onFailed = () => {
  useAppStore.getState().syncFromSim();
};

sim.onRespawn = () => {
  const now = performance.now();
  if (now - lastRespawnToast < 2500) return;
  lastRespawnToast = now;
  useAppStore
    .getState()
    .pushToast('블록이 작업대 밖으로 떨어져 초기 위치로 리스폰되었습니다', 'info');
};

handTracker.onStatus = (status) => {
  useAppStore.setState({ handStatus: status });
};

handTracker.onStreamLost = () => {
  const state = useAppStore.getState();
  if (state.controlMode !== 'webcam') return;
  sim.setControlMode('keyboard');
  useAppStore.setState({ controlMode: 'keyboard' });
  state.pushToast('웹캠 연결이 끊어져 키보드 제어 모드로 자동 전환됩니다', 'warn');
};
