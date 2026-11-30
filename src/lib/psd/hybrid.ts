// 「글자 뺀 배경」= PSD 원본 합성 + 텍스트 자리만 브라우저 합성 (2026-11-27)
// 예전에는 문서 전체를 브라우저가 다시 합성해서(renderDocument skipText) 글자와 상관없는 곳까지 조정 레이어·특수 효과·혼합 모드가
// 빠지거나 틀어졌다. 원본 합성(최대 호환성)은 Photoshop 이 그린 그대로라 정확하므로 기본으로 쓰고,
// 글자를 지워야 하는 텍스트 레이어 둘레(효과가 퍼진 만큼 포함)만 브라우저 합성 그림으로 덮는다.
// 덮은 자리 테두리에서 원본과 색이 많이 다르면(글자 밑에 브라우저가 못 그리는 효과가 있음) 경고한다.
import type { TextInfo } from '../../../shared/types';

export type Rect = [number, number, number, number];

/** 덮은 자리 가장자리를 원본과 섞는 폭 (px) — 경계선이 보이지 않게 */
export const FEATHER = 4;
/** 테두리 색 차이 경고 기준 (0~255 채널 평균 차이) */
export const RING_WARN = 10;

/** 텍스트 효과가 bounds 밖으로 퍼지는 거리 (그림자·광선·획) — 값을 못 읽은 효과는 글자 크기의 절반 */
export function fxSpread(t: TextInfo): number {
  const sh = Math.max(0, ...(t.shadows || []).map((s) => Math.max(Math.abs(s.x), Math.abs(s.y)) + s.blur * 1.5));
  const st = t.stroke ? t.stroke.size * (t.stroke.position === 'center' ? 0.5 : 1) : 0;
  const gl = t.glow ? t.glow.blur * 1.5 : 0;
  const unknown = (t.fx || []).some((f) => ['stroke', 'outerGlow', 'dropShadow'].includes(f) && !(f === 'stroke' ? t.stroke : f === 'outerGlow' ? t.glow : t.shadows?.length)) ? t.size * 0.5 : 0;
  return Math.max(sh, st, gl, unknown);
}

/**
 * 덮을 자리 = 텍스트 레이어 bounds + 여유(안티앨리어싱·효과 퍼짐). 문서 밖은 자른다. 빈 글자·크기 없는 레이어는 뺀다.
 * 이미지로 남길 글자도 덮는다 — 그 자리는 codegen 이 원본 합성에서 잘라 다시 얹으므로 결과는 같다
 */
export function patchRect(t: TextInfo, W: number, H: number): Rect | null {
  if (!t.text.trim() || t.b[2] <= t.b[0] || t.b[3] <= t.b[1]) return null;
  const pad = glyphPad(t);
  const r: Rect = [Math.max(0, Math.floor(t.b[0] - pad)), Math.max(0, Math.floor(t.b[1] - pad)), Math.min(W, Math.ceil(t.b[2] + pad)), Math.min(H, Math.ceil(t.b[3] + pad))];
  return r[2] > r[0] && r[3] > r[1] ? r : null;
}

export function patchRects(texts: TextInfo[], W: number, H: number): Rect[] {
  return texts.map((t) => patchRect(t, W, H)).filter((r): r is Rect => !!r);
}

const inside = (x: number, y: number, r: Rect) => x >= r[0] && x < r[2] && y >= r[1] && y < r[3];

/** 덮을 때 글자 픽셀에서 넓히는 거리 (patchRect 여유와 같음 — 안티앨리어싱·효과 퍼짐) */
export const glyphPad = (t: TextInfo) => Math.ceil(Math.max(3, t.size * 0.12) + fxSpread(t));

/** RGBA 의 알파가 기준을 넘는 픽셀 = 1 (글자 모양) */
export function alphaMask(rgba: Uint8ClampedArray, w: number, h: number, min = 16): Uint8Array {
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (rgba[i * 4 + 3] > min) m[i] = 1;
  return m;
}

