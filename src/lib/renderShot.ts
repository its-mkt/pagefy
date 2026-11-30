// 화면 대조용 렌더 캡처 (2026-11-30 사용자: 「재검증 때 이미지와 직접 대조」 — 최대한 PSD·이미지와 같게)
// 만든 HTML 을 숨긴 iframe 에 그린 뒤, 브라우저가 실제로 불러온 글꼴 조각과 이미지를 data: 로 문서에 넣어 SVG foreignObject 로 캔버스에 찍는다.
// (SVG 이미지는 바깥 자원을 불러오지 않으므로 글꼴·그림을 모두 안에 넣어야 화면과 같게 찍힌다 — 브라우저가 직접 그리므로 기울임·그림자·배경 글자까지 같다)
// 그다음 구간마다 왼쪽 PSD 원본 · 오른쪽 HTML 렌더를 한 장에 붙여 Claude 정밀 검토(/review)에 보낸다 (core/prompt.ts VISUAL_TASK).
import { MAX_REVIEW_SHOTS, MAX_REVIEW_SHOT_CHARS } from '../../core/validate';

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });

/** 주소 → data: (같은 주소는 한 번만 받는다). 못 받으면 null (그 그림은 빈칸으로 찍힌다) */
function dataOf(url: string, cache: Map<string, Promise<string | null>>): Promise<string | null> {
  if (url.startsWith('data:')) return Promise.resolve(url);
  if (!cache.has(url))
    cache.set(
      url,
      fetch(url)
        .then((r) => (r.ok ? r.blob() : null))
        .then((b) => (b ? blobToDataUrl(b) : null))
        .catch(() => null),
    );
  return cache.get(url)!;
}

const textOf = (url: string) =>
  fetch(url)
    .then((r) => (r.ok ? r.text() : ''))
    .catch(() => '');

/** CSS 글자 + @import 펼치기 (두 단계까지). base = 상대 주소 기준 */
async function expandImports(text: string, base: string, depth = 0): Promise<{ text: string; base: string }[]> {
  const out: { text: string; base: string }[] = [{ text, base }];
  if (depth >= 2) return out;
  for (const m of text.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?[^;]*;/g)) {
    const url = new URL(m[1], base).href;
    out.push(...(await expandImports(await textOf(url), url, depth + 1)));
  }
  return out;
}

