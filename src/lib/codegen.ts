// 구조 계획 → 마크업 (코드 생성 방식, 2026-11-23~)
// 검증본 ~/.claude/tools/psd2html/build.js (ZGX Nano 102/102 통과) 의 글자 상자·행 묶기·배경 블록 방식을 일반화해 옮겼다.
// Claude 는 구조(섹션·사진 띠·이미지에 남길 글자·제목 단계)만 정하고, 위치·크기·줄바꿈·자간·색은 PSD 값으로 여기서 계산한다.
//  - 섹션 = [글자 뺀 배경 + 글자 상자 행] 블록과 [사진 <img alt>] 블록을 위에서부터 쌓는다
//  - 글자 상자: 규칙 4-1 (줄 상자 위쪽 = 기준선 − (행간/2 + 0.35×크기), 줄마다 다른 행간, 문단 간격, 끝 공백 보존)
//  - 세로가 겹치는 상자끼리 한 줄(고도몰 flex / 오픈마켓 table)로 묶는다
//  - 고도몰: 모든 크기 calc(N * var(--u)) (7-5), 스타일은 <style> 클래스 + 인라인 (게시판 글은 assemble 이 전부 인라인으로 옮김 — 7-2-2, boardInline.ts) / 오픈마켓: 인라인·px 고정 (7-3)
import { type GenerateMeta, type GodoTarget, type Plan, type PlanBundle, type PlanImage, type PsdSummary, type TextInfo, type TextRun, type InlineIcon, imageBaseUrl } from '../../shared/types';
import { godoRootCss } from '../../shared/width';
import { MARKETS, marketWidth, normMarket, type MarketSpec } from '../../shared/markets';
import { FONT_MAP, KEEP_FX, weightOf } from './psd/extract';
import { webFontCss, webFontOf } from './psd/fonts';
import type { SectionOut } from './assemble';
import type { Check } from './output';
import { esc, escAttr, symbolOnly } from './html';
import { tabHtml, tabStopPx } from './tabs';
import { marketRisks } from './marketRisk';
import { extOfSrc, symbolAlt } from './psd/icons';

/** 점검 경고. fix 'plan' = 구조 계획을 바로잡으면 사라지는 것 (「문제 자동 수정」 대상) */
const warn = (message: string, fix?: Check['fix']): Check => ({ level: 'warn', message, fix });

/**
 * 배경(bg)·사진(img) 이미지가 문서 전체(폭 W·높이 H)를 빈틈없이 덮는지 — 덮지 못한 y 구간 [시작, 끝] 목록 (2026-11-30).
 * 아이콘·사진은 따로 자르지 않고 이 이미지들에 함께 들어가므로, 빈틈이 있으면 그 자리 그림이 결과에서 빠진다.
 * 폭 전체를 덮지 않는 이미지(글자 이미지 txt 등)는 세지 않는다
 */