/** 0/1 마스크를 r 만큼 네모로 넓힌다 (가로·세로 따로, 누적합으로 O(w·h)) */
export function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return m.slice();
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const acc = new Int32Array(Math.max(w, h) + 1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) acc[x + 1] = acc[x] + m[y * w + x];
    for (let x = 0; x < w; x++) if (acc[Math.min(w, x + r + 1)] - acc[Math.max(0, x - r)] > 0) tmp[y * w + x] = 1;
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) acc[y + 1] = acc[y] + tmp[y * w + x];
    for (let y = 0; y < h; y++) if (acc[Math.min(h, y + r + 1)] - acc[Math.max(0, y - r)] > 0) out[y * w + x] = 1;
  }
  return out;
}

/**
 * 덮은 모양(mask) 바로 바깥 band px 에서 원본(a)과 브라우저 합성(b)의 평균 색 차이 (0~255) — 덮은 경계가 보일지.
 * a·b·mask 는 같은 영역(폭 w). skip(x,y) 가 참인 픽셀(다른 글자 자리)은 뺀다
 */
export function maskRingDiff(a: Uint8ClampedArray, b: Uint8ClampedArray, mask: Uint8Array, w: number, h: number, band = 3, skip?: (x: number, y: number) => boolean): number {
  const ring = dilate(mask, w, h, band);
  let sum = 0;
  let n = 0;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const k = y * w + x;
      if (!ring[k] || mask[k] || skip?.(x, y)) continue;
      const i = k * 4;
      sum += (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3;
      n++;
    }
  }
  return n ? sum / n : 0;
}

/**
 * 덮은 모양 바로 바깥 band px 에서 「원본 − 브라우저 합성」 채널별 평균(delta)과, delta 로 보정한 뒤 남는 평균 차이(residual).
 * 브라우저가 바탕 판을 일정하게 어둡게·밝게 다시 그리는 경우(혼합 모드·효과 근사) delta 를 더하면 원본 색과 맞는다 (2026-11-30, HUAWEI 문의처)
 */
export function ringOffset(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  mask: Uint8Array,
  w: number,
  h: number,
  band = 3,
  skip?: (x: number, y: number) => boolean,
): { delta: [number, number, number]; residual: number } {
  const ring = dilate(mask, w, h, band);
  const ks: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x;
    if (ring[k] && !mask[k] && !skip?.(x, y)) ks.push(k);
  }
  if (!ks.length) return { delta: [0, 0, 0], residual: 0 };
  // 평균이 아니라 중앙값 — 고리에 아이콘(브라우저가 근사로 그린 메일 아이콘 등)·글자 그림자처럼 크게 다른 픽셀이 섞여도 바탕 판의 차이를 잡는다
  const med = (c: number) => {
    const v = ks.map((k) => a[k * 4 + c] - b[k * 4 + c]).sort((x, y) => x - y);
    return v[v.length >> 1];
  };
  const d: [number, number, number] = [med(0), med(1), med(2)];
  let res = 0;
  for (const k of ks) res += (Math.abs(a[k * 4] - b[k * 4] - d[0]) + Math.abs(a[k * 4 + 1] - b[k * 4 + 1] - d[1]) + Math.abs(a[k * 4 + 2] - b[k * 4 + 2] - d[2])) / 3;
  return { delta: d, residual: res / ks.length };
}

/** 글자 둘레에서 지켜야 할 그림 레이어 (아이콘·사진 — 문서 폭을 거의 다 덮는 바탕 판은 뺀다) */
export type GuardObject = { id: number; name: string; b: [number, number, number, number] };
/** 그림이 망가졌다고 보는 기준: 비교한 픽셀 중 채널 평균 차이가 DAMAGE_PX 를 넘는 비율·개수 */
export const DAMAGE_PX = 40;
export const DAMAGE_RATIO = 0.25;
export const DAMAGE_MIN = 12;

/**
 * 덮을 모양(shape) 이 닿는 그림 레이어 중, 브라우저 합성(b, 색 보정 뒤)이 원본(a)과 다르게 그린 것 (2026-11-30).
 * 잴 곳 = 덮을 모양 안에서 글자 픽셀(+효과 폭, exclude)을 뺀 곳 — 원본에도 글자가 없어 그대로 비교되고, 덮으면 바뀌는 바로 그 픽셀이다.
 * 거기서 다르게 그렸으면 덮을 때 아이콘·사진 일부가 지워지거나 색이 바뀐다 (HUAWEI 문의처: 글자 줄 사이 메일 아이콘, 색상 오버레이+획).
 * 글자 픽셀을 몰라 exclude 가 모양 전체인 경우는 모양 바로 바깥 band px 에서 잰다.
 * a·b·shape·exclude 는 영역 e(문서 좌표 왼쪽 위 ex·ey, 폭 w) 기준. skip(x,y) 가 참인 픽셀(원본에 다른 글자가 있는 곳)은 뺀다
 */
