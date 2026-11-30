// 편집 칸 되돌리기·다시 실행 기록 (2026-11-30 사용자: 변경점 되돌리기 말고 직전·직후로)
// 브라우저 기본 Ctrl+Z 는 정렬(직접 칠함)·글자 크기(7 단계로 칠한 뒤 바꿈)를 모르고, Editor·HTML 탭을 오가면 끊긴다
// → 편집 칸이 알려 주는 HTML 을 기록에 쌓고, 되돌리면 그 HTML 로 편집 칸을 다시 그린다 (jump 를 편집 칸 key 에 넣어 새로 만든다)
import { useCallback, useEffect, useRef, useState } from 'react';

/** 이 시간 안에 이어진 고침(타이핑)은 한 단계로 묶는다 */
const MERGE_MS = 800;
const MAX = 100;

export interface EditHistory {
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  /** 다음 고침을 새 단계로 시작 (도구 단추를 누를 때 — 앞의 타이핑과 묶이지 않게) */
  cut: () => void;
  /** 되돌리기·다시 실행 때마다 1씩 — 편집 칸 key 에 넣어 다시 그린다 */
  jump: number;
}

/**
 * value = 지금 편집 중인 HTML, onChange = 그 값을 바꾸는 함수 (되돌릴 때 부른다).
 * resetKey 가 바뀌면 기록을 비우고 지금 값에서 다시 시작한다 (다른 작업을 불러옴·원래 결과로 되돌림 등)
 */
export function useEditHistory(value: string, onChange: (v: string) => void, resetKey?: unknown): EditHistory {
  const st = useRef({ stack: [value], i: 0, last: 0, skip: null as string | null });
  const [, force] = useState(0);
  const [jump, setJump] = useState(0);
  // 비우기를 값 기록보다 먼저 — 같은 렌더에서 값도 바뀌었으면 그 값이 새 출발점이 된다
  useEffect(() => {
    st.current = { stack: [value], i: 0, last: 0, skip: null };
    force((n) => n + 1);
  }, [resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const s = st.current;
    if (s.skip !== null && value === s.skip) {
      s.skip = null;
      return;
    }
    s.skip = null;
    if (value === s.stack[s.i]) return;
    const now = Date.now();
    s.stack = s.stack.slice(0, s.i + 1); // 되돌린 뒤 새로 고치면 다시 실행 기록은 버린다
    if (s.i > 0 && now - s.last < MERGE_MS) s.stack[s.i] = value;
    else {
      s.stack.push(value);
      if (s.stack.length > MAX) s.stack.shift();
      s.i = s.stack.length - 1;
    }
    s.last = now;
    force((n) => n + 1);
  }, [value]);
  const go = useCallback(
    (d: -1 | 1) => {
      const s = st.current;
      const i = s.i + d;
      if (i < 0 || i >= s.stack.length) return;
      s.i = i;
      s.last = 0;
      s.skip = s.stack[i];
      onChange(s.stack[i]);
      setJump((n) => n + 1);
      force((n) => n + 1);
    },
    [onChange],
  );
  const s = st.current;
  return {
    canUndo: s.i > 0,
    canRedo: s.i < s.stack.length - 1,
    undo: () => go(-1),
    redo: () => go(1),
    cut: () => {
      st.current.last = 0;
    },
    jump,
  };
}

/** Ctrl+Z / Ctrl+Y·Ctrl+Shift+Z (맥은 ⌘) — 맞으면 기본 동작을 막고 true */
export function historyKey(e: KeyboardEvent | React.KeyboardEvent, h: Pick<EditHistory, 'undo' | 'redo'>): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) h.undo();
  else if (k === 'y' || (k === 'z' && e.shiftKey)) h.redo();
  else return false;
  e.preventDefault();
  return true;
}
