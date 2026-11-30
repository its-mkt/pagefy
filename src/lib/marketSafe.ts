// 오픈마켓 복사용 HTML 정리 — 붙여넣은 뒤 플랫폼 에디터가 바꾸지 않을 값으로 미리 바꿔 둔다 (2026-11-30 사용자: 복사할 때 최대한 안 바뀌는 값으로)
// 「복사 전에 수정」(contenteditable·execCommand)·HTML 탭·붙여넣기가 만드는 값 중, 오픈마켓에서 깨지거나 지워지는 것을 고친다 (규칙 7-3·7-3-1·7-4).
//  1) 모양이 같은 안전한 값으로 바꾸기 — pt→px, rgb()→#hex, text-decoration-line→text-decoration, 글꼴 이름 큰따옴표→작은따옴표(스마트스토어 답변 #3585),
//     <font>→<span style>, <strike>→<s>
//  2) 그 플랫폼이 저장할 때 어차피 지우는 것(editorSim 의 근거 있는 attr·css·unlink — 「엄격」 추정은 빼고)을 미리 지우기
//     → 스마트스토어·11번가처럼 지운 자리에 <!-- Filtered --> 주석을 남기는 곳에서도 붙여넣은 그대로 남는다
// 고도몰은 SmartEditor 가 pt·<font> 를 그대로 쓰므로 건드리지 않는다.
import type { EditorProfile, Op } from './editorSim';
import { splitDecls } from './editorSim';

const r2 = (n: number) => Math.round(n * 100) / 100;
const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

/** url(…) 밖에서만 바꾼다 (주소 속 글자를 건드리지 않게) */
function outsideUrl(v: string, fn: (s: string) => string) {
  return v
    .split(/(url\([^)]*\))/i)
    .map((s, i) => (i % 2 ? s : fn(s)))
    .join('');
}

/** rgb(a)() → #rrggbb (불투명일 때만 — 반투명은 #rrggbbaa 를 못 읽는 곳이 있어 그대로) */
const toHex = (s: string) =>
  s.replace(/rgba?\(\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)/gi, (m, r, g, b, a) => {
    if (a !== undefined && (a.endsWith('%') ? parseFloat(a) < 100 : parseFloat(a) < 1)) return m;
    return `#${hex2(+r)}${hex2(+g)}${hex2(+b)}`;
  });

/** 12pt → 16px (1pt = 4/3px) */
const ptToPx = (s: string) => s.replace(/(-?\d*\.?\d+)pt\b/gi, (_m, n) => `${r2(parseFloat(n) * (4 / 3))}px`);

/** 글꼴 이름의 큰따옴표 → 작은따옴표 (style="" 안 큰따옴표가 깨지면 스마트스토어가 HTML 을 글자로 보여 줌) */
const singleQuote = (s: string) => s.replace(/"([^"]*)"/g, "'$1'");

/** 인라인 style 한 개를 오픈마켓 안전 값으로. 바뀐 게 없으면 같은 글자를 돌려준다 (공백·; 모양만 다른 것은 안 바꿈) */
export function safeStyle(style: string): string {
  let changed = false;
  const out = splitDecls(style).map((d) => {
    const i = d.indexOf(':');
    if (i < 0) return d;
    let prop = d.slice(0, i).trim();
    let value = d.slice(i + 1).trim();
    const lower = prop.toLowerCase();
    // 크롬 execCommand(밑줄·취소선)가 쓰는 긴 이름 — 오래된 필터·에디터는 text-decoration 만 안다
    if (lower === 'text-decoration-line') prop = 'text-decoration';
    if (!lower.startsWith('--')) value = outsideUrl(value, (s) => singleQuote(ptToPx(toHex(s))));
    const next = `${prop}:${value}`;
    if (next.replace(/\s+/g, '') !== d.replace(/\s+/g, '')) changed = true;
    return next;
  });
  return changed ? out.join(';') : style;
}

/** <font size=1~7> → px (브라우저 기본 표) */
const FONT_SIZE_PX: Record<string, string> = { '1': '10px', '2': '13px', '3': '16px', '4': '18px', '5': '24px', '6': '32px', '7': '48px' };

const hostOf = (href: string) => {
  try {
    return new URL(href, 'https://x.invalid/').hostname;
  } catch {
    return '';
  }
};

/** 미리 지울 플랫폼 처리 — 근거 있는 것만 (strict = 공개 근거 없는 추정은 빼고) */
const preOps = (p: EditorProfile) => p.ops.filter((o): o is Extract<Op, { kind: 'attr' | 'css' | 'unlink' }> => (o.kind === 'attr' || o.kind === 'css' || o.kind === 'unlink') && !('strict' in o && o.strict));

export interface MarketSafeResult {
  html: string;
  /** 바꾼 것 — 사람이 읽는 짧은 말과 개수 */
  changes: { what: string; count: number }[];
}