export function damagedObjects(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  shape: Uint8Array,
  exclude: Uint8Array,
  w: number,
  h: number,
  ex: number,
  ey: number,
  objects: GuardObject[],
  band = 6,
  skip?: (x: number, y: number) => boolean,
  whole?: (o: GuardObject) => boolean,
): GuardObject[] {
  const out: GuardObject[] = [];
  let ring: Uint8Array | null = null;
  const diff = (k: number) => {
    const i = k * 4;
    return (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3 > DAMAGE_PX;
  };
  for (const o of objects) {
    const x0 = Math.max(0, Math.floor(o.b[0]) - ex);
    const y0 = Math.max(0, Math.floor(o.b[1]) - ey);
    const x1 = Math.min(w, Math.ceil(o.b[2]) - ex);
    const y1 = Math.min(h, Math.ceil(o.b[3]) - ey);
    if (x1 <= x0 || y1 <= y0) continue;
    // 모양이 그 레이어에 닿아야 덮을 때 영향이 있다
    let touch = false;
    for (let y = y0; y < y1 && !touch; y++) for (let x = x0; x < x1; x++) if (shape[y * w + x]) { touch = true; break; }
    if (!touch) continue;
    /** 잴 픽셀을 고르는 방법 하나로 센다 → [잰 수, 다른 수] */
    const count = (pick: (k: number) => boolean): [number, number] => {
      let n = 0;
      let bad = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const k = y * w + x;
        if (!pick(k) || skip?.(x, y)) continue;
        n++;
        if (diff(k)) bad++;
      }
      return [n, bad];
    };
    // 1) 덮을 자리(다른 글자 픽셀 빼고) → 2) 글자 픽셀을 몰라 잴 곳이 없으면 모양 바로 바깥
    let [n, bad] = count((k) => !!shape[k] && !exclude[k]);
    if (n < DAMAGE_MIN) {
      const ring0 = (ring ??= dilate(shape, w, h, band));
      [n, bad] = count((k) => !!ring0[k] && !shape[k]);
    }
    // 3) 글자 둘레에 잴 곳이 없으면(효과 폭이 커 모양이 상자를 다 채움 등) 그 그림 전체에서 잰 결과로 판단
    if (n < DAMAGE_MIN ? whole?.(o) : bad >= DAMAGE_MIN && bad / n >= DAMAGE_RATIO) out.push(o);
  }
  return out;
}

/**
 * 그림 한 장 영역 전체에서 브라우저 합성(b)이 원본(a)과 다르게 그렸는지 — 글자 둘레에 잴 곳이 없을 때 쓴다.
 * 바탕을 일정하게 어둡게·밝게 그린 차이는 hybridBackground 가 보정하므로 채널별 중앙값을 빼고 센다.
 * skip(k) 가 참인 픽셀(원본에 글자가 있는 곳)은 뺀다. 잴 픽셀이 DAMAGE_MIN 보다 적으면 알 수 없어 false
 */
export function objectDiffers(a: Uint8ClampedArray, b: Uint8ClampedArray, n: number, skip: (k: number) => boolean): boolean {
  const ks: number[] = [];
  for (let k = 0; k < n; k++) if (!skip(k)) ks.push(k);
  if (ks.length < DAMAGE_MIN) return false;
  const med = (c: number) => {
    const v = ks.map((k) => a[k * 4 + c] - b[k * 4 + c]).sort((x, y) => x - y);
    return v[v.length >> 1];
  };
  const d = [med(0), med(1), med(2)];
  let bad = 0;
  for (const k of ks) if ((Math.abs(a[k * 4] - b[k * 4] - d[0]) + Math.abs(a[k * 4 + 1] - b[k * 4 + 1] - d[1]) + Math.abs(a[k * 4 + 2] - b[k * 4 + 2] - d[2])) / 3 > DAMAGE_PX) bad++;
  return bad >= DAMAGE_MIN && bad / ks.length >= DAMAGE_RATIO;
}

