// 재검증 화면 대조 (2026-11-30) — 구간 나누기 · 요청 검증 · 프롬프트 이미지 · 응답의 visual → 「PSD 레이어 대응」 — yarn test
import { describe, expect, it } from 'vitest';
import { shotRanges } from '../src/lib/renderShot';
import { MAX_REVIEW_SHOTS, validateReview } from '../core/validate';
import { buildReviewMessages } from '../core/prompt';
import { parseReviewOutput } from '../src/lib/review';
import { readingOrder } from '../src/lib/codegen';
import type { GenerateMeta, ReviewRequest, TextInfo } from '../shared/types';

const meta: GenerateMeta = { productName: 'v', channel: 'itket' as GenerateMeta['channel'], slug: 'v', rev: '20261130', publicRoot: 'https://example.com/data/detail', date: '2026-11-30' };
const req = (shots?: ReviewRequest['shots']): ReviewRequest => ({ meta, doc: { fileName: 'v.psd', width: 860, height: 3000 }, markup: '<h2>제목</h2>', texts: [], images: [], codeFindings: [], ...(shots ? { shots } : {}) });

describe('화면 대조 구간', () => {
  it('섹션 경계를 따르고 한 구간이 너무 길면 나눈다', () => {
    const r = shotRanges(5000, [0, 800, 1500, 4600], 1500);
    expect(r[0][0]).toBe(0);
    expect(r[r.length - 1][1]).toBe(5000);
    for (let i = 1; i < r.length; i++) expect(r[i][0]).toBe(r[i - 1][1]); // 빈틈·겹침 없음
    for (const [a, b] of r) expect(b - a).toBeLessThanOrEqual(1500);
    expect(r.some(([a]) => a === 1500)).toBe(true); // 섹션 경계에서 자름
  });

  it('아주 긴 문서도 최대 장수를 넘지 않는다', () => {
    const r = shotRanges(80000, [], 1500);
    expect(r.length).toBeLessThanOrEqual(MAX_REVIEW_SHOTS);
    expect(r[r.length - 1][1]).toBe(80000);
  });
});

describe('재검증 요청·프롬프트', () => {
  it('이미지 장수·형식을 검사한다', () => {
    expect(validateReview(req([{ y0: 0, y1: 100, image: 'AAAA' }]))).toBeNull();
    expect(validateReview(req(Array.from({ length: MAX_REVIEW_SHOTS + 1 }, () => ({ y0: 0, y1: 1, image: 'A' }))))).toMatch(/너무 많/);
    expect(validateReview(req([{ y0: 0, y1: 1, image: '' }]))).toMatch(/형식/);
  });

  it('이미지가 있으면 화면 블록과 visual 관점이 들어가고, 없으면 안 들어간다', () => {
    const withShots = JSON.stringify(buildReviewMessages(req([{ y0: 0, y1: 1500, image: 'AAAA' }])));
    expect(withShots).toContain('"type":"image"');
    expect(withShots).toContain('visual_task');
    const without = JSON.stringify(buildReviewMessages(req()));
    expect(without).not.toContain('"type":"image"');
    expect(without).not.toContain('visual_task');
  });

  it('응답의 visual 은 「PSD 레이어 대응」 아래 「화면 대조」로 붙는다', () => {
    const r = parseReviewOutput('<review>{"summary":"s","passes":[{"key":"visual","findings":[{"level":"error","message":"제목이 띠 밖으로 넘침","where":"화면 2"}]}],"falsePositives":[]}</review>');
    expect(r.passes.layers[0].message).toBe('화면 대조: 제목이 띠 밖으로 넘침');
    expect(r.passes.layers[0].level).toBe('error');
  });
});

describe('읽는 순서 (오픈마켓 띠 alt)', () => {
  const t = (id: number, text: string, b: [number, number, number, number]) => ({ id, text, b }) as unknown as TextInfo;
  const fb = (p: TextInfo, q: TextInfo) => p.b[1] - q.b[1] || p.b[0] - q.b[0];
  it('카드 칸이 나란하면 칸마다 제목→설명 (넓은 제목은 먼저)', () => {
    const ts = [t(1, '섹션 제목', [100, 0, 760, 40]), t(2, '카드1', [100, 100, 300, 130]), t(3, '카드2', [500, 100, 700, 130]), t(4, '설명1', [100, 140, 300, 200]), t(5, '설명2', [500, 140, 700, 200])];
    expect(readingOrder(ts, fb).map((x) => x.text)).toEqual(['섹션 제목', '카드1', '설명1', '카드2', '설명2']);
  });
  it('칸 구조가 아니면 원래 순서', () => {
    const ts = [t(1, '가', [100, 0, 700, 30]), t(2, '나', [100, 40, 700, 70]), t(3, '다', [100, 80, 700, 110])];
    expect(readingOrder(ts, fb).map((x) => x.text)).toEqual(['가', '나', '다']);
  });
});
