// FR-04 키보드 폴백 제어 + 전역 단축키.
// IME(한글 입력) 상태와 무관하게 동작하도록 물리 키 위치(event.code)로 판정한다.
import { useEffect } from 'react';
import { sim } from '../sim';
import { nextStage } from '../sim/stages';
import { useAppStore } from '../store';

const MOVE_KEYS: Record<string, keyof typeof sim.keys> = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'back',
  ArrowDown: 'back',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyQ: 'up',
  KeyE: 'down',
  ShiftLeft: 'slow',
  ShiftRight: 'slow',
};

function isTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement || target.isContentEditable) return true;
  return target instanceof HTMLInputElement && target.type !== 'range' && target.type !== 'checkbox';
}

function releaseAll() {
  for (const k of Object.keys(sim.keys) as Array<keyof typeof sim.keys>) sim.keys[k] = false;
}

export function useKeyboardControls() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextInput(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const store = useAppStore.getState();
      const modalOpen = store.helpOpen || store.recordsOpen;

      if (e.code === 'Escape') {
        if (store.helpOpen) store.setHelpOpen(false);
        if (store.recordsOpen) store.setRecordsOpen(false);
        return;
      }
      if (modalOpen) return;

      const move = MOVE_KEYS[e.code];
      if (move) {
        sim.keys[move] = true;
        if (e.code.startsWith('Arrow')) e.preventDefault();
        return;
      }

      switch (e.code) {
        case 'Space':
          // 포커스된 버튼이 Space 로 눌리는 것을 막는다
          e.preventDefault();
          if (!e.repeat && store.controlMode === 'keyboard') sim.toggleGripper();
          break;
        case 'KeyR':
          if (!e.repeat) store.reset();
          break;
        case 'KeyV':
          if (!e.repeat) store.resetView();
          break;
        case 'Enter': {
          if (e.repeat || store.status !== 'cleared') break;
          if (e.target instanceof HTMLButtonElement) break; // 버튼 자체의 Enter 동작에 맡긴다
          const next = nextStage(store.stageId);
          if (next) store.selectStage(next);
          break;
        }
        default:
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const move = MOVE_KEYS[e.code];
      if (move) sim.keys[move] = false;
      if (e.code !== 'Space' || isTextInput(e.target)) return;
      // 모달 안에서는 Space 로 버튼을 누를 수 있게 그대로 둔다
      const store = useAppStore.getState();
      if (!store.helpOpen && !store.recordsOpen) e.preventDefault();
    };

    const onVisibility = () => {
      if (document.hidden) releaseAll();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onVisibility);
      releaseAll();
    };
  }, []);
}