/** 그림을 지키려고 이미지로 남긴 글자의 이유 (bakeHint — 결과의 「이미지에 남긴 글자」에 그대로 보임) */
export const guardHint = (objs: GuardObject[]) =>
  `겹친 그림(${objs.slice(0, 2).map((o) => `${o.name} #${o.id}`).join(', ')})을 글자 뺀 배경이 원본과 다르게 그려, 그림이 망가지지 않게 원본 그대로 남김`;

/** 텍스트 레이어의 Photoshop 글자 픽셀 (문서 좌표 left·top) */
export type Glyph = { canvas: OffscreenCanvas; left: number; top: number };

/** 테두리 비교에 읽을 영역 (덮은 자리 + band, 문서 안으로) */
export function ringArea(r: Rect, W: number, H: number, band = 3): Rect {
  return [Math.max(0, r[0] - band), Math.max(0, r[1] - band), Math.min(W, r[2] + band), Math.min(H, r[3] + band)];
}

/**
 * 덮은 자리 바로 바깥 테두리(ringArea 안, r 밖)에서 원본(a)과 브라우저 합성(b)의 평균 색 차이 (0~255).
 * 다른 텍스트 자리에 들어간 픽셀은 뺀다 (거기는 원래 글자가 있어 다른 게 맞음). 셀 픽셀이 없으면 0.
 * a·b 는 area 영역만 읽은 RGBA (폭 = area 폭). 성능을 위해 2px 간격으로 센다
 */
