// 수정 요청에 붙인 사진 (2026-11-30) — 줄일 크기·요청 검사·Claude 에 가는 메시지 — yarn test
import { describe, expect, it } from 'vitest';
import { fitSize } from '../src/lib/revisionImages';
import { validatePlan } from '../core/validate';
import { buildPlanMessages } from '../core/prompt';
import { REVISION_IMAGE_MAX, REVISION_IMAGE_MAX_B64, type PlanRequest } from '../shared/types';

const base = {
  meta: { productName: 'x', channel: 'itket', slug: 'x', rev: '20261130', publicRoot: 'https://example.com/data/detail', date: '2026-11-30' },
  summary: { fileName: 'x.psd', width: 860, height: 1000, dpi: 72, layers: [], texts: [], hiddenCount: 0, fonts: [], warnings: [] },
  tiles: [{ y0: 0, y1: 1000, data: 'AAAA' }],
} as unknown as PlanRequest;
const withImgs = (images: { data: string; name?: string }[]): PlanRequest => ({ ...base, revision: { previous: '<plan>{}</plan>', feedback: '여기 고쳐 줘', images } });

describe('붙인 사진 줄이기', () => {
  it('긴 변이 1568 을 넘으면 비율대로 줄이고, 작으면 그대로', () => {
    expect(fitSize(3136, 1000)).toEqual({ w: 1568, h: 500 });
    expect(fitSize(800, 2000)).toEqual({ w: 627, h: 1568 });
    expect(fitSize(640, 480)).toEqual({ w: 640, h: 480 });
  });
});

describe('요청 검사', () => {
  it('사진이 없거나 한도 안이면 통과', () => {
    expect(validatePlan(base)).toBeNull();
    expect(validatePlan(withImgs([{ data: 'BBBB', name: 'a.png' }]))).toBeNull();
  });
  it('장수·용량을 넘거나 빈 사진이면 거절', () => {
    expect(validatePlan(withImgs(Array.from({ length: REVISION_IMAGE_MAX + 1 }, () => ({ data: 'B' }))))).toMatch(/장까지/);
    expect(validatePlan(withImgs([{ data: 'B'.repeat(REVISION_IMAGE_MAX_B64 + 1) }]))).toMatch(/너무 큽니다/);
    expect(validatePlan(withImgs([{ data: '' }]))).toMatch(/장까지/);
  });
});

describe('Claude 에 가는 수정 요청 메시지', () => {
  it('사진이 없으면 예전처럼 글 한 줄', () => {
    const m = buildPlanMessages({ ...base, revision: { previous: 'p', feedback: '여기 고쳐 줘' } });
    expect(typeof m[m.length - 1].content).toBe('string');
  });
  it('사진이 있으면 설명 → 사진(번호·이름) → 수정 요청 순서로 넣는다', () => {
    const m = buildPlanMessages(withImgs([{ data: 'IMG1', name: '미리보기.png' }, { data: 'IMG2' }]));
    const last = m[m.length - 1].content as { type: string; text?: string; source?: { data: string; media_type: string } }[];
    expect(Array.isArray(last)).toBe(true);
    expect(last[0].text).toMatch(/PSD 타일이 아니라/);
    const imgs = last.filter((b) => b.type === 'image');
    expect(imgs.map((b) => b.source!.data)).toEqual(['IMG1', 'IMG2']);
    expect(imgs.every((b) => b.source!.media_type === 'image/jpeg')).toBe(true);
    expect(last.some((b) => b.text?.includes('첨부 사진 1/2 (미리보기.png)'))).toBe(true);
    expect(last[last.length - 1].text).toMatch(/^수정 요청:\n여기 고쳐 줘/);
  });
});
