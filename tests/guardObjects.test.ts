// 아이콘·사진 누락 막기 (2026-11-30) — 글자 뺀 배경이 그림을 다르게 그렸는지 · 배경·사진 이미지가 문서를 빈틈없이 덮는지 — yarn test
import { describe, expect, it } from 'vitest';
import { damagedObjects, guardHint, objectDiffers, type GuardObject } from '../src/lib/psd/hybrid';
import { coverageGaps } from '../src/lib/codegen';

const W = 40;
const H = 40;
/** 단색 RGBA */
const solid = (v: number) => {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) d.set([v, v, v, 255], i * 4);
  return d;
};
/** 글자 모양 = 가운데 10×10 */
const shape = () => {
  const m = new Uint8Array(W * H);
  for (let y = 15; y < 25; y++) for (let x = 15; x < 25; x++) m[y * W + x] = 1;
  return m;
};
const none = () => new Uint8Array(W * H);
const icon: GuardObject = { id: 7, name: '메일 아이콘', b: [10, 10, 30, 30] };

describe('글자 뺀 배경이 망가뜨리는 그림', () => {
  it('브라우저 합성이 아이콘을 원본과 다르게 그렸으면 잡는다', () => {
    const a = solid(200);
    const b = solid(200);
    for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) b.set([60, 60, 60], (y * W + x) * 4); // 아이콘 자리 색이 다름
    expect(damagedObjects(a, b, shape(), none(), W, H, 0, 0, [icon]).map((o) => o.id)).toEqual([7]);
  });
  it('같게 그렸으면 그대로 둔다', () => expect(damagedObjects(solid(200), solid(202), shape(), none(), W, H, 0, 0, [icon])).toEqual([]));
  it('글자 모양이 닿지 않는 그림은 보지 않는다', () => {
    const b = solid(0);
    expect(damagedObjects(solid(200), b, shape(), none(), W, H, 0, 0, [{ id: 8, name: '먼 사진', b: [0, 0, 8, 8] }])).toEqual([]);
  });
  it('다른 글자 픽셀(skip)은 세지 않는다', () => {
    const b = solid(200);
    for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) b.set([60, 60, 60], (y * W + x) * 4);
    expect(damagedObjects(solid(200), b, shape(), none(), W, H, 0, 0, [icon], 6, () => true)).toEqual([]);
  });
  it('글자 픽셀(exclude)은 비교하지 않고, 다 빠지면 모양 바깥 고리에서 잰다', () => {
    const b = solid(200);
    for (let y = 15; y < 25; y++) for (let x = 15; x < 25; x++) b.set([60, 60, 60], (y * W + x) * 4); // 모양 안만 다름
    expect(damagedObjects(solid(200), b, shape(), shape(), W, H, 0, 0, [icon])).toEqual([]);
    expect(damagedObjects(solid(200), b, shape(), none(), W, H, 0, 0, [icon]).map((o) => o.id)).toEqual([7]);
  });
  it('글자 둘레에 잴 곳이 없으면 그림 전체 비교(whole)로 판단', () => {
    const all = new Uint8Array(W * H).fill(1);
    expect(damagedObjects(solid(200), solid(0), shape(), all, W, H, 0, 0, [icon], 6, () => true, () => true).map((o) => o.id)).toEqual([7]);
    expect(damagedObjects(solid(200), solid(0), shape(), all, W, H, 0, 0, [icon], 6, () => true, () => false)).toEqual([]);
  });
  it('그림 전체 비교: 일정한 밝기 차이는 보정하고, 모양이 다르면 잡는다', () => {
    expect(objectDiffers(solid(200), solid(150), W * H, () => false)).toBe(false);
    const b = solid(200);
    for (let i = 0; i < W * H / 2; i++) b.set([0, 0, 0], i * 4);
    expect(objectDiffers(solid(200), b, W * H, () => false)).toBe(true);
    expect(objectDiffers(solid(200), b, W * H, () => true)).toBe(false);
  });
  it('이유 문구에 레이어 이름·번호', () => expect(guardHint([icon])).toContain('메일 아이콘 #7'));
});

describe('배경·사진 이미지가 문서 전체를 덮는지', () => {
  const im = (kind: string, y0: number, y1: number, x0 = 0, x1 = 100) => ({ kind, x0, y0, x1, y1 });
  it('빈틈없으면 빈 목록', () => expect(coverageGaps([im('bg', 0, 500), im('img', 500, 800), im('bg', 800, 1000)], 100, 1000)).toEqual([]));
  it('사이·끝 빈틈을 찾는다', () => expect(coverageGaps([im('bg', 0, 400), im('bg', 500, 900)], 100, 1000)).toEqual([[400, 500], [900, 1000]]));
  it('글자 이미지·폭이 모자란 이미지는 덮은 것으로 치지 않는다', () => expect(coverageGaps([im('bg', 0, 400), im('txt', 400, 1000), im('img', 400, 1000, 0, 50)], 100, 1000)).toEqual([[400, 1000]]));
});
