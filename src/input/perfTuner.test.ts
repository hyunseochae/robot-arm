import { describe, expect, it } from 'vitest';
import { PerfTuner, type TunerAction } from './perfTuner';

/** 같은 추론 시간을 계속 넣어 다음 설정 변경(또는 settled)까지 진행 */
function feed(tuner: PerfTuner, ms: number): TunerAction | null {
  for (let i = 0; i < 200; i++) {
    const before = tuner.phase;
    const action = tuner.push(ms);
    if (action || tuner.phase !== before) return action;
  }
  return null;
}

describe('PerfTuner', () => {
  it('충분히 빠르면 두 손 · GPU 설정을 유지한다', () => {
    const t = new PerfTuner({ delegate: 'GPU', numHands: 2 });
    expect(feed(t, 12)).toBeNull();
    expect(t.phase).toBe('settled');
    expect(t.config).toEqual({ delegate: 'GPU', numHands: 2 });
  });

  it('느리면 먼저 한 손 추적으로 낮춘다', () => {
    const t = new PerfTuner({ delegate: 'GPU', numHands: 2 });
    const a = feed(t, 48);
    expect(a).toEqual({ delegates: ['GPU', 'CPU'], numHands: 1 });
    t.applied('GPU');
    expect(feed(t, 22)).toBeNull();
    expect(t.phase).toBe('settled');
    expect(t.config).toEqual({ delegate: 'GPU', numHands: 1 });
  });

  it('한 손으로도 느리면 CPU 추론을 시험하고, 더 빠르면 유지한다', () => {
    const t = new PerfTuner({ delegate: 'GPU', numHands: 2 });
    feed(t, 80);
    t.applied('GPU');
    const toCpu = feed(t, 70);
    expect(toCpu).toEqual({ delegates: ['CPU', 'GPU'], numHands: 1 });
    t.applied('CPU');
    expect(feed(t, 28)).toBeNull();
    expect(t.phase).toBe('settled');
    expect(t.config.delegate).toBe('CPU');
  });

  it('CPU 가 더 빠르지 않으면 GPU 로 되돌린다', () => {
    const t = new PerfTuner({ delegate: 'GPU', numHands: 2 });
    feed(t, 80);
    t.applied('GPU');
    feed(t, 40);
    t.applied('CPU');
    const back = feed(t, 39);
    expect(back).toEqual({ delegates: ['GPU', 'CPU'], numHands: 1 });
    expect(t.phase).toBe('settled');
  });

  it('고정(locked) 상태에서는 설정을 바꾸지 않는다', () => {
    const t = new PerfTuner({ delegate: 'CPU', numHands: 2 }, true);
    expect(feed(t, 200)).toBeNull();
    expect(t.config).toEqual({ delegate: 'CPU', numHands: 2 });
  });

  it('랜드마커 생성 직후의 워밍업 프레임은 측정에서 제외한다', () => {
    const t = new PerfTuner({ delegate: 'GPU', numHands: 2 });
    for (let i = 0; i < 6; i++) expect(t.push(2000)).toBeNull();
    expect(feed(t, 10)).toBeNull();
    expect(t.config.numHands).toBe(2);
  });
});