export function ringDiff(a: Uint8ClampedArray, b: Uint8ClampedArray, area: Rect, r: Rect, all: Rect[]): number {
  let sum = 0;
  let n = 0;
  const aw = area[2] - area[0];
  for (let y = area[1]; y < area[3]; y += 2) {
    for (let x = area[0]; x < area[2]; x += 2) {
      if (inside(x, y, r)) continue;
      if (all.some((o) => o !== r && inside(x, y, o))) continue;
      const i = ((y - area[1]) * aw + (x - area[0])) * 4;
      sum += (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3;
      n++;
    }
  }
  return n ? sum / n : 0;
}

/**
 * 원본 합성 위에 텍스트 자리만 브라우저 합성(notext)을 덮어 「글자 뺀 배경」을 만든다 (워커 전용 — OffscreenCanvas).
 * 가장자리 FEATHER px 은 흐리게 섞어 경계가 보이지 않게 한다. seams = 테두리 색 차이가 RING_WARN 을 넘은 글자
 *
 * glyphOf 가 그 텍스트 레이어의 글자 픽셀을 주면, 사각형 전체가 아니라 **글자 모양 + glyphPad** 만 덮는다 (2026-11-30).
 * 사각형으로 덮으면 같은 글자 상자 안의 아이콘·효과(메일 아이콘 색상 오버레이 등)까지 브라우저가 근사로 다시 그린 색이 되어
 * 원본과 색이 달라지고, 이미지로 남긴 글자(📞 등)를 원본에서 잘라 얹으면 둘레에 네모 경계가 보였다 (게시판 HUAWEI 문의처).
 *
 * objects(아이콘·사진 레이어)를 주면, 덮을 모양이 닿는 그림을 브라우저가 원본과 다르게 그렸는지 damagedObjects 로 잰다.
 * 다르게 그렸으면 그 글자는 덮지 않는다 (원본 합성 그대로 = 그림 온전) → guarded 로 알려 codegen 이 그 글자를 이미지로 남기게 한다 (2026-11-30)
 */
export function hybridBackground(
  composite: OffscreenCanvas,
  notext: OffscreenCanvas,
  texts: TextInfo[],
  glyphOf?: (t: TextInfo) => Glyph | null,
  objects: GuardObject[] = [],
): { canvas: OffscreenCanvas; seams: { text: string; diff: number }[]; guarded: { id: number; objects: GuardObject[] }[] } {
  const W = composite.width;
  const H = composite.height;
  const out = new OffscreenCanvas(W, H);
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; // 브라우저 합성(renderDocument)과 같은 흰 바탕 — 원본 합성에 투명한 곳이 있어도 같게
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(composite, 0, 0);
  const pairs = texts.map((t) => ({ t, r: patchRect(t, W, H) })).filter((p): p is { t: TextInfo; r: Rect } => !!p.r);
  const live = pairs.map((p) => p.t);
  const rects = pairs.map((p) => p.r);
  const cctx = composite.getContext('2d')!;
  const seams: { text: string; diff: number }[] = [];
  const guarded: { id: number; objects: GuardObject[] }[] = [];
  // 1차: 글자마다 덮을 모양(shape)·원본에 글자가 있는 픽셀(glyphArea)을 구하고, 문서 전체 「글자 픽셀 지도」(docGlyph)를 만든다.
  // 그림 망가짐 검사는 다른 글자의 상자 전체가 아니라 실제 글자 픽셀만 뺀다 — 큰 제목 상자 안의 작은 기호(×)도 잴 수 있고,
  // 원본의 다른 글자 픽셀을 그림이 망가진 것으로 잘못 세지 않는다 (2026-11-30 HUAWEI 메인 제목)
  const docGlyph = objects.length ? new Uint8Array(W * H) : null;
  const masks = rects.map((r, i) => {
    const e: Rect = [Math.max(0, r[0] - FEATHER), Math.max(0, r[1] - FEATHER), Math.min(W, r[2] + FEATHER), Math.min(H, r[3] + FEATHER)];
    const w = e[2] - e[0];
    const h = e[3] - e[1];
    // 덮을 모양 (0/1): 글자 픽셀이 있으면 글자 모양 + glyphPad, 없거나 비었으면 사각형 r
    let shape: Uint8Array | null = null;
    /** 원본에 글자(·효과)가 있어 비교할 수 없는 픽셀 — 그림 망가짐 검사에서 뺀다 */
    let glyphArea: Uint8Array | null = null;
    const g = glyphOf?.(live[i]);
    if (g) {
      const gc = new OffscreenCanvas(w, h).getContext('2d')!;
      gc.drawImage(g.canvas, g.left - e[0], g.top - e[1]);
      const gd = gc.getImageData(0, 0, w, h).data;
      const raw = alphaMask(gd, w, h);
      if (raw.some((v) => v)) {
        shape = dilate(raw, w, h, glyphPad(live[i]));
        // 알파가 아주 낮은 안티앨리어싱 가장자리도 원본에선 글자 색이 섞여 있다 → 0 초과로 잡고 효과 폭 + 1px 넓힌다
        if (docGlyph) glyphArea = dilate(alphaMask(gd, w, h, 0), w, h, Math.ceil(fxSpread(live[i])) + 1);
      }
    }
    const box = new Uint8Array(w * h);
    for (let y = r[1] - e[1]; y < r[3] - e[1]; y++) box.fill(1, y * w + (r[0] - e[0]), y * w + (r[2] - e[0]));
    if (!shape) shape = box;
    if (!glyphArea) glyphArea = shape;
    if (docGlyph) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (glyphArea[y * w + x]) docGlyph[(y + e[1]) * W + x + e[0]] = 1;
    return { e, w, h, shape, glyphArea, box };
  });
  // 그림 전체 비교 (글자 둘레에 잴 곳이 없을 때) — 그림마다 한 번만
  const nctx = notext.getContext('2d')!;
  const wholeCache = new Map<number, boolean>();
  const wholeDiffers = (o: GuardObject) => {
    let v = wholeCache.get(o.id);
    if (v == null) {
      const x0 = Math.max(0, Math.floor(o.b[0]));
      const y0 = Math.max(0, Math.floor(o.b[1]));
      const x1 = Math.min(W, Math.ceil(o.b[2]));
      const y1 = Math.min(H, Math.ceil(o.b[3]));
      const ow = x1 - x0;
      v = ow > 0 && y1 > y0 && objectDiffers(cctx.getImageData(x0, y0, ow, y1 - y0).data, nctx.getImageData(x0, y0, ow, y1 - y0).data, ow * (y1 - y0), (k) => !!docGlyph![(y0 + Math.floor(k / ow)) * W + x0 + (k % ow)]);
      wholeCache.set(o.id, v);
    }
    return v;
  };
  rects.forEach((_r, i) => {
    const { e, w, h, shape, glyphArea, box } = masks[i];
    const tmp = new OffscreenCanvas(w, h);
    const tc = tmp.getContext('2d')!;
    tc.drawImage(notext, e[0], e[1], w, h, 0, 0, w, h);
    // 브라우저 합성 색 보정: 「원본 − 브라우저 합성」 차이(중앙값)를 더한다 (바탕 판을 일정하게 어둡게 그린 경우 등).
    // 차이는 글자에서 떨어진 사각형 바깥 고리에서 잰다 — 글자 바로 옆은 원본 글자의 희미한 번짐이 섞여 보정이 틀어지고 글자 모양 얼룩이 남았다
    const cData = cctx.getImageData(e[0], e[1], w, h).data;
    const nImg = tc.getImageData(0, 0, w, h);
    const others = (x: number, y: number) => rects.some((o, j) => j !== i && inside(x + e[0], y + e[1], o));
    const { delta, residual } = ringOffset(cData, nImg.data, box, w, h, 3, others);
    if (Math.abs(delta[0]) + Math.abs(delta[1]) + Math.abs(delta[2]) >= 6) {
      const px = nImg.data;
      for (let k = 0; k < w * h; k++) for (let c = 0; c < 3; c++) px[k * 4 + c] += delta[c];
      tc.putImageData(nImg, 0, 0);
    }
    // 덮으면 아이콘·사진이 망가지는 글자는 덮지 않고 원본 그대로 둔다 (그림 온전, 글자는 codegen 이 이미지로 남김)
    const hurt = objects.length ? damagedObjects(cData, nImg.data, shape, glyphArea, w, h, e[0], e[1], objects, 6, (x, y) => !!docGlyph![(y + e[1]) * W + x + e[0]], wholeDiffers) : [];
    if (hurt.length) {
      guarded.push({ id: live[i].id, objects: hurt });
      return;
    }
    // 마스크: 모양을 반 페더만큼 흐리게 → 안쪽은 불투명, 가장자리에서 원본과 섞임
    const id = new ImageData(w, h);
    for (let k = 0; k < w * h; k++) if (shape[k]) id.data[k * 4 + 3] = 255;
    const sc = new OffscreenCanvas(w, h);
    sc.getContext('2d')!.putImageData(id, 0, 0);
    const m = new OffscreenCanvas(w, h);
    const mc = m.getContext('2d')!;
    mc.filter = `blur(${FEATHER / 2}px)`;
    mc.drawImage(sc, 0, 0);
    tc.globalCompositeOperation = 'destination-in';
    tc.drawImage(m, 0, 0);
    ctx.drawImage(tmp, e[0], e[1]);
    // 보정하고도 경계 색이 많이 다르면(무늬·그라데이션 위 글자) 경계가 보일 수 있다
    if (residual > RING_WARN) seams.push({ text: live[i].text.replace(/\s+/g, ' ').trim().slice(0, 15), diff: Math.round(residual) });
  });
  return { canvas: out, seams, guarded };
}

/**
 * 따로 뽑을 아이콘을 「글자 뺀 배경」(bg)에서 지운다 (2026-11-30) — 그 자리를 아이콘 없이 그린 브라우저 합성(noIcon)으로 덮는다.
 * 아이콘 바로 바깥 고리에서 원본과 브라우저 합성의 색 차이(중앙값)를 보정하고, 보정해도 많이 다르면(무늬·사진 위 아이콘, 못 그리는 효과)
 * 지우지 않고 후보에서 뺀다 → 그 아이콘은 예전처럼 배경에 남는다.
 * 글자 상자와 겹치는 아이콘은 후보(iconCandidates)에서 이미 빠졌다. 고리 비교에서는 원본에 글자가 있는 자리(textRects)를 뺀다
 */
export function eraseIcons<T extends { b: [number, number, number, number] }>(
  bg: OffscreenCanvas,
  composite: OffscreenCanvas,
  noIcon: OffscreenCanvas,
  icons: T[],
  textRects: Rect[],
  iconMask?: (ic: T, e: Rect, w: number, h: number) => Uint8Array | null,
): { kept: T[]; dropped: { icon: T; why: string }[] } {
  const W = bg.width;
  const H = bg.height;
  const ctx = bg.getContext('2d')!;
  const cctx = composite.getContext('2d')!;
  const nctx = noIcon.getContext('2d')!;
  const kept: T[] = [];
  const dropped: { icon: T; why: string }[] = [];
  for (const ic of icons) {
    const r: Rect = [Math.max(0, Math.floor(ic.b[0])), Math.max(0, Math.floor(ic.b[1])), Math.min(W, Math.ceil(ic.b[2])), Math.min(H, Math.ceil(ic.b[3]))];
    if (r[2] <= r[0] || r[3] <= r[1]) continue;
    const e: Rect = [Math.max(0, r[0] - FEATHER), Math.max(0, r[1] - FEATHER), Math.min(W, r[2] + FEATHER), Math.min(H, r[3] + FEATHER)];
    const w = e[2] - e[0];
    const h = e[3] - e[1];
    const box = new Uint8Array(w * h);
    for (let y = r[1] - e[1]; y < r[3] - e[1]; y++) box.fill(1, y * w + (r[0] - e[0]), y * w + (r[2] - e[0]));
    const cData = cctx.getImageData(e[0], e[1], w, h).data;
    const nImg = nctx.getImageData(e[0], e[1], w, h);
    const { delta, residual } = ringOffset(cData, nImg.data, box, w, h, 3, (x, y) => textRects.some((t) => inside(x + e[0], y + e[1], t)));
    if (residual > RING_WARN) {
      dropped.push({ icon: ic, why: `아래 배경을 원본과 같게 못 그림 (차이 ${Math.round(residual)})` });
      continue;
    }
    if (Math.abs(delta[0]) + Math.abs(delta[1]) + Math.abs(delta[2]) >= 6) {
      const px = nImg.data;
      for (let k = 0; k < w * h; k++) for (let c = 0; c < 3; c++) px[k * 4 + c] += delta[c];
    }
    // 상자 안에서 아이콘 픽셀이 아닌 곳(아이콘 밑 바탕 — 보라색 원 등)도 원본과 같아야 한다. 브라우저가 바탕 도형을 다르게 그리면
    // (벡터 마스크·효과) 아이콘 상자 바깥 고리는 같아도 안쪽이 달라진다 (2026-11-30 카드뉴스 원 바탕이 네모로 그려짐)
    const mask = iconMask?.(ic, e, w, h);
    if (mask) {
      let n = 0;
      let bad = 0;
      const a = cData;
      const b = nImg.data;
      for (let y = r[1] - e[1]; y < r[3] - e[1]; y++) for (let x = r[0] - e[0]; x < r[2] - e[0]; x++) {
        const k = y * w + x;
        if (mask[k] || textRects.some((t) => inside(x + e[0], y + e[1], t))) continue;
        n++;
        if ((Math.abs(a[k * 4] - b[k * 4]) + Math.abs(a[k * 4 + 1] - b[k * 4 + 1]) + Math.abs(a[k * 4 + 2] - b[k * 4 + 2])) / 3 > DAMAGE_PX) bad++;
      }
      if (bad >= DAMAGE_MIN && bad / n >= 0.1) {
        dropped.push({ icon: ic, why: `아이콘 밑 바탕을 원본과 같게 못 그림 (${bad}/${n}px)` });
        continue;
      }
    }
    // 아이콘 자리 안쪽은 전부 덮고, 바깥 FEATHER px 에서만 원래 배경과 섞는다 (아이콘 가장자리가 남지 않게)
    const alpha = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const gx = x + e[0];
      const gy = y + e[1];
      const dx = Math.max(r[0] - gx, gx - (r[2] - 1), 0);
      const dy = Math.max(r[1] - gy, gy - (r[3] - 1), 0);
      const d = Math.max(dx, dy);
      alpha[y * w + x] = d === 0 ? 255 : Math.max(0, Math.round(255 * (1 - d / (FEATHER + 1))));
    }
    const cur = ctx.getImageData(e[0], e[1], w, h);
    const o = cur.data;
    const n = nImg.data;
    for (let k = 0; k < w * h; k++) {
      const a = alpha[k] / 255;
      if (!a) continue;
      for (let c = 0; c < 3; c++) o[k * 4 + c] = Math.round(n[k * 4 + c] * a + o[k * 4 + c] * (1 - a));
    }
    ctx.putImageData(cur, e[0], e[1]);
    kept.push(ic);
  }
  return { kept, dropped };
}
