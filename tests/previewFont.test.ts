// 고도몰 게시판 미리보기 글꼴 (2026-11-30) — 「복사 전에 수정」 칸의 도구용 <style data-pf-tool> 때문에 Pretendard 가 빠지지 않게 — yarn test
import { describe, expect, it } from 'vitest';
import { EDITORS, previewDoc } from '../src/lib/editorSim';
import { PRETENDARD_CSS_URL } from '../src/lib/fontLock';

const godo = EDITORS.find((e) => e.group === '고도몰')!;
const om = EDITORS.find((e) => e.group === '오픈마켓')!;
const board = '<div class="dp-x" style="font-family:\'Pretendard\',sans-serif"><p>담당자 | 김성건 이사</p></div>';

describe('게시판 글 미리보기는 스킨처럼 Pretendard 를 불러 둔다', () => {
  it('인라인 게시판 글', () => expect(previewDoc(board, godo, { mobile: false, marks: false })).toContain(PRETENDARD_CSS_URL));
  it('편집 칸 도구용 <style data-pf-tool> 이 붙어도 불러 둔다', () => {
    const doc = previewDoc(`<style data-pf-tool>[data-pf-edit]{caret-color:#3e63dd}</style><div data-pf-edit>${board}</div>`, godo, { mobile: false, marks: false });
    expect(doc).toContain(PRETENDARD_CSS_URL);
  });
  it('결과에 자기 <style> 이 있으면(상세 글 — @import 로 직접 부름) 스킨 흉내는 넣지 않는다', () => {
    expect(previewDoc(`<style>.dp-x{}</style>${board}`, godo, { mobile: false, marks: false })).not.toContain(PRETENDARD_CSS_URL);
  });
  it('오픈마켓은 넣지 않는다', () => expect(previewDoc(board, om, { mobile: false, marks: false })).not.toContain(PRETENDARD_CSS_URL));
});
