// 클리핑 마스크로 칠한 글자 + 효과(기울임·그림자 등) → 고도몰도 이미지로 (2026-11-30, 2611_HUAWEI 「올플래시 패키지 특별전」) — yarn test
// 효과 없이 클리핑만 된 글자는 지금처럼 실제 글자 + background-clip:text (2026-11-23 결정 유지)
import { describe, expect, it } from 'vitest';
import { clipFxReason, generateMarkup, keepMap } from '../src/lib/codegen';
import type { GenerateMeta, LayerInfo, Plan, PsdSummary, TextInfo } from '../shared/types';

const text = (id: number, s: string, y: number, extra: Partial<TextInfo> = {}): TextInfo =>
  ({ id, path: 'g', text: s, lines: [s], b: [80, y, 780, y + 70], font: 'Pretendard-Bold', size: 60, lineHeight: 70, weight: 700, color: '000000', ls: 0, align: 'center', shape: 'point', baseline: y + 60, lineTop: y, anchorX: 430, ...extra }) as TextInfo;
const layer = (id: number, kind: LayerInfo['kind'], y: number, clip = false): LayerInfo => ({ id, name: `l${id}`, path: 'g', kind, b: [80, y, 780, y + 70], ...(clip ? { clip: true } : {}) });

// 1: 클리핑 + 기울임 + 그림자 (HUAWEI 제목과 같은 효과) / 3: 클리핑만
const fxTitle = text(1, '올플래시 패키지 특별전', 100, { italic: true, fx: ['dropShadow'], shadows: [{ x: 2, y: 3, blur: 4, color: 'rgba(0,0,0,0.3)' }] });
const plainClip = text(3, '한정 특가', 300);
const summary = {
  fileName: 'c.psd', width: 860, height: 500, dpi: 72, hiddenCount: 0, fonts: [], warnings: [],
  layers: [layer(1, 'text', 100), layer(2, 'pixel', 100, true), layer(3, 'text', 300), layer(4, 'pixel', 300, true)],
  texts: [fxTitle, plainClip],
} as unknown as PsdSummary;
const plan = { prefix: 'dp-c', sections: [{ id: 's00', name: '특별전', y0: 0, y1: 500 }], images: [], engine: 'code', photos: [], keepInImage: [], headings: { '1': 2 } } as unknown as Plan;
const meta: GenerateMeta = { productName: 'c', channel: 'itket', slug: 'c', rev: '20261130', publicRoot: 'https://example.com/data/detail', date: '2026-11-30' };

describe('클리핑 글자 + 효과 → 이미지', () => {
  it('효과가 더 걸린 클리핑 글자만 이미지로 남긴다', () => {
    const m = keepMap(summary, plan);
    expect(m.get(1)).toMatch(/기울임·그림자/);
    expect(m.has(3)).toBe(false);
  });
  it('색만 바꾸는 오버레이는 효과로 치지 않는다', () => {
    expect(clipFxReason(text(5, 'x', 0, { fx: ['colorOverlay', 'gradientOverlay'] }))).toBeNull();
    expect(clipFxReason(text(5, 'x', 0, { fx: ['bevel'] }))).toMatch(/경사/);
  });
  it('제목이면 <h2><img alt="원문"></h2>, 효과 없는 클리핑 글자는 실제 글자 + background-clip', () => {
    const html = generateMarkup(meta, summary, plan).sections[0].html;
    expect(html).toMatch(/<h2[^>]*>\s*<img[^>]*alt="올플래시 패키지 특별전"/);
    expect(html).not.toMatch(/>올플래시 패키지 특별전</);
    expect(html).toMatch(/background-clip:text[^>]*>한정 특가</);
  });
  it('오픈마켓은 예전처럼 클리핑 글자 모두 이미지', () => {
    const m = keepMap(summary, plan, true);
    expect(m.has(1) && m.has(3)).toBe(true);
  });
});
