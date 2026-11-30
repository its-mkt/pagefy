// 오픈마켓 복사용 인라인 style 정리 — 모양은 같고 에디터가 안 바꾸는 값으로 (2026-11-30) — yarn test
// (태그·플랫폼 처리 marketSafeHtml 은 DOMParser 가 필요해 화면에서 확인)
import { describe, expect, it } from 'vitest';
import { safeStyle } from '../src/lib/marketSafe';

describe('safeStyle', () => {
  it('pt → px, rgb → #코드, text-decoration-line → text-decoration', () => {
    expect(safeStyle('font-size: 12pt; color: rgb(255, 0, 16); text-decoration-line: underline;')).toBe('font-size:16px;color:#ff0010;text-decoration:underline');
  });
  it('글꼴 이름 큰따옴표 → 작은따옴표', () => {
    expect(safeStyle('font-family: "Noto Sans KR", sans-serif')).toBe("font-family:'Noto Sans KR', sans-serif");
  });
  it('반투명 rgba 와 url() 속 글자는 그대로', () => {
    expect(safeStyle('color:rgba(0,0,0,0.5);background:url("https://x.com/a-12pt.png")')).toBe('color:rgba(0,0,0,0.5);background:url("https://x.com/a-12pt.png")');
  });
  it('rgba 불투명(1)·공백 문법도 #코드로', () => {
    expect(safeStyle('color:rgba(0, 128, 255, 1)')).toBe('color:#0080ff');
    expect(safeStyle('color:rgb(0 128 255)')).toBe('color:#0080ff');
  });
  it('바꿀 게 없으면 원래 글자 그대로 (만든 결과를 다시 쓰지 않음)', () => {
    const s = 'display:block; width:100%;height:auto';
    expect(safeStyle(s)).toBe(s);
  });
});
