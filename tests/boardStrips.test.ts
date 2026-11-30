// 게시판 글 = 이미지 띠 방식, 글자 묶음마다 잘게 (사용자 결정 2026-11-30) — yarn test
import { describe, expect, it } from 'vitest';
import { generateMarkup, keepMap, sectionStrips } from '../src/lib/codegen';
import { assembleHtml } from '../src/lib/assemble';
import type { GenerateMeta, Plan, PsdSummary, TextInfo } from '../shared/types';

const text = (id: number, s: string, b: [number, number, number, number], size: number): TextInfo =>
  ({ id, path: `t${id}`, text: s, lines: s.split('\n'), b, font: 'Pretendard-Regular', size, lineHeight: size * 1.3, weight: 400, color: '000000', ls: 0, align: 'left', shape: 'point', baseline: b[3], lineTop: b[1], anchorX: b[0] }) as TextInfo;

// 제목 → 설명 → (빈 줄) → 가격 묶음 → (빈 줄) → 문의처
const title = text(1, '올플래시 패키지 특별전', [80, 100, 780, 170], 60);
const desc = text(2, 'HPE 서버와 올플래시 스토리지를 한 번에', [80, 190, 700, 215], 24);
const price = text(3, 'Dorado 10TB\n58,700,000원', [80, 420, 400, 480], 26);
const contact = text(4, '문의 02-785-1511', [80, 700, 400, 724], 19);
const sec = { y0: 0, y1: 900 };

describe('글자 묶음마다 자르기 (fine)', () => {
  it('제목만 자르던 것보다 잘게 — 빈 줄마다 띠가 나뉘고 띠마다 그 글자만 alt', () => {
    const all = [title, desc, price, contact];
    const coarse = sectionStrips(sec, all, all, { '1': 2 }).strips;
    const fine = sectionStrips(sec, all, all, { '1': 2 }, 3000, true).strips;
    expect(fine.length).toBeGreaterThan(coarse.length);
    expect(fine.find((s) => s.alt.includes('58,700,000원'))!.alt).not.toContain('문의');
    expect(fine.find((s) => s.alt.includes('문의'))!.alt).not.toContain('Dorado');
    expect(fine.find((s) => s.alt.includes('올플래시'))!.level).toBe(2);
  });
  it('나란한 칸을 가로지르는 줄에서는 자르지 않는다', () => {
    const left = text(5, '왼쪽 칸 제목\n설명 한 줄\n설명 두 줄', [80, 100, 400, 260], 20);
    const right = text(6, '오른쪽 칸', [500, 100, 800, 130], 20);
    const right2 = text(7, '오른쪽 칸 설명', [500, 200, 800, 225], 20);
    const all = [left, right, right2];
    const cuts = sectionStrips(sec, all, all, {}, 3000, true).strips.map((s) => s.y0);
    expect(cuts.some((y) => y > 100 && y < 260)).toBe(false);
  });
});

describe('게시판 글 출력', () => {
  const summary = { fileName: 'b.psd', width: 975, height: 900, dpi: 72, layers: [], texts: [title, desc, price, contact], hiddenCount: 0, fonts: [], warnings: [] } as unknown as PsdSummary;
  const plan = { prefix: 'dp-b', sections: [{ id: 's00', name: '특별전', y0: 0, y1: 900 }], images: [], engine: 'code', photos: [], keepInImage: [], headings: { '1': 2 } } as unknown as Plan;
  const meta: GenerateMeta = { productName: 'b', channel: 'itket', slug: 'b', rev: '20261130', publicRoot: 'https://example.com/data/detail', date: '2026-11-30', target: 'board', board: 'event' } as GenerateMeta;
  const gen = generateMarkup(meta, summary, plan);
  const html = gen.sections[0].html;
  it('글자는 HTML 로 내지 않고 이미지 띠 + alt, 제목 띠는 <h2>', () => {
    expect(html).not.toContain('<p');
    expect(html).toMatch(/<h2[^>]*><img [^>]*alt="올플래시 패키지 특별전/);
    expect(html).toContain('alt="문의 02-785-1511"');
    expect(gen.bundle.plan.images.every((i) => i.kind === 'bg' && i.source === 'composite')).toBe(true);
  });
  it('모든 글자가 「이미지에 남긴 글자」 (대조·겹침 검사에서 빠짐)', () => expect(keepMap(summary, plan, false, true).size).toBe(4));
  it('복사 HTML 에 <style> 없음 (게시판 규칙 7-2-2)', () => {
    const doc = assembleHtml(meta, gen.bundle, gen.sections, summary);
    const copy = doc.split('여기부터 복사')[1];
    expect(copy).not.toMatch(/<style[\s>]/);
  });
  it('글자 방식을 고르면 예전처럼 HTML 글자', () => {
    const t = generateMarkup({ ...meta, boardMode: 'text' }, summary, plan);
    expect(t.sections[0].html).toContain('문의 02-785-1511</p>');
  });
});

describe('내용 덩어리 (Fury 메모리 부분, 2026-11-30 사용자 예시)', () => {
  const T = (id: number, s: string, b: [number, number, number, number], size: number, lead: number) => ({ ...text(id, s, b, size), lineHeight: lead }) as TextInfo;
  const para = T(8151, 'CPU에서 GPU로 데이터를 복사하는\n불필요한 대기 시간을 제거해\n거대 언어모델(LLM) 파인튜닝 및 추론 효율을 극대화합니다.', [89, 5779, 721, 5871], 27, 38);
  const n1 = T(8158, '496GB', [96, 5958, 270, 6002], 59.5, 90);
  const n2 = T(8162, '252GB', [347, 5958, 512, 6002], 59.5, 90);
  const n3 = T(8164, '748GB', [566, 5990, 760, 6041], 70, 100);
  const l1 = T(8160, 'CPU Memory\nLPDDR5X', [107, 6022, 257, 6072], 25.5, 33);
  const l2 = T(8161, 'GPU Memory\nHBM3e', [353, 6022, 504, 6072], 25.5, 33);
  const all = [para, n1, n2, n3, l1, l2];
  const strips = sectionStrips({ y0: 5700, y1: 6200 }, all, all, {}, 3000, true).strips.filter((s) => s.alt);
  it('설명 문단과 수치 묶음은 나뉘고, 숫자와 그 아래 설명은 한 덩어리', () => {
    expect(strips).toHaveLength(2);
    expect(strips[0].alt).toMatch(/^CPU에서 GPU로/);
    expect(strips[0].alt).not.toContain('496GB');
    expect(strips[1].alt).toContain('496GB');
    expect(strips[1].alt).toContain('CPU Memory LPDDR5X');
  });
  it('alt 가 120자를 넘으면 그 띠 안 빈 줄에서 한 번 더 나눈다', () => {
    const long = (id: number, y: number) => T(id, '가'.repeat(70), [80, y, 800, y + 24], 20, 26);
    const ts = [long(1, 100), long(2, 132)]; // 간격 8px — 덩어리 기준으로는 한 덩어리지만 alt 가 140자
    const ss = sectionStrips({ y0: 0, y1: 400 }, ts, ts, {}, 3000, true).strips.filter((s) => s.alt);
    expect(ss).toHaveLength(2);
  });
});