/**
 * 오픈마켓 복사용 HTML (브라우저 전용 — DOMParser 문서 안에서만 다뤄 이미지·이벤트 속성이 돌지 않는다).
 * 바꿀 것이 없으면 입력을 그대로 돌려준다 (만든 결과를 다시 옮겨 적지 않게)
 */
export function marketSafeHtml(input: string, p: EditorProfile): MarketSafeResult {
  if (p.group !== '오픈마켓' || !input.trim()) return { html: input, changes: [] };
  const doc = new DOMParser().parseFromString('<!doctype html><body><div id="pf-root"></div></body>', 'text/html');
  const root = doc.getElementById('pf-root') as HTMLElement;
  root.innerHTML = input;
  const count = new Map<string, number>();
  const add = (what: string, n = 1) => n && count.set(what, (count.get(what) ?? 0) + n);

  // <font> → <span style> (쿠팡은 <font> 를 벗겨 색·크기가 사라짐)
  for (const f of [...root.querySelectorAll('font')]) {
    const span = doc.createElement('span');
    const decl: string[] = [];
    const face = f.getAttribute('face');
    const color = f.getAttribute('color');
    const size = f.getAttribute('size');
    if (face) decl.push(`font-family:${face.split(',').map((s) => (/\s/.test(s.trim()) ? `'${s.trim().replace(/['"]/g, '')}'` : s.trim())).join(',')}`);
    if (color) decl.push(`color:${color}`);
    if (size && FONT_SIZE_PX[size.replace(/^\+|-/, '')]) decl.push(`font-size:${FONT_SIZE_PX[size.replace(/^\+|-/, '')]}`);
    const st = [f.getAttribute('style'), ...decl].filter(Boolean).join(';');
    if (st) span.setAttribute('style', st);
    span.append(...f.childNodes);
    f.replaceWith(span);
    add('<font> 태그 → <span style>');
  }
  // <strike> → <s> (같은 취소선, 표준 태그)
  for (const s of [...root.querySelectorAll('strike')]) {
    const n = doc.createElement('s');
    for (const a of [...s.attributes]) n.setAttribute(a.name, a.value);
    n.append(...s.childNodes);
    s.replaceWith(n);
    add('<strike> → <s>');
  }
  // 인라인 style 값
  for (const el of [...root.querySelectorAll('[style]')]) {
    const before = el.getAttribute('style') ?? '';
    const after = safeStyle(before);
    if (after !== before) {
      if (/\d(\.\d+)?pt\b/i.test(before)) add('글자 크기 pt → px');
      if (/rgba?\(/i.test(before) && !/rgba?\(/i.test(after)) add('색 rgb() → #코드');
      if (/text-decoration-line/i.test(before)) add('text-decoration-line → text-decoration');
      if (/"/.test(before)) add('글꼴 이름 큰따옴표 → 작은따옴표');
      el.setAttribute('style', after);
    }
    if (!after.trim()) el.removeAttribute('style');
  }
  // 그 플랫폼이 저장할 때 지우는 것을 미리
  for (const op of preOps(p)) {
    const what = op.what.split(' — ')[0];
    if (op.kind === 'attr') {
      for (const el of root.querySelectorAll('*')) {
        for (const a of [...el.attributes]) {
          if (!op.test(a.name.toLowerCase(), el)) continue;
          el.removeAttribute(a.name);
          add(`미리 지움: ${what}`);
        }
      }
    } else if (op.kind === 'css') {
      for (const el of root.querySelectorAll('[style]')) {
        const keep: string[] = [];
        let n = 0;
        for (const d of splitDecls(el.getAttribute('style') ?? '')) {
          const i = d.indexOf(':');
          const prop = (i < 0 ? d : d.slice(0, i)).trim();
          if (op.test(prop.startsWith('--') ? prop : prop.toLowerCase(), i < 0 ? '' : d.slice(i + 1).trim())) n++;
          else keep.push(d);
        }
        if (!n) continue;
        if (keep.length) el.setAttribute('style', keep.join(';'));
        else el.removeAttribute('style');
        add(`미리 지움: ${what}`, n);
      }
    } else {
      for (const a of [...root.querySelectorAll('a[href]')]) {
        const href = a.getAttribute('href') ?? '';
        if (/^(#|mailto:|tel:)/i.test(href)) continue;
        const h = hostOf(href);
        if (!h || h === 'x.invalid' || (!op.deny?.test(h) && op.allow.test(h))) continue;
        a.replaceWith(...a.childNodes);
        add(`링크 풀기 (글자만 남김): ${what}`);
      }
    }
  }
  if (!count.size) return { html: input, changes: [] };
  return { html: root.innerHTML, changes: [...count].map(([what, n]) => ({ what, count: n })) };
}
