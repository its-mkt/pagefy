// 글자 상자 안 공백 자리 아이콘 (2026-11-30, HUAWEI 문의처 「김성건 이사 ✉ | sgkim@itket.com 📞 | 070…」) — yarn test
import { describe, expect, it } from 'vitest';
import { inlineIconCandidates } from '../src/lib/psd/icons';
import { generateMarkup } from '../src/lib/codegen';
import type { GenerateMeta, LayerInfo, Plan, PsdSummary, TextInfo } from '../shared/types';

const host: TextInfo = {
  id: 1948, path: 't', text: '아이티스정보통신(주) | IT 인프라\n담당자 | 김성건 이사           | sgkim@itket.com       | 070-5066-4868',
  lines: ['아이티스정보통신(주) | IT 인프라', '담당자 | 김성건 이사           | sgkim@itket.com       | 070-5066-4868'],
  b: [369, 2536, 928, 2588], font: 'Pretendard-Regular', size: 19, lineHeight: 26, weight: 400, color: 'ffffff', ls: 0, align: 'left', shape: 'point',
  baseline: 2552, lineTop: 2536, anchorX: 369,
} as TextInfo;
const phone = { ...host, id: 1950, text: '📞', lines: ['📞'], b: [746, 2566, 761, 2582], font: 'NotoColorEmoji-SVG', size: 13, bakeHint: '이미지로 굽는 폰트' } as TextInfo;
const mail: LayerInfo = { id: 1952, name: '벡터 스마트 오브젝트', path: '', kind: 'smartObject', b: [546, 2568, 563, 2581], src: '벡터 스마트 오브젝트.ai' };

describe('공백 자리 아이콘 찾기', () => {
  const c = inlineIconCandidates([mail], [host, phone]);
  it('✉ 는 둘째 줄 첫 공백 칸, 📞 는 둘째 공백 칸', () => {
    const line = host.text.split('\n')[1];
    const runs = [...line.matchAll(/ {2,}/g)].map((m) => m.index);
    const m = c.find((x) => x.ids?.[0] === 1952)!;
    const p = c.find((x) => x.textId === 1950)!;
    expect([m.line, m.at]).toEqual([1, runs[0]]);
    expect([p.line, p.at]).toEqual([1, runs[1]]);
    expect(p.alt).toBe('전화');
    expect(m.ext).toBe('png');
    expect(m.alt).toBe('메일'); // 이름은 「벡터 스마트 오브젝트」 — 바로 뒤 글자가 이메일
  });
  it('공백 칸이 없는 글자나 상자 밖 레이어는 아니다', () => {
    expect(inlineIconCandidates([{ ...mail, b: [10, 10, 30, 30] }], [host])).toEqual([]);
    expect(inlineIconCandidates([mail], [{ ...host, text: host.text.replace(/ {2,}/g, ' ') }])).toEqual([]);
  });
});

describe('codegen: 공백 칸 안에 <img> 를 넣는다', () => {
  const meta: GenerateMeta = { productName: 'h', channel: 'itket' as GenerateMeta['channel'], slug: 'h', rev: '20261130', publicRoot: 'https://example.com/data/detail', date: '2026-11-30', target: 'board', boardMode: 'text' } as GenerateMeta;
  const plan = { prefix: 'dp-h', sections: [{ id: 's00', name: '문의처', y0: 2500, y1: 2638 }], images: [], engine: 'code', photos: [], keepInImage: [], headings: {} } as unknown as Plan;
  const make = (prefix?: number) => {
    const inl = inlineIconCandidates([mail], [host, phone]).map((ic) => ({ ...ic, prefix }));
    const summary = { fileName: 'h.psd', width: 975, height: 2638, dpi: 72, layers: [mail], texts: [host, phone], hiddenCount: 0, fonts: [], warnings: [], inlineIcons: inl } as unknown as PsdSummary;
    return generateMarkup(meta, { ...summary, height: 2638 }, { ...plan, sections: [{ id: 's00', name: '문의처', y0: 0, y1: 2638 }] } as Plan);
  };
  it('앞 글자 폭을 쟀으면 글자 줄 안에 아이콘 <img alt> 를 넣고, 배경에 덧그리지 않는다', () => {
    const out = make(150);
    const html = out.sections[0].html;
    expect(html).toMatch(/김성건 이사<span style="display:inline-block[^"]*"><img [^>]*alt="메일"/);
    expect(html).toMatch(/<img [^>]*alt="전화"/);
    const icos = out.bundle.plan.images.filter((i) => i.kind === 'ico');
    expect(icos).toHaveLength(2);
    const bg = out.bundle.plan.images.find((i) => i.kind === 'bg')!;
    expect(bg.patches ?? []).not.toContainEqual(expect.arrayContaining([746]));
  });
  it('앞 글자 폭을 못 쟀으면 넣지 않고 배경에 되살린다 (빠지지 않게)', () => {
    const out = make(undefined);
    expect(out.sections[0].html).not.toContain('display:inline-block;width');
    expect(out.bundle.plan.images.filter((i) => i.kind === 'ico')).toHaveLength(0);
    const bg = out.bundle.plan.images.find((i) => i.kind === 'bg')!;
    expect(bg.patches).toContainEqual([546, 2568, 563, 2581]);
  });
});
