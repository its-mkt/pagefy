// 변환 이력 재검증에서 반복된 지적을 코드로 막은 것 (2026-11-30) — yarn test
// ① 한 줄에 나란한 항목·값(가격표)은 <p> 하나에 칸으로 ② 장식 기호(×)는 배경에 남김 ③ alt 소프트 줄바꿈 띄어쓰기 ④ 한글 파일 이름은 로마자
import { describe, expect, it } from 'vitest';
import { altOf, decorSymbol, generateMarkup, keepMap, romanize, txtSlug } from '../src/lib/codegen';
import type { GenerateMeta, Plan, PsdSummary, TextInfo } from '../shared/types';

const text = (id: number, s: string, x: number, y: number, w = 200): TextInfo =>
  ({ id, path: `t${id}`, text: s, lines: [s], b: [x, y, x + w, y + 30], font: 'Pretendard-Regular', size: 24, lineHeight: 31, weight: 400, color: '000000', ls: 0, align: 'left', shape: 'point', baseline: y + 24, lineTop: y, anchorX: x }) as TextInfo;

const meta: GenerateMeta = { productName: 'Dell PowerEdge R470', channel: 'itket' as GenerateMeta['channel'], slug: 'rep', rev: '20261130', publicRoot: 'https://example.com/data/detail', date: '2026-11-30' };
const plan = { prefix: 'rp', sections: [{ id: 's00', name: '가격', y0: 0, y1: 600 }], images: [], engine: 'code', photos: [], keepInImage: [], headings: {} } as unknown as Plan;

describe('변환 이력 반복 지적', () => {
  it('한 줄에 나란한 항목·값은 <p class="…-row"> 하나에 <span> 칸으로 묶는다', () => {
    const texts = [text(9, '올플래시 패키지 가격', 100, 60), text(1, 'Dorado 10TB', 100, 200), text(2, '58,700,000원', 500, 200), text(3, '아래 안내 문장', 100, 400)];
    const summary = { fileName: 'p.psd', width: 860, height: 600, dpi: 72, layers: [], texts, hiddenCount: 0, fonts: [], warnings: [] } as unknown as PsdSummary;
    const html = generateMarkup(meta, summary, plan).sections.map((s) => s.html).join('\n');
    const row = /<p class="dp-[a-z-]+-row"[^>]*>([\s\S]*?)<\/p>\s*\n/.exec(html)?.[1] ?? '';
    expect(row).toContain('Dorado 10TB');
    expect(row).toContain('58,700,000원');
    expect(row).toMatch(/<span[^>]*>Dorado 10TB<\/span>/);
    // 한 칸만 있는 줄은 그대로 div 줄
    expect(html).toMatch(/<div class="dp-[a-z-]+-row"[^>]*>\s*<p[^>]*>아래 안내 문장<\/p>/);
  });

  it('h2 와 본문이 한 줄에 나란해도 h2 의 id 가 남아 섹션 aria-labelledby 가 이어진다 (줄 묶기에서 빠지지 않음)', () => {
    const texts = [text(1, '24시간 콜센터', 100, 200), text(2, '언제든 문의하세요', 500, 200)];
    const summary = { fileName: 'p.psd', width: 860, height: 600, dpi: 72, layers: [], texts, hiddenCount: 0, fonts: [], warnings: [] } as unknown as PsdSummary;
    const html = generateMarkup(meta, summary, { ...plan, headings: { '1': 2 } } as unknown as Plan).sections.map((s) => s.html).join('\n');
    const label = /aria-labelledby="([^"]+)"/.exec(html)?.[1];
    expect(label).toBeTruthy();
    expect(html).toContain(`<h2 id="${label}"`);
    expect(html).not.toMatch(/<p class="[^"]*-row"/);
  });

  it('글자 없는 장식 기호는 배경에 남기고, 이어 읽히는 기호(~ + %)는 글자로 둔다', () => {
    expect(decorSymbol('×')).toBe(true);
    expect(decorSymbol(' ★ ')).toBe(true);
    expect(decorSymbol('📞')).toBe(true);
    expect(decorSymbol('~')).toBe(false);
    expect(decorSymbol('+')).toBe(false);
    expect(decorSymbol('×2')).toBe(false);
    const texts = [text(1, '프로모션 기간', 100, 100), text(2, '×', 400, 100, 30), text(3, '2026. 12. 1', 500, 100)];
    const summary = { fileName: 'p.psd', width: 860, height: 600, dpi: 72, layers: [], texts, hiddenCount: 0, fonts: [], warnings: [] } as unknown as PsdSummary;
    expect(keepMap(summary, plan).has(2)).toBe(true);
    const html = generateMarkup(meta, summary, plan).sections.map((s) => s.html).join('\n');
    expect(html).not.toContain('>×<');
    expect(html).not.toContain('alt="×"');
  });

  it('alt 는 소프트 줄바꿈(\\u0003)도 띄어쓰기로', () => {
    expect(altOf('환경을\u0003고려한')).toBe('환경을 고려한');
    expect(altOf(' a\r\nb ')).toBe('a b');
  });

  it('한글 글자의 이미지 파일 이름은 로마자 (text 대신)', () => {
    expect(romanize('프로모션 기간')).toBe('peuromosyeon gigan');
    // 단순 변환 (ㄹㄹ 동화 등 발음 규칙은 하지 않음)
    expect(txtSlug('올플래시 패키지 특별전')).toBe('olpeulraesi-paekiji-teuk');
    expect(txtSlug('×')).toBe('text');
  });
});
