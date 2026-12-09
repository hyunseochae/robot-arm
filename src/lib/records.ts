// 로컬 리더보드 (FR-03): 스테이지별 상위 기록을 localStorage 에 저장한다.
import type { ControlMode } from '../sim/simulation';
import type { Grade, StageId } from '../sim/stages';

const KEY = 'handtwin.records.v1';
const MAX_ENTRIES = 5;

export interface RecordEntry {
  time: number;
  grade: Grade;
  mode: ControlMode;
  /** ISO 날짜 문자열 */
  date: string;
}

export type Records = Partial<Record<StageId, RecordEntry[]>>;

const isEntry = (v: unknown): v is RecordEntry => {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.time === 'number' &&
    Number.isFinite(e.time) &&
    (e.grade === 'S' || e.grade === 'A' || e.grade === 'B') &&
    (e.mode === 'webcam' || e.mode === 'keyboard') &&
    typeof e.date === 'string'
  );
};

export function loadRecords(): Records {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Records = {};
    for (const id of ['stage1', 'stage2', 'stage3'] as const) {
      const list = (parsed as Record<string, unknown>)[id];
      if (Array.isArray(list)) {
        out[id] = list
          .filter(isEntry)
          .sort((a, b) => a.time - b.time)
          .slice(0, MAX_ENTRIES);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveRecords(records: Records) {
  try {
    localStorage.setItem(KEY, JSON.stringify(records));
  } catch {
    // 저장소를 쓸 수 없는 환경(시크릿 모드 등)에서는 세션 내 기록만 유지한다
  }
}

export function bestOf(records: Records, stageId: StageId): RecordEntry | undefined {
  return records[stageId]?.[0];
}

export interface AddRecordResult {
  records: Records;
  /** 이번 기록이 새 최고 기록인가 */
  isBest: boolean;
  /** 갱신 전 최고 기록 (없었으면 undefined) */
  previousBest?: number;
  /** 리더보드 순위 (1부터, 순위 밖이면 0) */
  rank: number;
}

export function addRecord(records: Records, stageId: StageId, entry: RecordEntry): AddRecordResult {
  const prev = records[stageId] ?? [];
  const previousBest = prev[0]?.time;
  const list = [...prev, entry].sort((a, b) => a.time - b.time).slice(0, MAX_ENTRIES);
  const next: Records = { ...records, [stageId]: list };
  saveRecords(next);
  return {
    records: next,
    isBest: previousBest === undefined || entry.time < previousBest,
    previousBest,
    rank: list.indexOf(entry) + 1,
  };
}

export function clearRecords(): Records {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 무시
  }
  return {};
}

/** 초 → "mm:ss.d" (0.1초 단위, 버림) */
export function formatTime(seconds: number): string {
  const tenths = Math.max(0, Math.floor(seconds * 10 + 1e-6));
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  const d = tenths % 10;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}