const normRange = (s?: string) => (s || 'U+0-10FFFF').toUpperCase().replace(/\s+/g, '');
const normWeight = (s?: string) => {
  const w = (s || '400').trim().toLowerCase();
  return w === 'normal' ? '400' : w === 'bold' ? '700' : w.replace(/\s+/g, ' ');
};
const unquote = (s: string) => s.trim().replace(/^["']|["']$/g, '');

/**
 * 문서가 실제로 불러온 글꼴 조각(@font-face)만 data: 로 — Pretendard 처럼 굵기·글자 범위로 잘게 나뉜 글꼴도 쓴 조각만 받는다
 */
async function embeddedFonts(doc: Document, cache: Map<string, Promise<string | null>>): Promise<string> {
  const sheets: { text: string; base: string }[] = [];
  for (const el of doc.querySelectorAll('style, link[rel~="stylesheet"]')) {
    if (el.tagName === 'STYLE') sheets.push(...(await expandImports(el.textContent ?? '', location.href)));
    else {
      const href = (el as HTMLLinkElement).href;
      if (href) sheets.push(...(await expandImports(await textOf(href), href)));
    }
  }
  const loaded = new Set([...doc.fonts].filter((f) => f.status === 'loaded').map((f) => `${unquote(f.family).toLowerCase()}|${normWeight(f.weight)}|${normRange(f.unicodeRange)}`));
  const faces: string[] = [];
  const seen = new Set<string>();
  for (const s of sheets) {
    for (const m of s.text.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
      const body = m[1];
      const family = unquote(/font-family\s*:\s*([^;]+)/i.exec(body)?.[1] ?? '');
      const weight = normWeight(/font-weight\s*:\s*([^;]+)/i.exec(body)?.[1]);
      const range = normRange(/unicode-range\s*:\s*([^;]+)/i.exec(body)?.[1]);
      const key = `${family.toLowerCase()}|${weight}|${range}`;
      if (!family || !loaded.has(key) || seen.has(key)) continue;
      const urls = [...body.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)\s*(?:format\(\s*["']?([\w-]+)["']?\s*\))?/g)];
      const pick = urls.find((u) => /woff2/.test(u[2] ?? u[1])) ?? urls[0];
      if (!pick) continue;
      const data = await dataOf(new URL(pick[1], s.base).href, cache);
      if (!data) continue;
      seen.add(key);
      const style = /font-style\s*:\s*([^;]+)/i.exec(body)?.[1]?.trim() ?? 'normal';
      const rangeCss = /unicode-range\s*:\s*([^;]+)/i.exec(body)?.[1]?.trim();
      faces.push(`@font-face{font-family:'${family}';font-weight:${weight};font-style:${style};${rangeCss ? `unicode-range:${rangeCss};` : ''}src:url("${data}")}`);
    }
  }
  return faces.join('\n');
}

/** HTML 문서 → 캔버스 (폭 width CSS px, 높이는 문서 높이) */
export async function renderHtml(html: string, width: number, timeoutMs = 45_000): Promise<HTMLCanvasElement> {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  // 스크롤바를 끈다 — 높이 1px 에서 세로 스크롤바가 생기면 폭이 그만큼 줄어 cqw 배율(--u)이 작아지고 전체가 짧게 찍힌다 (미리보기 iframe 과 같게)
  frame.setAttribute('scrolling', 'no');
  // 높이 1px 로 시작 — 처음 높이가 크면 문서 높이(scrollHeight)가 내용보다 크게 잡힌다
  frame.style.cssText = `position:fixed;left:-30000px;top:0;width:${width}px;height:1px;border:0;visibility:hidden;pointer-events:none`;
  document.body.appendChild(frame);
  const timer = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('화면 캡처 시간 초과')), timeoutMs));
  try {
    return await Promise.race([timer, capture(frame, html.replace(/loading="lazy"/g, 'loading="eager"'), width)]);
  } finally {
    frame.remove();
  }
}

async function capture(frame: HTMLIFrameElement, html: string, width: number): Promise<HTMLCanvasElement> {
  await new Promise<void>((res) => {
    frame.onload = () => res();
    frame.srcdoc = html;
  });
  const doc = frame.contentDocument!;
  doc.documentElement.style.overflow = 'hidden';
  frame.style.height = `${doc.documentElement.scrollHeight}px`;
  await doc.fonts.ready;
  await Promise.all([...doc.images].map((im) => (im.complete ? null : im.decode().catch(() => null))));
  const height = Math.ceil(doc.documentElement.scrollHeight);

  const cache = new Map<string, Promise<string | null>>();
  const fonts = await embeddedFonts(doc, cache);
  // 바깥 글꼴 불러오기는 지우고(SVG 안에서는 어차피 못 부른다) 받아 둔 조각을 넣는다
  doc.querySelectorAll('link[rel~="stylesheet"]').forEach((l) => l.remove());
  doc.querySelectorAll('style').forEach((s) => (s.textContent = (s.textContent ?? '').replace(/@import[^;]*;/g, '')));
  const st = doc.createElement('style');
  st.textContent = `${fonts}\nhtml,body{margin:0;width:${width}px;background:#fff}`;
  doc.head.appendChild(st);

  let xml = new XMLSerializer().serializeToString(doc.documentElement);
  // 그림 주소 → data: (img src · style 의 url())
  const urls = new Set<string>();
  for (const m of xml.matchAll(/\ssrc="([^"]+)"/g)) urls.add(m[1].replace(/&amp;/g, '&'));
  for (const m of xml.matchAll(/url\((?:&quot;|["'])?([^"')&]+(?:&amp;[^"')&]*)*)(?:&quot;|["'])?\)/g)) if (!m[1].startsWith('data:')) urls.add(m[1].replace(/&amp;/g, '&'));
  const map = new Map<string, string>();
  await Promise.all([...urls].filter((u) => !u.startsWith('data:')).map(async (u) => {
    const d = await dataOf(new URL(u, location.href).href, cache);
    if (d) map.set(u, d);
  }));
  for (const [u, d] of map) xml = xml.split(u.replace(/&/g, '&amp;')).join(d);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${xml}</foreignObject></svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0);
  return canvas;
}

/** 구간 나누기 — 섹션 경계를 따르되 한 구간은 maxH(PSD px) 이하, 전체는 최대 장수 이하 */
export function shotRanges(height: number, sectionStarts: number[], maxH = 1500, maxCount = MAX_REVIEW_SHOTS): [number, number][] {
  const step = Math.max(maxH, Math.ceil(height / maxCount));
  const cuts = [...new Set([0, ...sectionStarts.filter((y) => y > 0 && y < height).map(Math.round), height])].sort((a, b) => a - b);
  const out: [number, number][] = [];
  let a = 0;
  for (let i = 1; i < cuts.length; i++) {
    const b = cuts[i];
    // 다음 경계까지 가면 너무 길어지면 지금까지를 한 구간으로
    if (b - a > step && cuts[i - 1] > a) {
      out.push([a, cuts[i - 1]]);
      a = cuts[i - 1];
    }
    // 섹션 하나가 너무 길면 같은 길이로 나눈다
    while (b - a > step) {
      const n = Math.ceil((b - a) / step);
      const c = a + Math.round((b - a) / n);
      out.push([a, c]);
      a = c;
    }
  }
  if (a < height) out.push([a, height]);
  // 장수가 넘치면 이웃끼리 합친다
  while (out.length > maxCount) {
    let k = 0;
    for (let i = 1; i < out.length - 1; i++) if (out[i][1] - out[i][0] + out[i + 1][1] - out[i + 1][0] < out[k][1] - out[k][0] + out[k + 1][1] - out[k + 1][0]) k = i;
    out.splice(k, 2, [out[k][0], out[k + 1][1]]);
  }
  return out;
}

/** 한 쪽 폭(px) — 둘을 붙여도 Claude 가 줄이지 않는 크기 (긴 변 1568 안) */
const SIDE = 600;
const GAP = 12;

/**
 * 구간마다 [PSD 원본 | HTML 렌더] 한 장 (JPEG base64). render = renderHtml 결과(폭 renderWidth), composite = PSD 합성 (폭 psdWidth)
 */
export function pairShots(composite: CanvasImageSource, psdWidth: number, render: HTMLCanvasElement, renderWidth: number, ranges: [number, number][]): { y0: number; y1: number; image: string }[] {
  const k = SIDE / psdWidth;
  const rr = renderWidth / psdWidth;
  const make = (q: number) =>
    ranges.map(([y0, y1]) => {
      const h = Math.max(1, Math.round((y1 - y0) * k));
      const c = document.createElement('canvas');
      c.width = SIDE * 2 + GAP;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, h);
      ctx.drawImage(composite, 0, y0, psdWidth, y1 - y0, 0, 0, SIDE, h);
      ctx.drawImage(render, 0, y0 * rr, renderWidth, (y1 - y0) * rr, SIDE + GAP, 0, SIDE, h);
      // 가운데 구분선
      ctx.fillStyle = '#e5484d';
      ctx.fillRect(SIDE + GAP / 2 - 1, 0, 2, h);
      return { y0, y1, image: c.toDataURL('image/jpeg', q).replace(/^data:image\/jpeg;base64,/, '') };
    });
  // 서버 상한(core/validate.ts) 안에 들게 화질을 낮춘다
  for (const q of [0.75, 0.6, 0.45]) {
    const shots = make(q);
    if (shots.reduce((n, s) => n + s.image.length, 0) <= MAX_REVIEW_SHOT_CHARS) return shots;
  }
  return [];
}