export function coverageGaps(images: { kind: string; x0: number; y0: number; x1: number; y1: number }[], W: number, H: number): [number, number][] {
  const spans = images
    .filter((im) => (im.kind === 'bg' || im.kind === 'img') && im.x0 <= 0 && im.x1 >= W)
    .map((im) => [Math.round(im.y0), Math.round(im.y1)] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const gaps: [number, number][] = [];
  let y = 0;
  for (const [a, b] of spans) {
    if (a > y) gaps.push([y, a]);
    y = Math.max(y, b);
  }
  if (y < H) gaps.push([y, H]);
  return gaps;
}

/**
 * 사진 띠 저장 형식 — 띠를 주로 채우는 사진 레이어(스마트 오브젝트)의 원본 파일 형식을 따른다 (2026-11-30 사용자 지시).
 * 띠 넓이의 30% 이상을 덮는 가장 큰 레이어가 png 원본(투명 배경 제품 사진 등)이면 png, jpg 원본이거나 모르면 jpg (규칙 6절 기본)
 */
export function photoExt(layers: { kind: string; b: [number, number, number, number]; src?: string }[], y0: number, y1: number, W: number): 'jpg' | 'png' {
  const area = (y1 - y0) * W;
  let best: { a: number; src?: string } | null = null;
  for (const l of layers) {
    if (l.kind !== 'smartObject' && l.kind !== 'pixel') continue;
    const a = Math.max(0, Math.min(W, l.b[2]) - Math.max(0, l.b[0])) * Math.max(0, Math.min(y1, l.b[3]) - Math.max(y0, l.b[1]));
    if (a > 0 && (!best || a > best.a)) best = { a, src: l.src };
  }
  if (!best || best.a < area * 0.3) return 'jpg';
  return extOfSrc(best.src) ?? 'jpg';
}

/** 배경 한 장 최대 세로 (규칙 6절) */
const BG_MAX_H = 3000;
/**
 * 이 효과가 켜진 글자는 효과 값(그림자 거리·획 굵기 등)을 읽지 못했으면 CSS 로 같게 못 만든다 → 이미지에 남긴다.
 * 값을 읽었으면 CSS 로 옮긴다: 드롭섀도·외부 광선 → text-shadow, 색상 오버레이 → color, 획 → -webkit-text-stroke,
 * 그라데이션 오버레이 → background-clip:text (2026-11-27). 값이 없는 옛 저장 작업은 예전처럼 이미지로
 * 목록(KEEP_FX)은 psd/extract.ts 와 같이 쓴다
 */
const fxConverted = (t: TextInfo, f: string) =>
  (f === 'dropShadow' && !!t.shadows?.length) ||
  (f === 'colorOverlay' && !!t.overlay) ||
  (f === 'stroke' && !!t.stroke) ||
  (f === 'outerGlow' && !!t.glow) ||
  (f === 'gradientOverlay' && (!!t.gradient || (!!t.overlay && t.overlay.opacity >= 0.99)));
export const FALLBACK_FAMILY = "-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Noto Sans KR','Malgun Gothic',sans-serif";

export interface KeptText {
  id: number;
  text: string;
  reason: string;
}

export interface CodegenResult {
  /** plan.images 를 채운 계획 + 공통 CSS — assembleHtml·cutImages 에 그대로 넘긴다 */
  bundle: PlanBundle;
  sections: SectionOut[];
  /** 이미지에 남긴 글자 (완료 보고용) */
  kept: KeptText[];
  /** 계획을 고쳐 쓴 것·주의할 것 (점검 경고로 보여 준다) */
  warnings: Check[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;
/** 글자 → alt 한 줄. 소프트 줄바꿈(\u0003)도 띄어쓰기로 — \s 는 \u0003 을 못 잡아 「환경을고려한」처럼 붙었다 (2026-11-30 검토 기록) */
export const altOf = (s: string) => s.replace(/[\s\u0003]+/g, ' ').trim();
/** 한글 음절 → 로마자 (국어의 로마자 표기법 바탕, 파일 이름용으로 단순화) */
const RR_I = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const RR_V = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const RR_F = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
export const romanize = (s: string) =>
  s.replace(/[가-힣]/g, (ch) => {
    const c = ch.charCodeAt(0) - 0xac00;
    return RR_I[Math.floor(c / 588)] + RR_V[Math.floor((c % 588) / 28)] + RR_F[c % 28];
  });
/**
 * txt 이미지 파일명 뒤 내용 이름 (6-1: 영문 소문자·숫자·하이픈). 한글은 로마자로 바꿔 내용이 드러나게 —
 * 예전엔 영문·숫자만 남겨 한글 글자는 전부 text 가 되어 검토에서 반복 지적 (8-2 12항, 2026-11-30). 그래도 없으면(기호뿐) text
 */
export const txtSlug = (s: string) =>
  romanize(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '') || 'text';
const fillOf = (t: TextInfo) => {
  const m = (t.fx || []).map((f) => /^fill (\d+)%$/.exec(f)).find(Boolean);
  return m ? Number(m[1]) / 100 : 1;
};

function familyOf(font: string): string | null {
  return FONT_MAP.find((m) => m.test.test(font))?.family ?? null;
}

/**
 * 글자·숫자 없는 장식 기호(×·★·●·▶·이모지 등) — HTML 글자로 두면 문장 사이에 끼어 읽는 순서가 틀어지고(「프로모션 기간 × 2026…」),
 * <img alt="×"> 도 뜻이 없다 → 배경에 남기고 alt 를 달지 않는다 (8-2 3항, 2026-11-30 검토 기록에서 4번 반복 지적).
 * ~ + - / : % = 처럼 앞뒤 글과 이어 읽히는 기호는 뜻이 있으므로 뺀다
 */
export const decorSymbol = (s: string) => symbolOnly(s) && !/[~～+\-–—/:%=<>()[\]&#@$₩]/.test(s);

/** 이미지에 남길 이유 (없으면 HTML 글자로) */
function autoKeep(t: TextInfo): string | null {
  if (t.bakeHint) return t.bakeHint;
  if (decorSymbol(t.text)) return '글자 없는 장식 기호 (8-2 3항: 배경에 남기고 alt 없음)';
  // 값을 읽은 효과는 CSS 로 옮긴다 (소제목이 이미지가 되면 검색에서 빠짐, 규칙 4절 표)
  const fx = (t.fx || []).filter((f) => KEEP_FX.includes(f) && !fxConverted(t, f));
  if (fx.length) return `CSS 로 같게 못 만드는 효과(${fx.join(', ')})`;
  // 칠 0% 글자는 획·오버레이로 보이는 것만 HTML 로 (획만 있으면 외곽선 글자 = color:transparent + text-stroke)
  if (fillOf(t) === 0 && !t.stroke && !t.overlay && !t.gradient) return '칠 0% (효과만 보이는 글자)';
  const fonts = (t.runs?.length ? t.runs.filter((r) => r.text.trim()).map((r) => r.font) : [t.font]).filter(Boolean);
  const bad = fonts.filter((f) => !familyOf(f));
  if (bad.length) return `웹폰트 표에 없는 폰트(${[...new Set(bad)].join(', ')})`;
  return null;
}

interface Box {
  t: TextInfo;
  /** 블록 안 y (처음엔 문서 y) */
  top: number;
  left: number;
  width: number;
  height: number;
  size: number;
  html: string;
  /** CSS 속성 → 값 (u() 를 거친 문자열) */
  style: Record<string, string | null>;
  /** 이미지에 남긴 글자: 글자 대신 <img alt="원문"> (규칙 4절·8-2 3항) */
  img?: { src: string; alt: string };
}

interface Ctx {
  goodomall: boolean;
  prefix: string;
  /** PSD px → CSS 길이 */
  u: (n: number) => string;
  lsAdj: Record<number, number>;
  /** 상자 텍스트 자동 줄바꿈 위치 (텍스트 id → 새 줄이 시작하는 글자 위치들) */
  wraps: Record<number, number[]>;
  /** 웹폰트 표 글꼴 → 쓴 굵기 (공통 CSS 에 선언) */
  usedFonts: Map<string, Set<number>>;
  warnings: Check[];
  /** 오픈마켓 플랫폼 출력 규칙 (shared/markets.ts — 고도몰은 없음) */
  rules?: MarketSpec['rules'];
  /** PSD px → 출력 px 배율 (오픈마켓 플랫폼 폭에 맞춰 줄일 때만 1 미만, 고도몰은 1 — 고도몰은 --u 로 줄인다) */
  scale: number;
  /** 탭 간격 (PSD px) */
  tabStop: number;
  /** 배지 글자 (텍스트 id → 감싼 도형 가로 범위) — 도형 가운데 기준으로 맞춘다 (badgeMap, 규칙 4-1) */
  badges?: Map<number, { x0: number; x1: number }>;
  /** 글자 상자 안 공백 자리 아이콘 (글자 id → 넣을 아이콘·이미지 주소) — 섹션마다 채운다. textBox 가 넣은 것은 inlineUsed 에 */
  inlineFor?: Map<number, { ic: InlineIcon; src: string }[]>;
  inlineUsed?: Set<InlineIcon>;
}

/**
 * 배지 글자: 한 줄 글자를 딱 감싸는 작은 도형(알약·라벨 배경) 위의 글자 (2026-11-30, HUAWEI 프로모션 9곳).
 * 화면 글꼴이 PSD 보다 조금만 넓어도 왼쪽 정렬 글자는 오른쪽으로만, 가운데 정렬 글자도 상자를 넘치면 오른쪽으로만 밀려
 * 도형 밖으로 나가고 가운데가 안 맞는다 → 글자 가운데 기준 + 상자 폭 = 도형 폭으로 내서 넘쳐도 양쪽으로 고르게 퍼지게 한다.
 * 조건: 도형이 글자를 감싸고(1px 여유), 높이 ≤ 글자 높이 3배·크기 3배, 폭 ≤ 글자 폭 + 크기 6배, 좌우 여백이 거의 같음(차이 ≤ max(8px, 평균의 절반))
 */
export function badgeMap(summary: PsdSummary): Map<number, { x0: number; x1: number }> {
  const out = new Map<number, { x0: number; x1: number }>();
  const shapes = summary.layers.filter((l) => l.kind === 'shape' || l.kind === 'fill' || l.kind === 'pixel');
  for (const t of summary.texts) {
    if (!t.text.trim() || t.lines.filter((l) => l.trim()).length !== 1) continue;
    const th = t.b[3] - t.b[1];
    const tw = t.b[2] - t.b[0];
    const hits = shapes.filter(
      (l) =>
        l.b[0] <= t.b[0] + 1 && l.b[2] >= t.b[2] - 1 && l.b[1] <= t.b[1] + 1 && l.b[3] >= t.b[3] - 1 &&
        l.b[3] - l.b[1] <= Math.max(th * 3, t.size * 3) && l.b[2] - l.b[0] <= tw + t.size * 6 && l.b[2] - l.b[0] < summary.width * 0.8,
    );
    if (!hits.length) continue;
    const l = hits.reduce((a, b) => ((b.b[2] - b.b[0]) * (b.b[3] - b.b[1]) < (a.b[2] - a.b[0]) * (a.b[3] - a.b[1]) ? b : a));
    const padL = t.b[0] - l.b[0];
    const padR = l.b[2] - t.b[2];
    if (Math.abs(padL - padR) > Math.max(8, (padL + padR) / 4)) continue; // 한쪽에 치우친 글자(아이콘 옆 라벨 등)는 원래 정렬대로
    out.set(t.id, { x0: l.b[0], x1: l.b[2] });
  }
  return out;
}

/** 색상 오버레이를 글자색에 섞는다 (불투명도 1 이면 오버레이 색 그대로) */
function overlayColor(base: string, ov: NonNullable<TextInfo['overlay']>) {
  if (ov.opacity >= 0.99) return ov.color;
  const a = parseInt(base, 16);
  const b = parseInt(ov.color, 16);
  const ch = (sh: number) => Math.round(((b >> sh) & 255) * ov.opacity + ((a >> sh) & 255) * (1 - ov.opacity));
  return [16, 8, 0].map((sh) => ch(sh).toString(16).padStart(2, '0')).join('');
}

function colorCss(hex: string, alpha: number) {
  if (alpha >= 1) return `#${hex}`;
  const n = parseInt(hex, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.round(alpha * 100) / 100})`;
}

/** 드롭섀도 + 외부 광선 → text-shadow 값 (광선은 위치 이동 없이 번짐만, 스프레드가 크면 진한 번짐을 하나 더) */
function textShadowCss(t: TextInfo, u: Ctx['u']): string | null {
  const list = (t.shadows || []).map((s) => `${u(s.x)} ${u(s.y)} ${u(s.blur)} ${s.color}`);
  if (t.glow) {
    list.push(`0 0 ${u(t.glow.blur)} ${t.glow.color}`);
    if (t.glow.spread >= 0.3) list.push(`0 0 ${u(r1(t.glow.blur * (1 - t.glow.spread) * 0.6 + 0.5))} ${t.glow.color}`);
  }
  return list.length ? list.join(',') : null;
}

/**
 * 획 → -webkit-text-stroke. 바깥 획은 두 배 굵기로 그리고 paint-order 로 글자 칠 아래에 깔아 바깥 절반만 보이게 한다.
 * 칠이 비치는 글자(칠 0%)는 안쪽 절반이 드러나므로 획 굵기 그대로 가운데에 (두께는 같고 위치만 반 획 안쪽)
 */
function strokeCss(t: TextInfo, u: Ctx['u'], hollow: boolean): Record<string, string> {
  const s = t.stroke!;
  const under = s.position === 'outside' && !hollow;
  return { '-webkit-text-stroke': `${u(under ? s.size * 2 : s.size)} ${s.color}`, ...(under ? { 'paint-order': 'stroke fill' } : {}) };
}

/**
 * 그라데이션 오버레이 → 글자 상자 배경 + background-clip:text. 포토샵은 레이어 영역(t.b) 기준으로 그라데이션을 펴므로,
 * 같은 방향선 위에서 정지점 위치를 글자 상자 기준 % 로 바꾼다 (CSS 선형 그라데이션 길이 = |W·cos|+|H·sin|, 포토샵과 같은 식).
 * 효과 불투명도가 1 보다 작으면 아래에 글자색을 한 겹 더 깐다
 */
export function gradientCss(t: TextInfo, box: { left: number; top: number; width: number; height: number }, baseColor: string | null): string | null {
  const g = t.gradient;
  if (!g?.stops.length) return null;
  const a = (g.angle * Math.PI) / 180;
  const dx = Math.cos(a);
  const dy = -Math.sin(a); // 포토샵 각도는 위쪽이 +
  const w = t.b[2] - t.b[0];
  const h = t.b[3] - t.b[1];
  const hl = ((Math.abs(w * dx) + Math.abs(h * dy)) / 2) * g.scale;
  const HL = (Math.abs(box.width * dx) + Math.abs(box.height * dy)) / 2;
  if (!(hl > 0) || !(HL > 0)) return null;
  const pc = (t.b[0] + w / 2 + g.offset[0] * w) * dx + (t.b[1] + h / 2 + g.offset[1] * h) * dy;
  const bc = (box.left + box.width / 2) * dx + (box.top + box.height / 2) * dy;
  const pos = (tt: number) => Math.round(((pc - hl + 2 * hl * tt - (bc - HL)) / (2 * HL)) * 10000) / 100;
  const alphaMul = (c: string) => (g.opacity >= 0.99 ? c : c.replace(/,([\d.]+)\)$/, (_, al) => `,${Math.round(Number(al) * g.opacity * 100) / 100})`));
  const deg = Math.round((((90 - g.angle) % 360) + 360) % 360 * 100) / 100;
  const stops = g.stops.map((s) => `${alphaMul(s.color)} ${pos(s.t)}%`).join(',');
  const layers = [`linear-gradient(${deg}deg,${stops})`];
  if (g.opacity < 0.99 && baseColor) layers.push(`linear-gradient(${baseColor},${baseColor})`);
  return layers.join(',');
}

/** 웹폰트 표(fonts.ts)의 글꼴이면 그 이름 + Pretendard 대체. 쓴 굵기를 모아 공통 CSS 에 @font-face 로 선언한다 */
function familyCss(font: string, ctx: Ctx) {
  const wf = webFontOf(font);
  if (!wf || wf.family === 'Pretendard') return `'Pretendard',${FALLBACK_FAMILY}`;
  let ws = ctx.usedFonts.get(wf.family);
  if (!ws) ctx.usedFonts.set(wf.family, (ws = new Set()));
  ws.add(weightOf(font));
  return `'${wf.cssName ?? wf.family}','Pretendard',${FALLBACK_FAMILY}`;
}

/** 텍스트 레이어 하나 → 상자 (build.js textBox 를 TextInfo 에 맞게 옮기고, 섞인 크기·상자 텍스트 줄바꿈·빈 줄·불투명도를 더함) */
function textBox(t: TextInfo, ctx: Ctx): Box {
  const { u } = ctx;
  const runs: TextRun[] = t.runs?.length ? t.runs : [{ text: t.text, font: t.font, size: t.size, weight: t.weight, color: t.color, ls: t.ls }];
  const r0: TextRun = { text: '', font: t.font, size: t.size, weight: t.weight, color: t.color, ls: t.ls };
  const size = t.size;
  const L = t.lineHeight;
  const alpha = fillOf(t);
  const lsBase = t.ls + (ctx.lsAdj[t.id] ?? 0);
  const wrapAt = new Set(ctx.wraps[t.id] || []);

  // 줄 단위로 모은다. \r(문단 나눔) 앞엔 문단 간격, \u0003(소프트 줄바꿈)·자동 줄바꿈엔 넣지 않는다 (4-1)
  type Seg = { text: string; st: string[]; size: number };
  type Line = { segs: Seg[]; size: number; text: string; pgap: number; hard: number; wrapped: boolean };
  const lines: Line[] = [{ segs: [], size: 0, text: '', pgap: 0, hard: 0, wrapped: false }];
  let hard = 0;
  const pgapOf = (sep: string) => (sep === '\u0003' ? 0 : (t.spaceAfter ?? 0) + (t.spaceBefore ?? 0));
  const add = (text: string, st: string[], sz: number) => {
    if (!text) return;
    const ln = lines[lines.length - 1];
    ln.size = Math.max(ln.size, sz);
    ln.text += text;
    const last = ln.segs[ln.segs.length - 1];
    if (last && last.st === st) last.text += text;
    else ln.segs.push({ text, st, size: sz });
  };
  let idx = 0; // t.text 안 글자 위치 (자동 줄바꿈 위치와 맞추려고)
  for (const r of runs) {
    const st: string[] = [];
    if (familyOf(r.font) !== familyOf(r0.font)) st.push(`font-family:${familyCss(r.font, ctx)}`);
    if (r.weight !== r0.weight) st.push(`font-weight:${r.weight}`);
    if (r.color !== r0.color && !t.overlay && !t.gradient) st.push(`color:${colorCss(r.color, alpha)}`); // 오버레이는 모든 글자를 한 색으로 덮는다
    if (Math.abs(r.ls - r0.ls) >= 0.0005) st.push(`letter-spacing:${Math.round((r.ls + (ctx.lsAdj[t.id] ?? 0)) * 10000) / 10000}em`);
    // 밑줄·취소선 (규칙 4-2). 스킨 초기화(* {text-decoration:none})는 인라인이 이긴다. 단축형 대신 -line 만 (색은 글자색을 따른다)
    if (r.deco) st.push(`text-decoration-line:${r.deco}`);
    const parts = r.text.split(/(\r\n|[\r\n\u0003])/);
    parts.forEach((part, k) => {
      if (k % 2 === 1) {
        hard++;
        // 문단마다 간격이 다르면 extract 가 줄별로 계산해 둔 값(paraGaps)을 쓴다
        lines.push({ segs: [], size: 0, text: '', pgap: t.paraGaps ? (t.paraGaps[hard] ?? 0) : pgapOf(part), hard, wrapped: false });
        idx += part.length;
        return;
      }
      // 자동 줄바꿈 위치에서 줄을 나눈다 (줄 끝·줄 앞 공백은 포토샵처럼 버린다)
      let from = 0;
      for (let i = 0; i < part.length; i++) {
        if (!wrapAt.has(idx + i) || idx + i === 0) continue;
        add(part.slice(from, i), st, r.size);
        const ln = lines[lines.length - 1];
        const lastSeg = ln.segs[ln.segs.length - 1];
        if (lastSeg) lastSeg.text = lastSeg.text.replace(/\s+$/, '');
        ln.text = ln.text.replace(/\s+$/, '');
        lines.push({ segs: [], size: 0, text: '', pgap: 0, hard, wrapped: true });
        from = i;
        while (from < part.length && part[from] === ' ') from++;
      }
      add(part.slice(from), st, r.size);
      idx += part.length;
    });
  }
  while (lines.length > 1 && !lines[lines.length - 1].text.trim()) lines.pop();
  lines.forEach((ln) => {
    if (!ln.size) ln.size = size;
  });
  // 글자 상자 안 공백 자리 아이콘: 그 줄의 공백 칸 앞에 자리 표시 글자(사용자 영역 문자)를 끼우고, 상자 위치가 정해진 뒤 <img> 로 바꾼다 (2026-11-30)
  const inl = (ctx.inlineFor?.get(t.id) ?? []).filter(() => !wrapAt.size && !/[\uE000-\uF8FF]/.test(t.text));
  const marks: { ch: string; ic: InlineIcon; src: string; line: number }[] = [];
  inl.forEach((e, k) => {
    const li = lines.findIndex((ln) => ln.hard === e.ic.line && !ln.wrapped);
    if (li < 0) return;
    const ch = String.fromCharCode(0xe000 + k);
    let pos = e.ic.at;
    for (const sg of lines[li].segs) {
      if (pos <= sg.text.length) {
        sg.text = sg.text.slice(0, pos) + ch + sg.text.slice(pos);
        lines[li].text = lines[li].text.slice(0, e.ic.at) + ch + lines[li].text.slice(e.ic.at);
        marks.push({ ch, ...e, line: li });
        return;
      }
      pos -= sg.text.length;
    }
  });
  // 가운데·오른쪽 정렬은 포토샵이 끝 공백까지 넣어 정렬하므로 &nbsp; 로 남긴다 (4-1). 자동 줄바꿈 줄은 제외
  const keepTrail = t.align === 'center' || t.align === 'right';
  /** 줄 HTML. cs = 이 줄을 감싼 요소의 글자 크기 — 다른 크기 글자만 font-size 를 주고, 줄보다 작은 글자는 줄 높이를 늘리지 않게 line-height:0 */
  const htmlOf = (ln: Line, cs: number) => {
    const out = ln.segs.map((sg, i) => {
      const lastSeg = i === ln.segs.length - 1;
      let h = esc(lastSeg && !keepTrail ? sg.text.replace(/\s+$/, '') : sg.text);
      if (lastSeg && keepTrail) h = h.replace(/( +)$/, (sp) => '&nbsp;'.repeat(sp.length));
      // 줄 앞 공백·이어진 공백은 white-space:nowrap 에서 하나로 접힌다 → PSD 처럼 남게 &nbsp; 로 (자간 측정도 공백을 다 센다)
      if (i === 0) h = h.replace(/^ +/, (sp) => '&nbsp;'.repeat(sp.length));
      h = h.replace(/ {2,}/g, (sp) => `${'&nbsp;'.repeat(sp.length - 1)} `);
      if (h.includes('	')) h = tabHtml(h, sg.text, ln.segs.slice(0, i).map((x) => x.text).join(''), sg.size, ctx.tabStop, u);
      const st = [...sg.st];
      if (Math.abs(sg.size - cs) > 0.3) st.push(`font-size:${u(sg.size)}`);
      if (sg.size < ln.size - 0.3) st.push('line-height:0');
      return st.length ? `<span style="${st.join(';')}">${h}</span>` : h;
    });
    return out.join('');
  };
  const leadAt = (i: number) => t.lineHeights?.[lines[i].hard] ?? L;

  // 문단마다 정렬이 다르거나 양쪽 정렬인 상자 텍스트: 상자 폭 전체를 쓰고 줄마다 text-align (줄바꿈 위치를 잰 경우만 — 아니면 첫 문단 정렬로)
  const perLine = t.shape === 'box' && !!t.boxWidth && !!t.lineAligns && t.id in ctx.wraps;
  if (t.lineAligns && !perLine && new Set(t.lineAligns).size > 1)
    ctx.warnings.push(warn(`"${t.text.trim().slice(0, 15)}"는 문단마다 정렬이 달라 첫 문단 정렬로 맞췄습니다 — PSD 와 다를 수 있습니다.`));
  /** 줄 i 의 text-align (+ 양쪽 정렬이면 text-align-last). 문단 마지막 줄은 포토샵의 마지막 줄 정렬을 따른다 */
  const lineAlignCss = (i: number): string[] => {
    const raw = t.lineAligns?.[lines[i].hard] ?? 'left';
    const paraLast = i === lines.length - 1 || !lines[i + 1].wrapped;
    if (raw.startsWith('justify')) {
      if (!paraLast || raw === 'justify-all') return ['text-align:justify', 'text-align-last:justify'];
      const last = raw.slice('justify-'.length);
      return [`text-align:${last === 'center' || last === 'right' ? last : 'left'}`];
    }
    return [`text-align:${raw === 'center' || raw === 'right' ? raw : 'left'}`];
  };

  const uniform = !perLine && lines.every((ln, i) => Math.abs(leadAt(i) - L) < 0.3 && Math.abs(ln.size - size) < 0.3 && !ln.pgap);
  let html: string;
  let height: number;
  if (uniform) {
    html = lines.map((ln) => htmlOf(ln, size)).join('<br>');
    height = L * lines.length;
  } else {
    // 줄마다 행간·크기가 다르면 줄을 블록으로 나눠 포토샵 기준선 간격을 그대로 맞춘다 (build.js 와 같은 식)
    height = 0;
    html = lines
      .map((ln, i) => {
        const Li = leadAt(i);
        let mt = 0;
        if (i > 0) {
          const prev = lines[i - 1];
          mt = Li - leadAt(i - 1) / 2 - Li / 2 - 0.35 * (ln.size - prev.size) + (ln.pgap || 0);
        }
        height += Li + mt;
        const st = ['display:block', `line-height:${u(Li)}`, ...(perLine ? lineAlignCss(i) : [])];
        if (Math.abs(ln.size - size) > 0.3) st.push(`font-size:${u(ln.size)}`); // 줄 기준선은 그 줄 글자 크기 기준
        if (Math.abs(mt) > 0.05) st.push(`margin-top:${u(mt)}`);
        return `<span style="${st.join(';')}">${htmlOf(ln, ln.size) || '&nbsp;'}</span>`; // 빈 줄도 높이를 갖게
      })
      // 블록 줄 사이 줄바꿈 — 화면은 그대로(블록 사이 공백은 그려지지 않음)지만 글자만 뽑을 때 줄끼리 붙지 않게
      // (예전에는 'NVIDIA®GB10Superchip' 처럼 붙어 검색·AI 가 잘못 읽음 — 2026-11-27 재검증 지적, 규칙 8-3 2항)
      .join('\n');
  }

  // 상자 텍스트인데 줄바꿈 위치를 못 쟀으면 브라우저가 상자 폭에서 줄을 바꾸게 둔다 (대체)
  const cssWrap = t.shape === 'box' && !!t.boxWidth && !(t.id in ctx.wraps) && (t.b[3] - t.b[1]) > (lines.length + 0.5) * L;
  // 배지 글자는 글자 가운데 기준 (badgeMap) — 원래 정렬이 왼쪽이어도 같은 글자 폭이면 같은 자리, 넓어지면 양쪽으로 고르게
  const badge = !perLine && !cssWrap && lines.length === 1 ? ctx.badges?.get(t.id) : undefined;
  const align = badge || t.align === 'center' ? 'center' : t.align === 'right' ? 'right' : 'left';
  if (cssWrap) {
    ctx.warnings.push(warn(`상자 텍스트 "${t.text.trim().slice(0, 15)}"의 줄바꿈 위치를 재지 못해 브라우저 줄바꿈에 맡겼습니다 — PSD 와 줄바꿈이 다를 수 있습니다.`));
    height = Math.max(height, Math.round((t.b[3] - t.b[1] - size * 0.7) / L + 1) * L);
  }
  // 줄별 정렬은 포토샵 상자 폭 그대로 (정렬 기준 = 상자 왼쪽·가운데·오른쪽)
  const width0 = perLine ? t.boxWidth! : cssWrap ? t.boxWidth! + 2 : Math.max(t.b[2] - t.b[0], 10) + Math.ceil(size * 0.6) + 8; // 글꼴 차이 여유
  const width = badge ? Math.max(width0, badge.x1 - badge.x0) : width0;
  // 배지는 PSD 글자(잉크) 가운데에 맞춘다 — 디자이너가 둔 좌우 여백 차이(몇 px)는 그대로 살린다
  const cx = badge ? (t.b[0] + t.b[2]) / 2 : t.anchorX;
  const left = align === 'center' ? cx - width / 2 : align === 'right' ? t.anchorX - width : t.anchorX;
  // 첫 줄 상자 위쪽 = 기준선 − (첫 줄 행간/2 + 0.35 × 첫 줄 크기) (4-1). 첫 줄에 더 큰 글자가 섞이면 그 크기 기준
  const top = t.baseline - (leadAt(0) / 2 + 0.35 * lines[0].size);
  if (marks.length) {
    // 줄 i 위쪽 (상자 위쪽 기준) — 위 줄 만들기와 같은 식 (같은 행간이면 i × 행간)
    const lineTop: number[] = [0];
    for (let i = 1; i < lines.length; i++) {
      const Li = leadAt(i);
      lineTop[i] = uniform ? i * L : lineTop[i - 1] + leadAt(i - 1) / 2 + Li / 2 - 0.35 * (lines[i].size - lines[i - 1].size) + (lines[i].pgap || 0);
    }
    // 왼쪽 정렬 한 칸 글자만 (가운데·오른쪽·배지·줄별 정렬은 줄 시작 위치가 글자 폭 따라 달라짐) — 아니면 아이콘을 빼고 배경에 둔다
    const ok = align === 'left' && !perLine && !cssWrap;
    for (const m of marks) {
      let rep = '';
      if (ok && m.ic.prefix != null) {
        const [x0, y0, x1, y1] = m.ic.b;
        const dx = x0 - (t.anchorX + m.ic.prefix);
        const dy = y0 - (top + lineTop[m.line]);
        // 폭 0 으로 끼운다 (margin-right 음수로 진행 폭을 되돌림) — 글자 자리는 그대로, 아이콘은 그 공백 칸 안 원래 자리에.
        // 칸 폭을 아이콘 폭으로 두는 것은 스킨의 img{max-width:100%} 가 폭 0 칸 안에서 아이콘을 0 으로 줄이지 않게
        rep =
          `<span style="display:inline-block;width:${u(x1 - x0)};height:0;margin-left:${u(dx)};margin-right:${u(-(dx + x1 - x0))};vertical-align:top;overflow:visible">` +
          `<img src="${m.src}" alt="${escAttr(m.ic.alt)}" width="${Math.round((x1 - x0) * ctx.scale)}" height="${Math.round((y1 - y0) * ctx.scale)}" loading="lazy" decoding="async" style="display:block;max-width:none;width:${u(x1 - x0)};height:${u(y1 - y0)};margin:${u(dy)} 0 0 0;border:0"></span>`;
        ctx.inlineUsed?.add(m.ic);
      }
      html = html.split(m.ch).join(rep);
    }
  }
  const style: Record<string, string | null> = {
    'font-family': familyOf(t.font) && familyOf(t.font) !== 'Pretendard' ? familyCss(t.font, ctx) : null,
    'font-size': u(size),
    'line-height': u(L),
    'font-weight': String(t.weight),
    // 색상 오버레이는 효과라 칠 불투명도와 상관없이 보인다
    color: t.overlay ? colorCss(overlayColor(t.color, t.overlay), 1) : colorCss(t.color, alpha),
    'letter-spacing': Math.abs(lsBase) >= 0.0005 ? `${Math.round(lsBase * 10000) / 10000}em` : null,
    'text-align': align !== 'left' && !perLine ? align : null,
    'text-transform': t.caps ? 'uppercase' : null,
    'text-shadow': textShadowCss(t, u),
    // 레이어·그룹 불투명도 (글자 칠 불투명도는 색에, 이것은 그림자까지 함께)
    opacity: t.opacity != null && t.opacity < 1 ? String(t.opacity) : null,
  };
  if (t.stroke) Object.assign(style, strokeCss(t, u, alpha === 0 && !t.overlay && !t.gradient));
  const grad = t.gradient && !t.overlay ? gradientCss(t, { left, top, width, height }, alpha > 0 ? colorCss(t.color, alpha) : null) : null;
  if (grad) {
    Object.assign(style, {
      color: 'transparent',
      '-webkit-text-fill-color': 'transparent',
      'background-image': grad,
      '-webkit-background-clip': 'text',
      'background-clip': 'text',
    });
  }
  // 키 자체를 넣지 않는다 — null 이면 오픈마켓 기본값(white-space:nowrap)을 덮어 지워 버림
  if (cssWrap) style['white-space'] = 'normal';
  // 가운데·오른쪽 정렬 글자가 화면 글꼴 차이로 상자보다 넓어지면 text-align 은 넘친 만큼을 오른쪽으로만 밀어낸다 (CSS: 넘치면 시작 쪽 정렬).
  // flex 정렬은 넘쳐도 가운데(양쪽 고르게)·오른쪽 끝을 지킨다 → 배지·가격 칸이 기준에서 벗어나지 않게 (2026-11-30, 규칙 4-1)
  if (!perLine && !cssWrap && align !== 'left') {
    style.display = 'flex';
    style['justify-content'] = align === 'center' ? 'center' : 'flex-end';
    // flex 상자에서는 <span>·<br> 같은 자식 요소가 저마다 칸이 되어 한 줄로 늘어선다 (줄바꿈·섞인 굵기 글자가 깨짐) → 내용을 한 겹 감싸 한 칸으로.
    // 감싼 칸 안에서는 text-align 이 그대로 물려져 줄마다 가운데·오른쪽 정렬된다
    if (/<[a-z]/i.test(html)) html = `<span>${html}</span>`;
  }
  // 포토샵 가짜 기울임 = 기준선을 축으로 10° (2026-11-30 실측, 규칙 4-2). transform 은 자리(흐름)를 바꾸지 않는다.
  // 한 줄일 때만 — 여러 줄이면 줄마다 기준선이 달라 한 축으로 기울이면 아래 줄이 밀린다 (그런 글자는 extract 가 이미지로 보낸다)
  if (t.italic && lines.length === 1 && !cssWrap) {
    style.transform = 'skewX(-10deg)';
    style['transform-origin'] = `0 ${u(leadAt(0) / 2 + 0.35 * lines[0].size)}`;
  } else if (t.italic) ctx.warnings.push(warn(`"${t.text.trim().slice(0, 15)}"는 가짜 기울임 글자인데 상자 안에서 줄이 바뀌어 기울이지 않고 냈습니다 — PSD 와 모양이 다릅니다.`));
  return { t, top, left, width, height, size, html, style };
}

const styleStr = (o: Record<string, string | null>) =>
  Object.entries(o)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${k}:${v}`)
    .join(';');

/**
 * table 을 못 쓰는 플랫폼의 여러 칸 줄 감싸개 style. font-size:0 은 칸 사이 공백이 높이를 만들지 않게 하는 것이고
 * 안의 칸은 글자 크기를 따로 지정하므로 숨긴 글자가 아니다 (output.ts 점검이 이 값만 제외)
 */
export const INLINE_ROW_STYLE = 'margin:0;padding:0;font-size:0;line-height:0;white-space:nowrap';

/** 세로 범위가 겹치는 상자끼리 한 줄로 묶어 HTML 줄들로 (build.js emitRows) */
/** <p> 안에 둘 수 없는 블록 태그 */
const BLOCK_TAG = /<(div|p|h[1-6]|ul|ol|li|table|section)\b/i;
/** <p …>…</p> 한 칸 → <span …>…</span> */
const toSpan = (html: string) => html.replace(/^<p\b/, '<span').replace(/<\/p>$/, '</span>');

function emitRows(boxes0: Box[], ctx: Ctx, tagOf0: (b: Box) => { tag: string; attrs: string }, ind: string) {
  const { u, goodomall, prefix } = ctx;
  // tagOf 는 섹션 첫 h2 에만 id 를 붙인다(부를 때마다 상태가 바뀜) → 상자마다 한 번만 불러 기억한다
  // (줄 묶기 검사가 미리 불러 실제 h2 에서 id 가 빠지고 aria-labelledby 가 끊겼던 문제, 2026-11-30)
  const tagMemo = new Map<Box, { tag: string; attrs: string }>();
  const tagOf = (b: Box) => {
    let t = tagMemo.get(b);
    if (!t) tagMemo.set(b, (t = tagOf0(b)));
    return t;
  };
  const boxes = boxes0.slice().sort((a, b) => a.top - b.top || a.left - b.left);
  const rows: { items: Box[]; top: number; bottom: number }[] = [];
  for (const b of boxes) {
    const last = rows[rows.length - 1];
    if (last && b.top < last.bottom - 2) {
      last.items.push(b);
      last.bottom = Math.max(last.bottom, b.top + b.height);
      last.top = Math.min(last.top, b.top);
    } else rows.push({ items: [b], top: b.top, bottom: b.top + b.height });
  }
  const lines: string[] = [];
  const first = rows.length ? Math.max(0, rows[0].top) : 0; // 음수 padding 은 무효 CSS → 첫 줄 음수 margin-top 으로
  let prevBottom = first;
  // 오픈마켓은 class 에 스타일을 기댈 수 없어 기본 여백·굵기를 인라인으로 지운다
  const reset: Record<string, string | null> = goodomall ? {} : { margin: '0', padding: '0', 'white-space': 'nowrap' };
  /** 상자 하나 → 요소. 이미지에 남긴 글자는 <img alt> (폭·높이 고정, 스킨의 img 폭 100% 를 이기도록 인라인) */
  const render = (b: Box, pos: Record<string, string | null>) => {
    const { tag, attrs } = tagOf(b);
    if (b.img) {
      // max-width 금지 플랫폼(ESM)은 빼고, 나머지는 스킨의 img max-width 를 이기게 none
      const base = { display: 'block', 'max-width': ctx.rules?.noMaxWidth ? null : 'none', height: 'auto', border: '0', ...(goodomall ? {} : { margin: '0' }) };
      const cls = goodomall ? ` class="${prefix}-tx"` : '';
      const img = (st: Record<string, string | null>) =>
        `<img${cls} src="${b.img!.src}" alt="${escAttr(b.img!.alt)}" width="${Math.round(b.width * ctx.scale)}" height="${Math.round(b.height * ctx.scale)}" loading="lazy" decoding="async"${goodomall ? ' draggable="false"' : ''} style="${styleStr(st)}">`;
      if (tag === 'p' && !attrs) return img({ ...base, ...pos });
      // 제목으로 정한 글자를 이미지로 남겼으면 제목 태그로 감싼다 — 검색·AI 는 alt 를 제목 글자로 읽고, 섹션 aria-labelledby 도 이어진다 (8-2 1·2항)
      return `<${tag}${attrs} style="${styleStr({ margin: '0', padding: '0', ...pos })}">${img({ ...base, width: '100%' })}</${tag}>`;
    }
    return `<${tag}${attrs} style="${styleStr({ ...reset, ...b.style, ...pos })}">${b.html}</${tag}>`;
  };
  for (const row of rows) {
    row.items.sort((a, b) => a.left - b.left);
    const mt = row.top - prevBottom;
    const el = (b: Box, ml: number) => render(b, { width: u(b.width), 'margin-left': ml ? u(ml) : null, 'margin-top': b.top - row.top ? u(b.top - row.top) : null });
    if (goodomall) {
      // 한 줄에 나란한 일반 글자(항목·값, 가격표 칸 등)는 <p> 하나에 <span> 칸으로 묶는다 — 따로 떨어진 <p> 면 떼어 읽었을 때
      // 「Dorado 10TB」「58,700,000원」의 짝이 사라진다 (8-2 5항·8-3 2항, 2026-11-30 검토 기록에서 4번 반복 지적).
      // 칸 사이 줄바꿈은 flex 안이라 화면엔 안 보이고, 글자만 뽑으면 띄어쓰기가 된다
      const pair = row.items.length > 1 && row.items.every((b) => !b.img && !BLOCK_TAG.test(b.html) && tagOf(b).tag === 'p' && !tagOf(b).attrs);
      const rowTag = pair ? 'p' : 'div';
      lines.push(`${ind}<${rowTag} class="${prefix}-row"${mt ? ` style="margin-top:${u(mt)}"` : ''}>`);
      let x = 0;
      for (const b of row.items) {
        const html = el(b, b.left - x);
        lines.push(`${ind}  ${pair ? toSpan(html) : html}`);
        x = b.left + b.width;
      }
      lines.push(`${ind}</${rowTag}>`);
    } else if (row.items.length === 1) {
      const b = row.items[0];
      lines.push(`${ind}${render(b, { width: u(b.width), 'margin-left': b.left ? u(b.left) : null, 'margin-top': mt ? u(mt) : null })}`);
    } else if (ctx.rules?.noTable) {
      // table 을 못 쓰는 플랫폼(스마트스토어 — table 이 있으면 모바일 미리보기 안 됨): 칸을 inline-block 으로 나란히.
      // 줄은 nowrap 이라 넘쳐도 아래로 안 떨어지고, font-size·line-height 0 으로 칸 사이 공백이 높이를 만들지 않게 (칸마다 글자 크기·행간은 인라인으로 다시 준다)
      lines.push(`${ind}<div style="${INLINE_ROW_STYLE}${mt ? `;margin-top:${u(mt)}` : ''}">`);
      let x = 0;
      for (const b of row.items) {
        lines.push(`${ind}  ${render(b, { display: 'inline-block', 'vertical-align': 'top', width: u(b.width), 'margin-left': b.left - x ? u(b.left - x) : null, 'margin-top': b.top - row.top ? u(b.top - row.top) : null })}`);
        x = b.left + b.width;
      }
      lines.push(`${ind}</div>`);
    } else {
      // 오픈마켓: flex 대신 표 (7-3). 상자가 겹치면 margin-left 가 음수가 되는데, 자동 표 폭은 음수 여백을 무시해
      // 뒤 칸을 밀어낸다 → 칸 폭을 고정(table-layout:fixed)하고 음수 여백은 칸 밖으로 넘치게 둔다
      let x = 0;
      const cells = row.items.map((b) => {
        const ml = b.left - x;
        const w = Math.max(1, b.left + b.width - x);
        x = Math.max(x + w, b.left + b.width);
        return { b, ml, w };
      });
      const total = cells.reduce((s, c) => s + c.w, 0);
      lines.push(`${ind}<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:0;table-layout:fixed;width:${u(total)};${mt ? `margin-top:${u(mt)};` : ''}">`);
      lines.push(`${ind}  <tr>`);
      for (const c of cells) lines.push(`${ind}    <td style="padding:0;border:0;vertical-align:top;width:${u(c.w)};overflow:visible">${el(c.b, c.ml)}</td>`);
      lines.push(`${ind}  </tr>`);
      lines.push(`${ind}</table>`);
    }
    prevBottom = row.top + Math.max(...row.items.map((b) => b.top - row.top + b.height));
  }
  return { lines, first, prevBottom };
}

/** 계획에 h2 가 없을 때 대신 h2 로 올려도 되는 글자 — 짧은 한두 줄. 연락처·안내 같은 문단은 제목이 아니다 (8-2 1항) */
export const headingLike = (t: TextInfo) => t.lines.filter((l) => l.trim()).length <= 2 && t.text.replace(/\s+/g, '').length <= 30;

/**
 * 사진 띠 경계가 이미지로 남길 글자를 가로지르면 띠 끝을 글자 밖으로 당긴다 — 반쯤 걸친 글자는 사진 띠 alt 에도, 배경의 <img alt> 로도
 * 못 들어가 alt 없이 배경에 구워졌다 (2026-11-30). 글자는 배경 쪽에서 제 <img alt>(제목이면 <hN>)가 된다.
 * 당기면 띠가 거의 없어질 때만 반대로 띠를 늘려 글자를 품는다 (그 글자는 사진 띠 alt 에 붙는다)
 */
export function fitPhoto<P extends { y0: number; y1: number }>(p: P, kept: TextInfo[], sec: { y0: number; y1: number }): P {
  let { y0, y1 } = p;
  for (let pass = 0; pass < 3; pass++) {
    const cross = kept.filter((t) => (t.b[1] < y0 && t.b[3] > y0) || (t.b[1] < y1 && t.b[3] > y1));
    if (!cross.length) break;
    for (const t of cross) {
      const top = t.b[1] < y0 && t.b[3] > y0;
      const n0 = top ? Math.ceil(t.b[3]) : y0;
      const n1 = top ? y1 : Math.floor(t.b[1]);
      if (n1 - n0 >= 20) [y0, y1] = [n0, n1];
      else [y0, y1] = [Math.max(sec.y0, Math.min(y0, Math.floor(t.b[1]))), Math.min(sec.y1, Math.max(y1, Math.ceil(t.b[3])))];
    }
  }
  return { ...p, y0, y1 };
}

/** 배경 구간 [a,b) 를 세로 maxH(기본 3000px) 이하 조각으로. 자르는 위치는 글자 bounds 가 걸치지 않는 곳 */
function splitBg(a: number, b: number, texts: TextInfo[], maxH = BG_MAX_H): number[] {
  const cuts = [a];
  let y = a;
  const crosses = (cy: number) => texts.some((t) => t.b[1] < cy && t.b[3] > cy);
  while (b - y > maxH) {
    let cut = -1;
    for (let cy = y + maxH; cy >= y + Math.min(1000, Math.floor(maxH / 2)); cy--) {
      if (!crosses(cy)) {
        cut = cy;
        break;
      }
    }
    if (cut < 0) break; // 걸치지 않는 곳이 없으면 그대로 (경고)
    cuts.push(cut);
    y = cut;
  }
  cuts.push(b);
  return cuts;
}

export interface Strip {
  y0: number;
  y1: number;
  /** 이 띠에 든 글자 (위→아래, 왼→오) */
  alt: string;
  /** 띠 글자가 모두 제목이면 그 단계 (2·3·4) */
  level?: number;
}

/**
 * 오픈마켓 섹션 이미지를 띠로 나눈다 (2026-11-27). 제목 글자(계획의 headings, 섹션에 2단계가 없으면 가장 큰 글자) 위·아래
 * 빈 줄에서 자르고, 띠마다 그 띠의 글자만 alt 로 — 한 장에 섹션 글자를 모두 몰아 넣던 것보다 검색·AI 가 문단·제목을 구분한다.
 * 자르는 줄은 어떤 글자 상자도 지나지 않는 곳만 (그런 곳이 없으면 그 제목은 띠를 나누지 않는다). 이어 붙이면 섹션 이미지와 같다
 */
/**
 * 글자 읽는 순서 — 칸(가로로 겹치는 글자 묶음)이 둘 이상 나란하고 그중 하나라도 글자가 둘 이상 쌓여 있으면 칸 구조로 본다.
 * 여러 칸에 걸친 넓은 글자(칸들 위 제목·아래 안내)는 칸들보다 위면 먼저, 아래면 나중. 칸 구조가 아니면 fallback 순서
 */
export function readingOrder(ts: TextInfo[], fallback: (p: TextInfo, q: TextInfo) => number): TextInfo[] {
  if (ts.length < 3) return [...ts].sort(fallback);
  const left = Math.min(...ts.map((t) => t.b[0]));
  const right = Math.max(...ts.map((t) => t.b[2]));
  const wideOf = (t: TextInfo) => t.b[2] - t.b[0] > (right - left) * 0.5;
  const narrow = ts.filter((t) => !wideOf(t));
  // 가로 구간이 겹치거나 글자 높이만큼도 안 떨어진 것끼리 한 칸 — 번호 원과 바로 옆 이름(포트 1 · 전원 버튼)은 한 칸에서 같은 줄로 읽힌다
  // 기준은 글자 크기(여러 줄 상자 높이가 아니라) — 번호 원~이름 15~16px (ZGX 포트 표) 은 붙고, 카드 사이 41~61px (ZGX Quick Start) 은 나뉘게
  const sizes = narrow.map((t) => t.size || t.b[3] - t.b[1]).sort((a, b) => a - b);
  const gap = Math.max(16, (sizes[sizes.length >> 1] ?? 0) * 1.5);
  const cols: { x0: number; x1: number; items: TextInfo[] }[] = [];
  for (const t of [...narrow].sort((p, q) => p.b[0] - q.b[0])) {
    const c = cols.find((k) => t.b[0] < k.x1 + gap && t.b[2] > k.x0 - gap);
    if (c) {
      c.items.push(t);
      c.x0 = Math.min(c.x0, t.b[0]);
      c.x1 = Math.max(c.x1, t.b[2]);
    } else cols.push({ x0: t.b[0], x1: t.b[2], items: [t] });
  }
  if (cols.length < 2 || !cols.some((c) => c.items.length >= 2)) return [...ts].sort(fallback);
  const gridTop = Math.min(...narrow.map((t) => t.b[1]));
  // 칸 안: 위→아래, 세로로 겹치는 같은 줄은 왼→오
  const byY = (p: TextInfo, q: TextInfo) => (p.b[1] < q.b[3] && q.b[1] < p.b[3] ? p.b[0] - q.b[0] : p.b[1] - q.b[1]);
  const wide = ts.filter(wideOf).sort(byY);
  return [
    ...wide.filter((t) => t.b[1] < gridTop),
    ...cols.sort((a, b) => a.x0 - b.x0).flatMap((c) => c.items.sort(byY)),
    ...wide.filter((t) => t.b[1] >= gridTop),
  ];
}

export function sectionStrips(
  sec: { y0: number; y1: number },
  st: TextInfo[],
  all: TextInfo[],
  headings: Record<string, number>,
  maxH = BG_MAX_H,
  /** 글자 묶음 사이 빈 줄마다도 자른다 (게시판 글, 2026-11-30 사용자 요청 「텍스트 그룹별로 더 상세하게」) */
  fine = false,
): { strips: Strip[]; autoH2?: TextInfo } {
  const levelOf = new Map<number, number>();
  for (const t of st) {
    const lv = headings[String(t.id)];
    if (lv === 2 || lv === 3 || lv === 4) levelOf.set(t.id, lv);
  }
  let autoH2: TextInfo | undefined;
  if (st.length && ![...levelOf.values()].includes(2)) {
    autoH2 = st.reduce((a, b) => (b.size > a.size ? b : a));
    levelOf.set(autoH2.id, 2);
  }
  const crosses = (cy: number) => all.some((t) => t.b[1] < cy && t.b[3] > cy);
  // 이보다 얇은 띠는 만들지 않는다 — 나란히 놓인 제목 둘 사이에 1~2px 띠가 생기던 것 (2026-11-27 ZGX 시뮬레이션)
  const MIN = 40;
  const cuts = new Set<number>([sec.y0, sec.y1]);
  // 자르는 기준은 h2·h3 만 (h4 까지 자르면 띠가 너무 잘게 나뉜다 — h4 글자는 들어간 띠의 alt 에 남는다)
  for (const h of st.filter((t) => (levelOf.get(t.id) ?? 9) <= 3)) {
    // 위: 제목 위쪽 가장 가까운 다른 글자 아래 끝과의 가운데, 아래: 아래쪽 가장 가까운 글자 위 끝과의 가운데 (없으면 섹션 끝 쪽 여유 절반)
    const above = Math.max(sec.y0, ...all.filter((t) => t !== h && t.b[3] <= h.b[1]).map((t) => t.b[3]));
    const below = Math.min(sec.y1, ...all.filter((t) => t !== h && t.b[1] >= h.b[3]).map((t) => t.b[1]));
    for (const cy of [Math.round((above + h.b[1]) / 2), Math.round((h.b[3] + below) / 2)]) {
      if (cy - sec.y0 >= MIN && sec.y1 - cy >= MIN && !crosses(cy)) cuts.add(cy);
    }
  }
  if (fine) {
    // 내용 덩어리마다 자른다: 글자를 위→아래로 훑어, 앞 묶음 아래 끝과 다음 글자 위 끝 사이가 「두 글자 중 작은 행간의 0.9배(최소 20px) — 큰 숫자·제목은 행간이 커서 큰 쪽 기준이면 덩어리가 안 나뉨」 넘게 비면
    // 그 가운데에서 자른다. 숫자와 그 아래 설명(496GB — CPU Memory), 이어지는 문단처럼 줄 간격만큼 붙은 글자는 한 덩어리로 남는다 (2026-11-30 사용자 예시).
    // 나란한 칸(카드 여러 칸)은 다른 칸 글자가 걸치면(crosses) 자르지 않아 한 띠로 남는다
    const ts = all.filter((t) => t.text.trim() && t.b[3] > sec.y0 && t.b[1] < sec.y1).sort((a, b) => a.b[1] - b.b[1]);
    let bottom = -Infinity;
    let prevLead = 0;
    for (const t of ts) {
      if (bottom > -Infinity && t.b[1] - bottom >= Math.max(20, Math.min(prevLead, t.lineHeight || t.size * 1.3) * 0.9)) {
        const cy = Math.round((bottom + t.b[1]) / 2);
        if (cy - sec.y0 >= MIN && sec.y1 - cy >= MIN && !crosses(cy)) cuts.add(cy);
      }
      if (t.b[3] > bottom) {
        bottom = t.b[3];
        prevLead = t.lineHeight || t.size * 1.3;
      }
    }
  }
  // 앞 줄과 MIN 보다 가까운 줄은 버린다 (섹션 끝은 남기고 그 앞 줄을 버림)
  const sorted: number[] = [];
  for (const y of [...cuts].sort((a, b) => a - b)) {
    if (!sorted.length || y - sorted[sorted.length - 1] >= MIN) sorted.push(y);
    else if (y === sec.y1) sorted[sorted.length - 1] = y;
  }
  if (sorted.length < 2 || sorted[0] !== sec.y0) sorted.unshift(sec.y0);
  // 띠가 세로 제한(플랫폼 이미지 비율·기본 3000)을 넘으면 더 나눈다
  const ys: number[] = [sorted[0]];
  for (let i = 0; i < sorted.length - 1; i++) ys.push(...splitBg(sorted[i], sorted[i + 1], all, maxH).slice(1));
  // alt 가 너무 길면(ALT_MAX 자) 그 띠 안 가장 넓은 빈 줄에서 한 번 더 나눈다 — 덩어리가 커도 alt 를 읽기 좋은 길이로 (2026-11-30 사용자 요청).
  // 글자 레이어 하나가 길면(긴 문단) 더 못 나눈다
  if (fine) {
    const altLen = (a: number, b: number) => st.filter((t) => (t.b[1] + t.b[3]) / 2 >= a && (t.b[1] + t.b[3]) / 2 < b && !symbolOnly(t.text)).reduce((n, t) => n + altOf(t.text).length + 3, 0);
    for (let i = 0; i < ys.length - 1 && i < 400; i++) {
      const a = ys[i];
      const b = ys[i + 1];
      if (altLen(a, b) <= ALT_MAX) continue;
      const ts = all.filter((t) => t.text.trim() && t.b[3] > a && t.b[1] < b).sort((p, q) => p.b[1] - q.b[1]);
      let best: { cy: number; gap: number } | null = null;
      let bottom = -Infinity;
      for (const t of ts) {
        const gap = t.b[1] - bottom;
        const cy = Math.round((bottom + t.b[1]) / 2);
        if (bottom > -Infinity && gap >= 6 && cy - a >= MIN && b - cy >= MIN && !crosses(cy) && (!best || gap > best.gap)) best = { cy, gap };
        bottom = Math.max(bottom, t.b[3]);
      }
      if (best) {
        ys.splice(i + 1, 0, best.cy);
        i--; // 나눈 앞쪽 띠를 다시 본다
      }
    }
  }
  /** 자르는 기준 제목(h2·h3)이면 그 단계, 아니면 9 — h4 는 읽는 순서를 바꾸지 않는다 */
  const cutLevel = (t: TextInfo) => {
    const lv = levelOf.get(t.id) ?? 9;
    return lv <= 3 ? lv : 9;
  };
  // 글자 상자 가운데로 띠를 정한다 (섹션 밖으로 걸친 글자는 섹션 안으로 당겨 빠지지 않게)
  const mid = (t: TextInfo) => Math.min(sec.y1 - 0.5, Math.max(sec.y0, (t.b[1] + t.b[3]) / 2));
  const strips: Strip[] = [];
  for (let i = 0; i < ys.length - 1; i++) {
    const y0 = ys[i];
    const y1 = ys[i + 1];
    if (y1 - y0 < 1) continue;
    // 읽는 순서: 칸이 나란한 띠(카드 4칸·포트 번호와 이름·비교 열)는 칸마다 위→아래로 — 줄 단위로 읽으면 제목끼리·설명끼리 붙어 짝이 끊긴다
    // (2026-11-30 변환 이력 6개 화면 대조: 5개에서 같은 지적). 칸이 아니면 제목을 먼저, 그다음 위→아래, 왼→오
    const inside = readingOrder(
      st.filter((t) => mid(t) >= y0 && mid(t) < y1),
      (p, q) => cutLevel(p) - cutLevel(q) || p.b[1] - q.b[1] || p.b[0] - q.b[0],
    );
    // 기호뿐인 글자(×·✨)는 alt 에 넣지 않는다 — 「×」 만 남은 띠 alt 는 뜻이 없다 (2026-11-30)
    const alt = inside.filter((t) => !symbolOnly(t.text)).map((t) => altOf(t.text)).filter(Boolean).join(' · ');
    const lvls = inside.map((t) => levelOf.get(t.id));
    const level = inside.length && lvls.every((l) => l) ? Math.min(...(lvls as number[])) : undefined;
    strips.push({ y0, y1, alt, level });
  }
  return { strips, autoH2 };
}

function baseCss(p: string, W: number, usedFonts: Map<string, Set<number>>, target?: GodoTarget) {
  const wf = webFontCss(usedFonts);
  return [
    ...wf.imports,
    wf.faces.length ? `/* 웹폰트 (규칙 5절 표, 쓴 굵기만) */\n${wf.faces.join('\n')}` : '',
    `/* 최상위 폭·배율 (7-2·7-5) */\n${godoRootCss(p, W, target)}`,
    `/* 스킨 CSS 방어 + 기본값 */
.${p}{font-family:'Pretendard',${FALLBACK_FAMILY};word-break:keep-all;overflow-wrap:anywhere;text-align:left;line-height:1.2;letter-spacing:normal;text-transform:none;text-indent:0;font-weight:400;font-style:normal;font-size:16px;padding:0;border:0;font-kerning:normal;font-variant-ligatures:normal;font-feature-settings:normal;font-optical-sizing:auto}
.${p}.${p} *{box-sizing:border-box;margin:0;padding:0;border:0;font:inherit;color:inherit;letter-spacing:inherit;text-transform:inherit;text-decoration:none;vertical-align:baseline}
.${p} .${p}-s{display:block}
.${p} .${p}-sec{background-repeat:no-repeat;background-position:center top;display:flow-root}
.${p} .${p}-row{display:flex;align-items:flex-start}
.${p} .${p}-row>*{flex:none;white-space:nowrap}
.${p} img.${p}-img{display:block;width:100%;max-width:none;height:auto;float:none}
.${p}.${p} img.${p}-tx{display:block;max-width:none;height:auto;float:none}
.${p}.${p} h2,.${p}.${p} p{font-weight:inherit;font-size:inherit;color:inherit}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * 바로 위에 클리핑 마스크 레이어(그라데이션·사진 등)가 얹힌 텍스트 id — 글자색이 PSD 텍스트 값과 다르게 보인다.
 * summary.layers 는 아래→위 순서라 텍스트 다음 레이어가 clip 이면 그 텍스트에 클리핑된 것이다
 */
export function clippedTexts(summary: PsdSummary): Set<number> {
  const out = new Set<number>();
  summary.layers.forEach((l, i) => {
    // 같은 그룹 안의 바로 다음 레이어만 (그룹 마지막 텍스트 다음 레이어는 그룹 밖일 수 있음)
    const next = summary.layers[i + 1];
    if (l.kind === 'text' && next?.clip && next.path === l.path) out.add(l.id);
  });
  return out;
}

/** 바깥 폭 고정 대신 편집 영역 폭을 따른다 (max-width 금지 플랫폼 G마켓: width:860px 는 휴대폰에서 500px 넘침) — 되돌리기: false */
export const OPENMARKET_FLUID_WRAPPER = true;

/**
 * 오픈마켓: 섹션마다 한 장 이미지로 (대응 방식 「섹션 이미지」, 2026-11-25 결정) — 되돌리기: false (글자 HTML 방식).
 * 「글자만 이미지로 굽기」도 시험했지만(2026-11-25) 넘침·비율 어긋남이 그대로라 뺐다
 */
export const OPENMARKET_SECTION_IMAGE = true;
/**
 * 고도몰 게시판 글도 이미지 띠 방식 (사용자 결정 2026-11-30) — 게시판은 <style> 이 지워지고 글꼴을 스킨에 기대야 해서
 * 글자 방식은 글꼴·폭 차이로 어긋나기 쉽다. 오픈마켓처럼 띠 이미지 + 띠마다 alt(그 띠의 글자 전부) + 제목 띠는 <hN>, 띠는 글자 묶음마다 잘게 (sectionStrips fine)
 */
export const BOARD_SECTION_IMAGE = true;
export const BOARD_IMAGE_REASON = '게시판 글 이미지 띠에 들어간 글자';
/** 띠 alt 가 이 글자 수를 넘으면 띠를 한 번 더 나눈다 (sectionStrips fine) */
export const ALT_MAX = 120;
/** 오픈마켓도 내용 덩어리마다 띠를 나눈다 (2026-11-30 사용자 요청). G마켓·옥션처럼 이미지 장수 한도가 있으면 넘지 않을 때만 */
export const OPENMARKET_FINE_STRIPS = true;

/** 이미지에 남길 글자 id → 이유: 계획이 고른 것 + 자동(bakeHint·효과·칠 0%·표에 없는 폰트, 오픈마켓은 클리핑된 글자도) */
export function keepMap(summary: PsdSummary, plan: Plan, openmarket = false, board = false, /** 게시판 이미지 띠 방식인지 (meta.boardMode !== 'text') */ boardImage = BOARD_SECTION_IMAGE): Map<number, string> {
  const m = new Map<number, string>();
  for (const t of summary.texts) {
    const r = autoKeep(t);
    if (r) m.set(t.id, r);
  }
  // 고도몰 게시판 글은 <style> 이 지워져 웹폰트(@font-face·@import)를 못 불러온다 → 쇼핑몰 스킨이 불러오는 Pretendard 밖의 글꼴은 이미지로 (규칙 7-2-2, 2026-11-30)
  if (board && !openmarket)
    for (const t of summary.texts) {
      if (m.has(t.id) || !t.text.trim()) continue;
      const fonts = (t.runs?.length ? t.runs.filter((r) => r.text.trim()).map((r) => r.font) : [t.font]).filter(Boolean);
      const other = [...new Set(fonts.map((f) => webFontOf(f)?.family).filter((f): f is string => !!f && f !== 'Pretendard'))];
      if (other.length) m.set(t.id, `게시판 글은 웹폰트를 불러올 수 없음(${other.join(', ')}) — <style> 이 지워짐 (7-2-2)`);
    }
  // 고도몰은 클리핑된 글자를 background-clip:text 로 PSD 색 그대로 칠한다. 오픈마켓 에디터는 그 CSS 를 지울 수 있어 이미지로
  const clipped = clippedTexts(summary);
  if (openmarket) for (const id of clipped) if (!m.has(id)) m.set(id, '클리핑 마스크로 칠한 글자 (오픈마켓은 CSS 로 못 옮김)');
  // 섹션 이미지 모드: 글자가 전부 이미지에 들어가므로(글자는 alt 에 남음) HTML 글자 대조·겹침 경고에서 빠지도록 모두 '이미지에 남긴 글자'로 등록
  if (openmarket && OPENMARKET_SECTION_IMAGE) for (const t of summary.texts) if (!m.has(t.id) && t.text.trim()) m.set(t.id, '오픈마켓 섹션 이미지에 들어간 글자');
  if (board && !openmarket && boardImage) for (const t of summary.texts) if (!m.has(t.id) && t.text.trim()) m.set(t.id, BOARD_IMAGE_REASON);
  // 고도몰도 클리핑된 글자에 기울임·획·그림자·광선 등 효과가 더 걸리면 이미지로 (규칙 4절 표, 사용자 지시 2026-11-30).
  // 합성 이미지에는 PSD 가 그린 글자 획·효과가 들어 있어, 획이 가는 브라우저 글자 모양으로 칠하면 어긋나 얼룩져 보인다. 제목이면 <h2><img alt> 로 남는다
  if (!openmarket) for (const t of summary.texts) if (clipped.has(t.id) && !m.has(t.id)) {
    const r = clipFxReason(t);
    if (r) m.set(t.id, r);
  }
  // 고도몰은 효과 없는 클리핑 글자는 계획이 이미지로 남기라고 해도 실제 글자로 둔다 (규칙 4절 표, 사용자 지시 2026-11-23: 제목·검색 유지)
  for (const k of plan.keepInImage || []) if (!m.has(k.id) && (openmarket || !clipped.has(k.id))) m.set(k.id, k.reason || '계획에서 이미지로');
  return m;
}

/** 클리핑된 글자에 더 걸린 효과 — 있으면 이미지로 굽는 이유, 없으면 null (그라데이션만 칠한 글자는 background-clip 으로 그대로) */
// 글자 모양 밖·가장자리를 바꾸는 효과 (색만 바꾸는 색상·그라데이션·패턴 오버레이는 클리핑 이미지에 덮여 어긋날 것이 없어 뺀다)
const CLIP_FX_NAME: Record<string, string> = { dropShadow: '그림자', innerShadow: '내부 그림자', outerGlow: '광선', innerGlow: '내부 광선', bevel: '경사', satin: '새틴', stroke: '획' };
export function clipFxReason(t: TextInfo): string | null {
  const fx = [t.italic && '기울임', t.stroke && '획', t.glow && '광선', t.shadows?.length && '그림자', ...(t.fx ?? []).map((f) => CLIP_FX_NAME[f])].filter((x): x is string => !!x);
  return fx.length ? `클리핑 마스크로 칠한 글자에 효과(${[...new Set(fx)].join('·')})가 더 있어 글자로 옮기면 어긋남` : null;
}

/** 가로선 y 가 글자(빈 글자 제외)를 가로지르는지 */
const crossesCut = (t: TextInfo, y: number) => !!t.text.trim() && t.b[1] < y && t.b[3] > y;

/** y 에서 가장 가까운, 글자를 가로지르지 않는 가로 자름 위치 (같은 거리면 위쪽, [min, max] 안, 600px 까지). 이미 괜찮으면 y, 없으면 null */
export function clearCut(texts: TextInfo[], y: number, min: number, max: number): number | null {
  // 빈 글자는 한 번만 걸러 낸다 — 후보 줄(최대 1,200개)마다 모든 글자를 trim 하지 않게 (다시 계산할 때마다 섹션 경계마다 돈다)
  const live = texts.filter((t) => t.text.trim());
  const blocked = (c: number) => live.some((t) => t.b[1] < c && t.b[3] > c);
  if (!blocked(y)) return y;
  for (let d = 1; d <= 600; d++) {
    for (const c of [y - d, y + d]) if (c >= min && c <= max && !blocked(c)) return c;
  }
  return null;
}

/**
 * 계획의 섹션을 문서에 맞게 정리한다: 위→아래 정렬, 0~문서 높이로 자르기, 빈틈·겹침 없이 잇기, id 를 s00… 로 다시 매기기.
 * Claude 가 섹션을 조금 틀리게 줘도 글자가 빠지거나 두 번 나오지 않게. 사진 띠의 section 도 새 id 로 바꾼다
 */
function normalizeSections(plan: Plan, summary: PsdSummary, warnings: Check[]): { sections: Plan['sections']; photos: NonNullable<Plan['photos']> } {
  const H = summary.height;
  const src = (plan.sections || [])
    .filter((s) => Number.isFinite(s.y0) && Number.isFinite(s.y1))
    .map((s) => ({ ...s, y0: Math.max(0, Math.min(H, Math.round(s.y0))), y1: Math.max(0, Math.min(H, Math.round(s.y1))) }))
    .filter((s) => s.y1 > s.y0)
    .sort((a, b) => a.y0 - b.y0);
  if (!src.length) {
    warnings.push(warn('계획에 쓸 수 있는 섹션이 없어 문서 전체를 섹션 하나로 만들었습니다.', 'plan'));
    src.push({ id: 's00', name: '본문', y0: 0, y1: H });
  }
  // 경계 = 각 섹션의 시작 y (첫 섹션은 0, 끝은 문서 높이). 빈틈은 앞 섹션이 메우고, 겹치면 뒤 섹션 시작에서 끊는다
  const starts: number[] = [];
  src.forEach((s, i) => starts.push(i === 0 ? 0 : Math.max(s.y0, starts[i - 1] + 1)));
  const idMap = new Map<string, string>();
  let fixed = false;
  const sections = src.map((s, i) => {
    const y0 = starts[i];
    const y1 = i === src.length - 1 ? H : starts[i + 1];
    if (y0 !== s.y0 || y1 !== s.y1) fixed = true;
    const id = `s${String(i).padStart(2, '0')}`;
    if (!idMap.has(s.id)) idMap.set(s.id, id);
    return { id, name: (s.name || '').trim() || `섹션 ${i + 1}`, y0, y1 };
  });
  if (fixed) warnings.push(warn('계획의 섹션 경계에 빈틈·겹침이 있어 이어지게 고쳤습니다.', 'plan'));
  // 섹션 경계가 글자를 가로지르면 배경 이미지가 글자 중간에서 나뉜다 (예전엔 배경 블록이 overflow:hidden 이라 글자가 반쯤 잘려 보였다.
  // 2026-11-30 고도몰은 display:flow-root 로 바꿔 글자는 잘리지 않음 — 웹폰트 글자가 PSD 상자보다 커서 사진 띠 경계 위로 삐져나가면
  // 윗획이 잘려 「확보로」가 「왁모도」로 보였다, 게시판 HUAWEI) → 앞뒤 경계 사이에서 가장 가까운 빈 곳으로 경계를 옮긴다. 옮길 곳이 없을 때만 그대로 두고 알린다
  for (let i = 1; i < sections.length; i++) {
    const s = sections[i];
    const y = clearCut(summary.texts, s.y0, sections[i - 1].y0 + 1, s.y1 - 1);
    if (y == null) {
      const hit = summary.texts.find((t) => crossesCut(t, s.y0))!;
      warnings.push(warn(`${s.id} 시작 경계(y ${s.y0})가 글자 "${hit.text.trim().slice(0, 15)}"를 가로지릅니다 — 글자가 잘려 보일 수 있습니다.`, 'plan'));
    } else if (y !== s.y0) {
      sections[i - 1].y1 = y;
      s.y0 = y;
    }
  }
  const photos = (plan.photos || []).map((p) => {
    const sec = sections.find((s) => s.id === idMap.get(p.section)) ?? sections.find((s) => p.y0 >= s.y0 && p.y0 < s.y1) ?? sections[0];
    return { ...p, section: sec.id };
  });
  return { sections, photos };
}

/**
 * 구조 계획 + PSD 요약 → 섹션별 HTML·공통 CSS·자를 이미지 목록.
 * lsAdj: 텍스트 id → 자간 보정(em, lsAdjust.ts 가 PSD 폭과 실제 글자 폭을 재서 구함)
 */
export function generateMarkup(meta: GenerateMeta, summary: PsdSummary, plan0: Plan, lsAdj: Record<number, number> = {}, wraps: Record<number, number[]> = {}): CodegenResult {
  const W = summary.width;
  const goodomall = meta.channel !== 'openmarket';
  const warnings: Check[] = [];
  const norm = normalizeSections(plan0, summary, warnings);
  const plan: Plan = { ...plan0, sections: norm.sections, photos: norm.photos };
  // 접두사는 클래스·id·CSS 선택자에 그대로 들어가므로 형식을 지킨다 (6-1·7-2)
  const prefix = /^dp-[a-z0-9-]+$/.test(plan0.prefix || '') ? plan0.prefix : `dp-${(meta.slug || 'page').replace(/[^a-z0-9-]/g, '').slice(0, 24) || 'page'}`;
  if (prefix !== plan0.prefix) warnings.push(warn(`계획의 접두사 "${plan0.prefix}"가 형식(dp-영문소문자)에 맞지 않아 "${prefix}"로 바꿨습니다.`, 'plan'));
  plan.prefix = prefix;
  const base = imageBaseUrl(meta);
  // 오픈마켓은 px 고정이라 플랫폼 상세 폭보다 넓으면 잘린다 → 플랫폼 폭에 맞춰 모든 값을 비율대로 줄인다 (shared/markets.ts)
  const OW = goodomall ? W : marketWidth(meta.market, W);
  const omScale = OW / W;
  /** 고도몰 게시판 글 = 이미지 띠 방식 (BOARD_SECTION_IMAGE) */
  const boardStrips = goodomall && meta.target === 'board' && BOARD_SECTION_IMAGE && meta.boardMode !== 'text';
  // 플랫폼 출력 규칙 (max-width 금지·table 금지·이미지 세로 비율 — 규칙 원본 7-4)
  const rules = goodomall ? undefined : MARKETS[normMarket(meta.market ?? 'other')].rules;
  // 이미지 한 장 최대 세로 (PSD px): 기본 3000, 비율 제한이 있으면 가로 × 비율 이하
  const maxH = rules?.maxImgRatio ? Math.min(BG_MAX_H, Math.floor(W * rules.maxImgRatio)) : BG_MAX_H;
  // 오픈마켓 내용 덩어리 띠: 이미지 장수 한도(G마켓·옥션 100장)가 있으면 잘게 나눠도 넘지 않을 때만
  const omFine =
    !goodomall &&
    OPENMARKET_SECTION_IMAGE &&
    OPENMARKET_FINE_STRIPS &&
    (!rules?.maxImgRatio ||
      plan.sections.reduce((n, sec) => {
        const st = summary.texts.filter((t) => t.text.trim() && (t.b[1] + t.b[3]) / 2 >= sec.y0 && (t.b[1] + t.b[3]) / 2 < sec.y1);
        return n + sectionStrips(sec, st, summary.texts.filter((t) => t.text.trim() && t.b[2] > t.b[0]), plan.headings || {}, maxH, true).strips.length;
      }, 0) <= 95);
  const ctx: Ctx = {
    rules,
    goodomall,
    prefix,
    lsAdj,
    wraps,
    warnings,
    usedFonts: new Map(),
    tabStop: tabStopPx(summary.dpi),
    badges: badgeMap(summary),
    scale: omScale,
    u: goodomall
      ? (n) => {
          const v = r1(n);
          return v === 0 ? '0' : `calc(${v} * var(--u))`;
        }
      : (n) => `${r1(n * omScale)}px`, // 오픈마켓: 플랫폼 폭(예: 쿠팡 780)에 맞춰 비율대로 줄인 px
  };

  const keepReason = keepMap(summary, plan, !goodomall, meta.target === 'board', meta.boardMode !== 'text');
  // 게시판 글은 쇼핑몰 스킨의 Pretendard 에 기댄다 (7-2-2) — 아이티켓만 실측(100~900), 다른 쇼핑몰은 없으면 대체 글꼴로 줄 폭이 달라져 한 줄 글자가 넘칠 수 있다
  if (goodomall && meta.target === 'board' && meta.channel !== 'itket') warnings.push(warn(`이 쇼핑몰 게시판 스킨이 Pretendard 를 불러오는지 아직 확인하지 않았습니다 (아이티켓만 확인) — 게시판 글은 <style> 이 지워져 글꼴을 직접 못 불러옵니다. 첫 등록 후 글꼴·줄바꿈을 확인하세요 (7-2-2).`));
  const clipped = goodomall ? clippedTexts(summary) : new Set<number>();
  const usable = summary.texts.filter((t) => t.text.trim() && t.b[2] > t.b[0]);
  const htmlTexts = usable.filter((t) => !keepReason.has(t.id));
  const keptTexts = usable.filter((t) => keepReason.has(t.id));
  const kept: KeptText[] = keptTexts.map((t) => ({ id: t.id, text: altOf(t.text), reason: keepReason.get(t.id)! }));

  const images: PlanImage[] = [];
  const sections: SectionOut[] = [];
  let firstImg = true;
  const headings = plan.headings || {};

  for (const sec of plan.sections) {
    const sid = sec.id;
    // 오픈마켓: 섹션을 배경·글자가 합쳐진 이미지 한 장(또는 세로 제한에 맞춘 여러 장)으로 — 모든 크기가 이미지 비율로 줄어 휴대폰에서 잘리지 않는다 (7-5)
    // 글자는 alt 에 남긴다. 제목 줄 기준 띠로 나눠 제목 띠는 <hN> 로 감싸고 띠마다 그 띠 글자만 alt 로 (sectionStrips, 검색·AI 용 2026-11-27)
    if ((!goodomall && OPENMARKET_SECTION_IMAGE) || boardStrips) {
      // 띠 alt 는 글자 잉크 가운데가 든 섹션에 — 줄 위쪽(lineTop)으로 고르면 섹션 경계 바로 아래 큰 글자(행간이 큼)가 앞 섹션 마지막 띠 alt 에 붙고
      // 그림은 다음 섹션 띠에 있었다 (2026-11-30 Fury 「496GB」)
      const stInk = summary.texts.filter((t) => t.text.trim() && (t.b[1] + t.b[3]) / 2 >= sec.y0 && (t.b[1] + t.b[3]) / 2 < sec.y1);
      const { strips, autoH2 } = sectionStrips(sec, stInk, usable, headings, maxH, boardStrips || omFine);
      if (autoH2 && Object.keys(headings).length) warnings.push(warn(`${sid} ${sec.name}: 계획에 대제목(h2)이 없어 가장 큰 글자 "${autoH2.text.trim().slice(0, 20)}"를 h2 로 했습니다.`, 'plan'));
      const parts: string[] = [];
      strips.forEach((s, i) => {
        const file = `${sid}_bg${i + 1}.jpg`;
        // 띠 안 로고·아이콘의 뜻(○○ 로고·전화·메일, icons.ts)도 alt 에 — 글자만으로는 「HPE × HUAWEI」 로고 줄 같은 띠의 뜻이 빠진다 (2026-11-30)
        const icAlts = [...(summary.icons ?? []), ...(summary.inlineIcons ?? [])]
          .filter((ic) => ic.alt && (ic.b[1] + ic.b[3]) / 2 >= s.y0 && (ic.b[1] + ic.b[3]) / 2 < s.y1 && !s.alt.includes(ic.alt))
          .sort((a, b) => a.b[1] - b.b[1] || a.b[0] - b.b[0])
          .map((ic) => ic.alt);
        // 글자 없는 띠는 섹션 이름 — 11번가·G마켓·롯데온 가이드가 모든 이미지에 alt 값을 요구한다 (2026-11-27 에디터 시뮬레이션)
        const alt = [s.alt, ...new Set(icAlts)].filter(Boolean).join(' · ') || sec.name;
        images.push({ file, kind: 'bg', source: 'composite', x0: 0, y0: s.y0, x1: W, y1: s.y1 });
        // G마켓·옥션(ESM) 모바일 가이드: height 를 지우라고 권장 — height 속성이 있으면 height:auto 없이는 늘어나므로 둘 다 뺀다
        const img = ctx.rules?.noMaxWidth
          ? `<img src="${base}/${file}" alt="${escAttr(alt)}" width="${OW}" style="display:block;width:100%;border:0">`
          : `<img src="${base}/${file}" alt="${escAttr(alt)}" width="${OW}" height="${Math.round((s.y1 - s.y0) * omScale)}" style="display:block;width:100%;height:auto;border:0">`;
        // 제목 띠는 <hN> 로 감싼다 — 이미지 그대로라 안 깨지고, 검색·AI 는 alt 를 제목 글자로 읽는다 (8-2 1항). 에디터가 hN 을 지워도 이미지는 남는다
        parts.push(s.level ? `  <h${s.level} style="margin:0;padding:0">${img}</h${s.level}>` : `  ${img}`);
      });
      // 대제목 띠가 없는 섹션(글자 없는 사진 섹션 등)은 섹션 이름으로 묶는다 (8-2 1·2항)
      const named = strips.some((s) => s.level === 2) ? '' : ` aria-label="${escAttr(sec.name)}"`;
      sections.push({ id: sid, name: sec.name, html: [`<div class="${prefix}-${sid}"${named}>`, ...parts, '</div>'].join('\n'), css: '', notes: '', raw: '' });
      continue;
    }
    const inSec = (t: TextInfo) => t.baseline >= sec.y0 && t.baseline < sec.y1;
    const secTexts = htmlTexts.filter(inSec);
    // 글자 상자 안 공백 자리 아이콘 → 그 글자 줄 안 <img> (고도몰만 — 오픈마켓은 섹션 통이미지). 이미지는 실제로 넣은 것만 등록
    let icn = 0;
    const inlineFiles = new Map<InlineIcon, string>();
    ctx.inlineFor = new Map();
    ctx.inlineUsed = new Set();
    if (goodomall)
      for (const ic of summary.inlineIcons ?? []) {
        if (!secTexts.some((t) => t.id === ic.host)) continue;
        icn++;
        const file = `${sid}_ico${icn}-${txtSlug(ic.alt || (/[a-z]{3}/i.test(ic.name) ? ic.name : 'icon'))}.${ic.ext}`;
        inlineFiles.set(ic, file);
        const list = ctx.inlineFor.get(ic.host) ?? [];
        list.push({ ic, src: `${base}/${file}` });
        ctx.inlineFor.set(ic.host, list);
      }
    const all = secTexts.map((t) => textBox(t, ctx));
    for (const [ic, file] of inlineFiles)
      if (ctx.inlineUsed.has(ic)) images.push({ file, kind: 'ico', source: 'composite', x0: ic.b[0], y0: ic.b[1], x1: ic.b[2], y1: ic.b[3], alt: ic.alt });
    const inlineUsed = ctx.inlineUsed;
    const inlineTextIds = new Set([...inlineUsed].map((ic) => ic.textId).filter((x): x is number => x != null));
    // 클리핑된 글자: 글자 상자 영역의 PSD 원본 합성을 배경으로 깔고 글자 모양으로만 보이게 (글자는 HTML 그대로 — 제목·검색 유지)
    let tn = 0;
    for (const bx of all) {
      if (!clipped.has(bx.t.id)) continue;
      tn++;
      const x0 = Math.max(0, Math.floor(bx.left));
      const y0 = Math.max(0, Math.floor(bx.top));
      const x1 = Math.min(W, Math.ceil(bx.left + bx.width));
      const y1 = Math.min(summary.height, Math.ceil(bx.top + bx.height));
      if (x1 <= x0 || y1 <= y0) continue;
      const file = `${sid}_txt${tn}-${txtSlug(bx.t.text)}.jpg`;
      images.push({ file, kind: 'txt', source: 'composite', x0, y0, x1, y1, alt: altOf(bx.t.text) });
      Object.assign(bx.style, {
        color: 'transparent',
        '-webkit-text-fill-color': 'transparent',
        'background-image': `url('${base}/${file}')`,
        'background-repeat': 'no-repeat',
        'background-size': `${ctx.u(x1 - x0)} ${ctx.u(y1 - y0)}`,
        'background-position': `${ctx.u(x0 - bx.left)} ${ctx.u(y0 - bx.top)}`,
        '-webkit-background-clip': 'text',
        'background-clip': 'text',
        // text-shadow 는 글자 배경 위에 그려져 PSD 색을 덮는다 → 클리핑된 글자는 그림자 없이
        'text-shadow': null,
      });
    }

    // 제목: 계획의 단계, 섹션에 2단계가 없으면 가장 큰 글자를 h2 로 (8-2 1항)
    // 이미지에 남긴 글자도 단계를 받는다 — 제목이면 <hN><img alt="원문"></hN> 으로 나가므로, 그 다음 글자가 대신 h2 가 되지 않게 (2026-11-30)
    const levelOf = new Map<number, number>();
    for (const t of [...secTexts, ...keptTexts.filter(inSec)]) {
      const lv = headings[String(t.id)];
      if (lv) levelOf.set(t.id, lv);
    }
    // 계획이 이미지로 남기려던 클리핑 글자(제품명 제목 등)를 실제 글자로 되돌렸고 섹션에서 가장 큰 글자면 대제목으로 (원래 h2 는 소제목으로)
    const biggest = secTexts.length ? secTexts.reduce((a, b) => (b.size > a.size ? b : a)) : null;
    if (biggest && goodomall && clipped.has(biggest.id) && (plan.keepInImage || []).some((k) => k.id === biggest.id) && levelOf.get(biggest.id) !== 2) {
      for (const [id, lv] of levelOf) if (lv === 2) levelOf.set(id, 3);
      levelOf.set(biggest.id, 2);
    }
    // 대신 고르는 h2 는 제목 모양(짧은 한두 줄)인 글자만 — 연락처·안내 문단을 제목으로 올리지 않는다. 없으면 h2 없이 섹션 이름(aria-label)으로 묶는다
    const fallback = ![...levelOf.values()].includes(2) ? secTexts.filter(headingLike) : [];
    if (fallback.length) {
      const big = fallback.reduce((a, b) => (b.size > a.size ? b : a));
      levelOf.set(big.id, 2);
      if (Object.keys(headings).length) warnings.push(warn(`${sid} ${sec.name}: 계획에 대제목(h2)이 없어 가장 큰 글자 "${big.text.trim().slice(0, 20)}"를 h2 로 했습니다.`, 'plan'));
    }
    const hid = `${prefix}-${sid}`;
    let idDone = false;
    const tagOf = (b: Box) => {
      const lv = levelOf.get(b.t.id);
      if (lv === 2) {
        const attrs = idDone ? '' : ` id="${hid}"`;
        idDone = true;
        return { tag: 'h2', attrs };
      }
      if (lv === 3 || lv === 4) return goodomall ? { tag: 'p', attrs: ` role="heading" aria-level="${lv}"` } : { tag: `h${lv}`, attrs: '' }; // 7-2-1: 고도몰은 h3 금지
      return { tag: 'p', attrs: '' };
    };

    // 사진 띠: 섹션 안으로 자르고, HTML 글자와 겹치면 빼서 배경으로 둔다 (겹치면 글자가 두 번 보임)
    const photos = (plan.photos || [])
      .filter((p) => p.section === sid)
      .map((p) => fitPhoto({ ...p, y0: Math.max(sec.y0, Math.round(p.y0)), y1: Math.min(sec.y1, Math.round(p.y1)) }, keptTexts, sec))
      .filter((p) => {
        if (p.y1 - p.y0 < 20) return false;
        const hit = secTexts.concat(htmlTexts.filter((t) => !inSec(t))).filter((t) => !(t.b[3] <= p.y0 || t.b[1] >= p.y1));
        if (hit.length) {
          warnings.push(warn(`${sid} 사진 "${p.role}"(y ${p.y0}~${p.y1})이 글자 "${hit[0].text.trim().slice(0, 15)}"와 겹쳐 배경으로 처리했습니다.`, 'plan'));
          return false;
        }
        return true;
      })
      .sort((a, b) => a.y0 - b.y0)
      // 사진 띠끼리 겹치면 뒤 띠를 앞 띠 끝에서 시작 (두 번 그려지고 아래가 밀리는 것 방지)
      .reduce<typeof norm.photos>((acc, p) => {
        const prev = acc[acc.length - 1];
        const y0 = prev ? Math.max(p.y0, prev.y1) : p.y0;
        if (p.y1 - y0 >= 20) acc.push({ ...p, y0 });
        else if (prev) warnings.push(warn(`${sid} 사진 "${p.role}"이 앞 사진과 겹쳐 뺐습니다.`, 'plan'));
        return acc;
      }, []);

    // 블록 나누기: 사진 띠 사이 구간 = 배경+글자 (3000px 넘으면 더 나눔)
    type Block = { type: 'bg'; y0: number; y1: number; boxes: Box[]; file: string } | { type: 'img'; y0: number; y1: number; file: string; alt: string };
    const blocks: Block[] = [];
    let y = sec.y0;
    let k = 0;
    let j = 0;
    const used = new Set<Box>();
    const pushBg = (a: number, b: number) => {
      const cuts = splitBg(a, b, usable, maxH);
      if (cuts.length === 2 && b - a > maxH) warnings.push(warn(`${sid}: 글자가 이어져 있어 배경을 ${maxH}px 이하로 나누지 못했습니다 (세로 ${b - a}px).`));
      for (let i = 0; i < cuts.length - 1; i++) {
        const c0 = cuts[i];
        const c1 = cuts[i + 1];
        const boxes = all.filter((bx) => !used.has(bx) && bx.t.baseline >= c0 && bx.t.baseline < c1);
        boxes.forEach((bx) => used.add(bx));
        k++;
        blocks.push({ type: 'bg', y0: c0, y1: c1, boxes, file: `${sid}_bg${k}.jpg` });
      }
    };
    for (const p of photos) {
      if (p.y0 > y) pushBg(y, p.y0);
      j++;
      const role = (p.role || 'photo').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'photo'; // 하이픈 여러 개는 하나로 (6-1 파일명 규칙)
      // 사진 띠 안에 이미지로 남긴 글자가 있으면 alt 에 원문을 덧붙인다 (구운 글자는 alt 에 빠짐없이, 8-2 3항)
      // 한 글자짜리 번호 라벨(1·2·3…)은 정보가 없어 빼고, alt 에 이미 있는 문구도 다시 넣지 않는다
      const baseAlt = p.alt || sec.name;
      const inPhoto = keptTexts
        .filter((t) => t.b[1] >= p.y0 && t.b[3] <= p.y1)
        .map((t) => altOf(t.text))
        .filter((s) => s.replace(/\s/g, '').length >= 2 && !baseAlt.includes(s));
      const alt = inPhoto.length ? `${baseAlt} — ${[...new Set(inPhoto)].join(' · ')}` : baseAlt;
      // 세로 3000px 넘는 사진 띠는 같은 높이로 나눈다 (용량·업로드 한도, 규칙 6절). alt 는 첫 조각에, 이어지는 조각은 같은 사진이라 빈 alt
      const parts = Math.ceil((p.y1 - p.y0) / maxH);
      for (let q = 0; q < parts; q++) {
        const a = Math.round(p.y0 + ((p.y1 - p.y0) * q) / parts);
        const b = Math.round(p.y0 + ((p.y1 - p.y0) * (q + 1)) / parts);
        blocks.push({ type: 'img', y0: a, y1: b, file: `${sid}_img${j}-${role}${q ? `-${q + 1}` : ''}.${photoExt(summary.layers, a, b, W)}`, alt: q ? '' : alt });
      }
      y = p.y1;
    }
    if (sec.y1 > y) pushBg(y, sec.y1);
    // 사진 띠 안에 기준선이 있는 글자(위에서 걸러져 없어야 정상)는 바로 앞 배경 블록에 붙인다
    const orphans = all.filter((bx) => !used.has(bx));
    if (orphans.length) {
      const bgs = blocks.filter((b): b is Extract<Block, { type: 'bg' }> => b.type === 'bg');
      for (const bx of orphans) {
        const target = bgs.filter((b) => b.y0 <= bx.t.baseline).pop() ?? bgs[0];
        if (target) target.boxes.push(bx);
        else warnings.push(warn(`${sid}: 글자 "${bx.t.text.trim().slice(0, 15)}"를 놓을 배경 블록이 없어 빠졌습니다 (섹션 전체가 사진 띠).`, 'plan'));
      }
    }

    const out: string[] = [];
    out.push(`<!-- ${sid} ${sec.name.replace(/--+/g, '-').replace(/[<>]/g, '')} -->`);
    // 섹션 여는 태그는 블록을 다 그린 뒤 채운다 — h2(id) 가 실제로 나갔을 때만 aria-labelledby, 아니면 섹션 이름 aria-label
    const openAt = out.push('') - 1;
    for (const blk of blocks) {
      const url = `${base}/${blk.file}`;
      const h = blk.y1 - blk.y0;
      if (blk.type === 'img') {
        images.push({ file: blk.file, kind: 'img', source: 'composite', x0: 0, y0: blk.y0, x1: W, y1: blk.y1, alt: blk.alt });
        const lazy = firstImg ? 'loading="eager" fetchpriority="high"' : 'loading="lazy" decoding="async"';
        firstImg = false;
        out.push(
          goodomall
            ? `  <img class="${prefix}-img" src="${url}" alt="${escAttr(blk.alt)}" width="${W}" height="${h}" ${lazy} draggable="false">`
            : `  <img src="${url}" alt="${escAttr(blk.alt)}" width="${OW}" height="${Math.round(h * omScale)}" style="display:block;width:100%;${rules?.noMaxWidth ? '' : `max-width:${OW}px;`}height:auto;border:0">`,
        );
        continue;
      }
      // 배경: 글자 뺀 합성. 이미지에 남길 글자는 그 영역을 PSD 원본 합성에서 잘라 <img alt="원문"> 으로 같은 자리에 둔다 (4절·8-2 3항:
      // 구운 글자는 alt 에 원문). HTML 글자와 겹치거나 블록 경계에 걸리면 이미지로 못 빼므로 예전처럼 배경에 덧그린다(alt 없음 — 경고)
      const patches: [number, number, number, number][] = [];
      for (const t of keptTexts) {
        if (inlineTextIds.has(t.id)) continue; // 글자 줄 안 아이콘으로 넣었다
        // 효과(그림자·획·광선)는 bounds 밖으로 퍼진다 → 그만큼 넓게 덧그린다
        const fxPad = Math.max(0, ...(t.shadows || []).map((sh) => Math.max(Math.abs(sh.x), Math.abs(sh.y)) + sh.blur * 1.5), (t.fx || []).some((f) => ['stroke', 'outerGlow'].includes(f)) ? t.size * 0.5 : 0);
        const pad = Math.ceil(Math.max(6, t.size * 0.3, fxPad + 4));
        let px0 = Math.max(0, t.b[0] - pad);
        let py0 = Math.max(blk.y0, t.b[1] - pad);
        let px1 = Math.min(W, t.b[2] + pad);
        let py1 = Math.min(blk.y1, t.b[3] + pad);
        // 여백(효과 폭 포함)이 옆 HTML 글자에 닿으면 그쪽 가장자리만 그 글자 앞까지 자른다 — 여백 때문에 alt 를 잃지 않게 (2026-11-30).
        // 글자 본체끼리 겹칠 때만 진짜 겹침
        const hits = (o: TextInfo) => !(o.b[2] <= px0 || o.b[0] >= px1 || o.b[3] <= py0 || o.b[1] >= py1);
        for (const o of htmlTexts.filter(hits)) {
          if (o.b[1] >= t.b[3]) py1 = Math.min(py1, Math.floor(o.b[1]));
          else if (o.b[3] <= t.b[1]) py0 = Math.max(py0, Math.ceil(o.b[3]));
          else if (o.b[0] >= t.b[2]) px1 = Math.min(px1, Math.floor(o.b[0]));
          else if (o.b[2] <= t.b[0]) px0 = Math.max(px0, Math.ceil(o.b[2]));
        }
        if (px1 <= px0 || py1 <= py0) continue;
        const clash = htmlTexts.find(hits);
        // 글자는 이웃 블록에 있고 여백·효과만 이 블록에 걸친 경우: 효과가 있으면 그 부분만 조용히 덧그리고 넘어간다 (경고·<img> 는 글자가 있는 블록에서)
        if (t.b[3] <= blk.y0 || t.b[1] >= blk.y1) {
          if (fxPad && !clash) patches.push([px0, py0, px1, py1]);
          continue;
        }
        // 글자 본체가 블록 안이면 <img alt> 로 뺀다 — 여백은 위에서 블록 안으로 잘라 두었다 (섹션 경계가 글자에 가까워도 alt 를 잃지 않게)
        const inside = t.b[1] >= blk.y0 && t.b[3] <= blk.y1;
        // 기호뿐인 글자(📞·✉·✨ 등)는 아이콘 이미지(ico)로 — 배경에 구우면 옆 HTML 글자와 따로 놀고, 「전화」「메일」 뜻이 사라진다 (2026-11-30).
        // 뜻을 아는 기호는 alt 에 뜻, 장식 기호(✨·×)는 alt="" (8-2 3항)
        if (!clash && inside && symbolOnly(t.text)) {
          icn++;
          const alt = symbolAlt(t.text);
          const file = `${sid}_ico${icn}-${txtSlug(alt || 'deco')}.png`;
          images.push({ file, kind: 'ico', source: 'composite', x0: px0, y0: py0, x1: px1, y1: py1, alt });
          blk.boxes.push({ t, top: py0, left: px0, width: px1 - px0, height: py1 - py0, size: t.size, html: '', style: {}, img: { src: `${base}/${file}`, alt } });
          continue;
        }
        if (!clash && inside) {
          tn++;
          const file = `${sid}_txt${tn}-${txtSlug(t.text)}.jpg`;
          const alt = altOf(t.text);
          images.push({ file, kind: 'txt', source: 'composite', x0: px0, y0: py0, x1: px1, y1: py1, alt });
          blk.boxes.push({ t, top: py0, left: px0, width: px1 - px0, height: py1 - py0, size: t.size, html: '', style: {}, img: { src: `${base}/${file}`, alt } });
          continue;
        }
        patches.push([px0, py0, px1, py1]);
        // 기호뿐인 아이콘(📞 등)은 배경에 그려도 잃는 정보가 없다 → 경고하지 않는다
        if (symbolOnly(t.text)) continue;
        if (clash) warnings.push(warn(`이미지에 남긴 "${t.text.trim().slice(0, 12)}" 영역이 HTML 글자 "${clash.text.trim().slice(0, 12)}"와 겹쳐 배경에 그렸습니다 — 이 글자는 alt 가 없고, 겹친 글자가 두 번 보일 수 있습니다.`, 'plan'));
        else warnings.push(warn(`이미지에 남긴 "${t.text.trim().slice(0, 12)}"가 배경 경계에 걸려 배경에 그렸습니다 — 이 글자는 HTML 에 alt 가 없습니다.`, 'plan'));
      }
      // 따로 뽑는 아이콘 (워커가 배경에서 지운 것, src/lib/psd/icons.ts): 블록 안에 온전히 있고 HTML 글자·다른 이미지와 겹치지 않으면 <img alt> 로,
      // 아니면(블록 경계·사진 띠에 걸침 등) 원본 합성을 덧그려 배경에 되살린다 — 어느 쪽이든 아이콘이 빠지지 않는다
      for (const ic of summary.inlineIcons ?? []) {
        if (!ic.ids?.length || inlineUsed.has(ic)) continue; // 기호 글자 아이콘은 원래 배경에 없다 (이미지로 남길 글자 쪽에서 처리)
        const [x0, y0, x1, y1] = ic.b;
        if (y1 > blk.y0 && y0 < blk.y1) patches.push([x0, Math.max(y0, blk.y0), x1, Math.min(y1, blk.y1)]);
      }
      for (const ic of summary.icons ?? []) {
        const [x0, y0, x1, y1] = ic.b;
        if (y1 <= blk.y0 || y0 >= blk.y1) continue;
        const over = (b: [number, number, number, number]) => !(b[2] <= x0 || b[0] >= x1 || b[3] <= y0 || b[1] >= y1);
        const clash = htmlTexts.some((o) => over(o.b)) || blk.boxes.some((bx) => bx.img && over([bx.left, bx.top, bx.left + bx.width, bx.top + bx.height]));
        if (clash || y0 < blk.y0 || y1 > blk.y1) {
          patches.push([x0, Math.max(y0, blk.y0), x1, Math.min(y1, blk.y1)]);
          continue;
        }
        icn++;
        const file = `${sid}_ico${icn}-${txtSlug(ic.alt || (/[a-z]{3}/i.test(ic.name) ? ic.name : 'icon'))}.${ic.ext ?? 'png'}`;
        images.push({ file, kind: 'ico', source: 'composite', x0, y0, x1, y1, alt: ic.alt });
        const pseudo = { id: -ic.ids[0], text: ic.alt, lines: [ic.alt], b: ic.b, size: y1 - y0, baseline: y1, lineTop: y0 } as unknown as TextInfo;
        blk.boxes.push({ t: pseudo, top: y0, left: x0, width: x1 - x0, height: y1 - y0, size: y1 - y0, html: '', style: {}, img: { src: `${base}/${file}`, alt: ic.alt } });
      }
      images.push({ file: blk.file, kind: 'bg', source: 'notext', x0: 0, y0: blk.y0, x1: W, y1: blk.y1, ...(patches.length ? { patches } : {}) });
      blk.boxes.forEach((bx) => (bx.top -= blk.y0));
      const r = emitRows(blk.boxes, ctx, tagOf, '    ');
      // 마지막 줄 상자가 블록 높이보다 내려오면 다음 블록이 밀린다 → 넘친 만큼 아래 여백을 당긴다
      const over = r.prevBottom - h;
      // 배경 세로 크기는 min-height 와 같은 식으로 적는다 — `100% auto` 는 폭×비율로 따로 계산돼 소수점 반올림 차이(0.x~1px)로
      // 블록 이음매에 흰 줄이 생기고, `100% 100%` 는 글자가 넘쳐 블록이 커지면(over>0) 배경이 세로로 늘어난다 (2026-11-27, 규칙 7-2)
      // 단, 오픈마켓은 래퍼 폭이 화면 따라 줄어든다(ESM width:100%, 나머지 max-width:OWpx) — 세로만 px 로 고정하면 좁은 화면에서
      // 배경이 가로로만 눌려 찌그러지므로 비율 유지(100% auto). 세로 고정은 calc(var(--u)) 로 폭과 함께 줄어드는 고도몰만
      const hu = ctx.u(h);
      const fluidOm = !goodomall;
      const bgStyle = `${over > 0 ? `margin-bottom:${ctx.u(-over)};` : ''}background-image:url('${url}');background-size:100% ${fluidOm ? 'auto' : hu};min-height:${hu};padding-top:${ctx.u(r.first)}`;
      // 고도몰은 나머지(no-repeat·위치·overflow)를 공통 CSS .-sec 에, 오픈마켓은 <style> 을 못 써서 인라인으로
      out.push(
        goodomall
          ? `  <div class="${prefix}-sec" style="${bgStyle}">`
          : `  <div style="background-repeat:no-repeat;background-position:center top;overflow:hidden;box-sizing:border-box;${bgStyle}">`,
      );
      out.push(...r.lines);
      out.push('  </div>');
    }
    const named = ` aria-label="${escAttr(sec.name)}"`;
    out[openAt] = goodomall ? `<section class="${prefix}-s"${idDone ? ` aria-labelledby="${hid}"` : named}>` : `<div class="${prefix}-${sid}"${idDone ? '' : named}>`;
    out.push(goodomall ? '</section>' : '</div>');
    sections.push({ id: sid, name: sec.name, html: out.join('\n'), css: '', notes: '', raw: '' });
  }

  // 문서 첫 <img> 는 첫 화면 — 지연 로딩하지 않는다 (8-2 11항). 배경 블록 안 이미지 글자처럼 사진 띠보다 먼저 나오는 이미지도 포함
  const firstSec = sections.find((s) => /<img\b/.test(s.html));
  if (firstSec) firstSec.html = firstSec.html.replace(/<img\b[^>]*>/, (tag) => tag.replace('loading="lazy" decoding="async"', 'loading="eager" fetchpriority="high"'));

  // G마켓·옥션(ESM): 상세 이미지 최대 100장 [공식 가이드] — 섹션 이미지를 띠로 나누면 장수가 는다
  if (rules?.maxImgRatio && images.length > 100) warnings.push(warn(`이미지가 ${images.length}장입니다 — G마켓·옥션은 최대 100장입니다 (7-4). 섹션을 합치거나 제목 수를 줄여 주세요.`));

  const style = goodomall ? baseCss(prefix, W, ctx.usedFonts, meta.target) : '';
  const wrapperStyle = goodomall
    ? undefined
    : // 섹션 이미지 방식이면 HTML 글자가 없으므로 폭·가운데만 (2026-11-30 사용자: 오픈마켓은 최대한 안전하게 — 따옴표 든 font-family 등 안 쓰는 선언을 정화기에 내밀지 않는다)
      `${rules?.noMaxWidth ? (OPENMARKET_FLUID_WRAPPER ? 'width:100%' : `width:${OW}px`) : `max-width:${OW}px`};margin:0 auto${OPENMARKET_SECTION_IMAGE ? '' : `;font-family:'Pretendard',${FALLBACK_FAMILY};line-height:1.2;word-break:keep-all;text-align:left;font-weight:400;letter-spacing:normal`}`;
  // 오픈마켓: 만든 HTML 에 그 플랫폼이 지우거나 막는 요소가 없는지 마지막으로 확인 (규칙 원본 7-4 [공식] 근거).
  // 스마트스토어는 iframe·table·link 가 있으면 모바일 캡처 미리보기가 안 돼 HTML 이 모바일용 고정 글자 크기로 보이며 시안과 달라진다
  if (!goodomall) {
    const mk = MARKETS[normMarket(meta.market ?? 'other')];
    // 태그·속성·인라인 CSS 를 「지워지거나 덮여도 안 깨질 것」 기준으로 본다 (규칙 7-3-2, src/lib/marketRisk.ts) — 나중에 코드가 바뀌어도 여기서 걸린다
    const { errors: bad, warns: fragile } = marketRisks(sections.map((s) => s.html).join('\n'), wrapperStyle, mk.rules);
    if (fragile.length) warnings.push({ level: 'warn', message: `${mk.label}: 지워지면 모양이 달라질 수 있는 장식이 있습니다 — ${fragile.join(', ')}. 중요한 모양이면 이미지에 굽는 것이 안전합니다 (7-3-2).` });
    warnings.push(
      bad.length
        ? { level: 'error', message: `${mk.label} 규칙에 걸리는 요소가 있습니다: ${bad.join(', ')} — 붙여넣으면 지워지거나 모바일 화면이 시안과 달라질 수 있습니다.` }
        : { level: 'ok', message: `${mk.label} 규칙 확인: 막히는 요소(style·script·iframe·link·외부 링크${mk.rules?.noTable ? '·table' : ''}${mk.rules?.noMaxWidth ? '·max-width' : ''}·CSS 함수·변수·flex·겹치기·고정 폭 등 7-3-2) 없음 — 모두 px·% 인라인` },
    );
  }
  const gaps = coverageGaps(images, W, summary.height);
  if (gaps.length) warnings.push({ level: 'error', message: `배경·사진 이미지가 PSD 전체를 덮지 못해 빠지는 곳이 있습니다: ${gaps.slice(0, 3).map(([a, b]) => `y ${a}~${b}`).join(', ')} — 그 자리의 아이콘·사진이 결과에서 빠집니다.`, fix: 'plan' });
  const report = kept.length ? `이미지에 남긴 글자 ${kept.length}개 (문구를 고치려면 PSD 수정 필요):\n${kept.map((k) => `- #${k.id} "${k.text.slice(0, 40)}" — ${k.reason}`).join('\n')}` : '';
  return {
    bundle: { plan: { ...plan, engine: 'code', images, wrapperStyle }, style, notes: report },
    sections,
    kept,
    warnings,
  };
}
