// 재검증에서 반복되던 오류 막기 (2026-11-30, 2611_HUAWEI 재검증 결과) — yarn test
//  - 이미지에 남긴 제목 → <h2 id><img alt="원문"></h2> (그 다음 글자가 대신 h2 가 되지 않게)
//  - 계획에 h2 가 없는 섹션: 연락처 같은 긴 문단은 h2 로 올리지 않고 섹션 이름 aria-label
//  - 이미지로 뺄 글자의 여백이 옆 HTML 글자에 닿아도 alt 를 잃지 않음, 기호뿐인 아이콘은 경고하지 않음
//  - 사진 띠 경계가 이미지로 남길 글자를 가로지르면 띠를 글자 밖으로 당김
import { describe, expect, it } from 'vitest';
import { fitPhoto, generateMarkup, headingLike } from '../src/lib/codegen';
import { symbolOnly } from '../src/lib/html';
import type { GenerateMeta, Plan, PsdSummary, TextInfo } from '../shared/types';

const text = (id: number, s: string, b: [number, number, number, number], size: number, extra: Partial<TextInfo> = {}): TextInfo =>
  ({ id, path: `t${id}`, text: s, lines: s.split('\n'), b, font: 'Pretendard-Regular', size, lineHeight: size * 1.3, weight: 400, color: '000000', ls: 0, align: 'left', shape: 'point', baseline: b[3], lineTop: b[1], anchorX: b[0], ...extra }) as TextInfo;

// 제목은 이미지로 구울 글자(웹폰트 없음 등), 바로 아래 「프로모션 기간」은 HTML 글자 — 제목 여백(효과 폭)이 닿는 거리
const title = text(1, '올플래시 패키지 특별전', [80, 100, 780, 170], 80, { bakeHint: '웹폰트 표에 없는 폰트', fx: ['stroke'] });
const period = text(2, '프로모션 기간', [220, 190, 370, 215], 26);
const contact = text(3, '아이티스정보통신(주) | IT 인프라, 보안 전문 파트너\n영업· 구매 부문 담당 김담당 이사\n전화 02-000-0000', [300, 500, 840, 590], 19);
const phone = text(4, '📞', [700, 570, 715, 586], 13, { bakeHint: '이미지로 굽는 폰트' });
const summary = { fileName: 'hk.psd', width: 860, height: 800, dpi: 72, layers: [], texts: [title, period, contact, phone], hiddenCount: 0, fonts: [], warnings: [] } as unknown as PsdSummary;
const plan = { prefix: 'dp-hk', sections: [{ id: 's00', name: '프로모션 소개', y0: 0, y1: 400 }, { id: 's01', name: '문의처', y0: 400, y1: 800 }], images: [], engine: 'code', photos: [], keepInImage: [], headings: { '1': 2 } } as unknown as Plan;
const meta: GenerateMeta = { productName: 'hk', channel: 'itket' as GenerateMeta['channel'], slug: 'hk', rev: '20261130', publicRoot: 'https://example.com/data/detail', date: '2026-11-30' };

describe('이미지 제목·h2 대체·alt 잃음 방지', () => {
  const out = generateMarkup(meta, summary, plan);
  const [s00, s01] = out.sections.map((s) => s.html);

  it('문서 첫 <img> 는 지연 로딩하지 않는다 (배경 안 이미지 글자라도)', () => {
    const first = /<img\b[^>]*>/.exec(s00)![0];
    expect(first).toContain('loading="eager"');
    expect(first).not.toContain('loading="lazy"');
  });

  it('오픈마켓: 대제목 띠가 없는 섹션은 섹션 이름으로 묶는다', () => {
    const om = generateMarkup({ ...meta, channel: 'openmarket' as GenerateMeta['channel'], market: 'coupang' }, summary, { ...plan, headings: {} } as Plan);
    expect(om.sections[1].html).toMatch(/^<div class="dp-hk-s01"( aria-label="문의처")?>/);
    for (const s of om.sections) expect(/<h2/.test(s.html) || /aria-label=/.test(s.html.split('\n')[0])).toBe(true);
  });

  it('오픈마켓: CSS 함수·변수·겹치기 없이 px·% 인라인만, 최상위는 폭·가운데만', () => {
    const om = generateMarkup({ ...meta, channel: 'openmarket' as GenerateMeta['channel'], market: 'coupang' }, summary, plan);
    const all = om.sections.map((s) => s.html).join('\n') + (om.bundle.plan.wrapperStyle ?? '');
    expect(all).not.toMatch(/calc\(|var\(|min\(|cqw|--u|position:absolute|font-family/);
    expect(om.warnings.find((w) => /규칙 확인/.test(w.message))?.level).toBe('ok');
  });

  it('이미지에 남긴 제목은 h2 로 감싸고 섹션과 연결한다', () => {
    expect(s00).toContain('aria-labelledby="dp-hk-s00"');
    expect(s00).toMatch(/<h2 id="dp-hk-s00"[^>]*><img [^>]*alt="올플래시 패키지 특별전"/);
    expect(s00).not.toMatch(/<h2[^>]*>프로모션 기간<\/h2>/);
  });

  it('제목 모양 글자가 없는 섹션은 h2 없이 섹션 이름으로 묶는다', () => {
    expect(s01).toContain('aria-label="문의처"');
    expect(s01).not.toContain('<h2');
    expect(out.warnings.map((w) => w.message).join('\n')).not.toContain('h2 로 했습니다');
  });

  it('여백이 옆 글자에 닿아도 alt 를 잃지 않고, 기호 아이콘은 경고하지 않는다', () => {
    expect(out.warnings.map((w) => w.message).join('\n')).not.toMatch(/alt 가 없/);
  });

  it('한 줄 가짜 기울임은 HTML 글자 + skewX(-10deg), 기준선 축', () => {
    const it1 = text(9, '23.9%', [100, 300, 260, 340], 42, { italic: true });
    const sm = { ...summary, texts: [it1] } as PsdSummary;
    const out2 = generateMarkup(meta, sm, { ...plan, headings: {} } as Plan);
    const html = out2.sections.map((s) => s.html).join('\n');
    // 섹션에 글자가 이것뿐이라 대체 h2 가 된다 — 태그와 상관없이 글자 + 기울임이 나오는지
    expect(html).toMatch(/<(p|h2)\b[^>]*transform:skewX\(-10deg\);transform-origin:0 calc\([\d.]+ \* var\(--u\)\)[^>]*>23\.9%<\/\1>/);
    expect(out2.kept.map((k) => k.id)).not.toContain(9);
  });

  it('headingLike·symbolOnly', () => {
    expect(headingLike(period)).toBe(true);
    expect(headingLike(contact)).toBe(false);
    expect(symbolOnly('📞')).toBe(true);
    expect(symbolOnly(' × ')).toBe(true);
    expect(symbolOnly('1')).toBe(false);
    expect(symbolOnly('A+')).toBe(false);
  });

  it('사진 띠 경계가 이미지 글자를 가로지르면 글자 밖으로 당긴다', () => {
    const sec = { y0: 0, y1: 400 };
    expect(fitPhoto({ y0: 0, y1: 140 }, [title], sec)).toEqual({ y0: 0, y1: 100 }); // 아래 끝이 글자 위로
    expect(fitPhoto({ y0: 130, y1: 400 }, [title], sec)).toEqual({ y0: 170, y1: 400 }); // 위 끝이 글자 아래로
    expect(fitPhoto({ y0: 95, y1: 110 }, [title], sec)).toEqual({ y0: 95, y1: 170 }); // 당기면 띠가 없어지면 글자를 품는다
  });
});
