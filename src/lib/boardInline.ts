// 고도몰 게시판 글 = 인라인 방식 (규칙 7-2-2, 2026-11-30 아이티켓 test 게시판 실측)
// 게시판 글을 저장하면 고도몰 서버가 <style> 태그를 지우고 안의 CSS 를 글자로 남긴다 (그 글자 속 URL 은 자동 링크까지 걸림).
// 에디터(SmartEditor) 단계에서는 남아 있고, 게시판 설정의 허용 태그도 iframe·embed 뿐이라 설정으로 못 푼다.
// 반대로 요소의 style 속성은 그대로 남는다 — --u 같은 사용자 속성·calc(N * var(--u))·cqw·container-type·url()·!important·
// background-clip:text·text-shadow·id·aria-*·loading 모두 유지, 자동 링크도 안 걸림 (실측).
// 그래서 게시판용은 codegen 이 만든 class 마크업에 공통 CSS(baseCss·godoRootCss·selectCss)를 요소마다 인라인으로 옮긴다.
//  - <style>·@font-face(폰트 조각)·::selection 은 옮길 수 없다 → 글꼴은 쇼핑몰 스킨이 불러오는 Pretendard 를 쓴다 (아이티켓 실측 100~900)
//  - Pretendard 가 아닌 웹폰트 글자는 codegen keepMap(board) 가 이미지로 남긴다
// 공통 CSS(codegen baseCss)를 고치면 여기도 같이 고친다.
import { godoMaxWidth } from '../../shared/width';

const r4 = (n: number) => Math.round(n * 10000) / 10000;
const VOID = new Set(['img', 'br', 'wbr', 'hr', 'input', 'meta', 'link', 'source']);
/**
 * 글자 선택 막기 (규칙 7-6) — 최상위에 한 번만. user-select 는 자식에게 그대로 적용된다.
 * 아이티켓 게시판 페이지 CSS 에 user-select:text 로 되돌리는 규칙이 없음을 확인 (2026-11-30 CSSOM) — 생기면 요소마다 걸어야 한다
 */
const NO_SELECT = '-webkit-user-select:none!important;-moz-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important';
/**
 * codegen baseCss 의 `.p.p *` 초기화를 태그별로 필요한 만큼만 (요소마다 반복되므로 길이를 줄인다 — ZGX 62KB→134KB 였던 것을 줄임).
 * 글자 태그는 스킨·브라우저 기본 여백·글꼴·색을 지우고, div·section 은 padding+min-height 계산이 같도록 box-sizing 만.
 * span·br 은 부모에서 물려받으므로 없음. 모르는 태그는 전부
 */
const RESET_FULL = 'box-sizing:border-box;margin:0;padding:0;border:0;font:inherit;color:inherit;letter-spacing:inherit;text-transform:inherit;text-decoration:none;vertical-align:baseline';
const RESET_TEXT = 'margin:0;padding:0;border:0;font:inherit;color:inherit;letter-spacing:inherit;text-transform:inherit';
const RESET_BY_TAG: Record<string, string> = {
  div: 'box-sizing:border-box',
  section: 'box-sizing:border-box',
  span: '',
  br: '',
  wbr: '',
  img: 'margin:0;padding:0;border:0',
  a: 'color:inherit;text-decoration:none;font:inherit',
  ...Object.fromEntries(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((t) => [t, RESET_TEXT])),
};
const resetOf = (tag: string) => RESET_BY_TAG[tag] ?? RESET_FULL;

export interface BoardInlineOptions {
  prefix: string;
  /** PSD 폭 */
  width: number;
  /** 최상위 글꼴 (codegen 의 'Pretendard',대체 글꼴) */
  family: string;
}

/** 최상위(.prefix) 요소 style — godoRootCss + baseCss 최상위 + 글자 선택 막기 */
export function boardRootStyle(o: BoardInlineOptions) {
  const maxW = godoMaxWidth(o.width, 'board');
  return [
    `font-family:${o.family}`,
    'word-break:keep-all;overflow-wrap:anywhere;text-align:left;line-height:1.2;letter-spacing:normal;text-transform:none;text-indent:0;font-weight:400;font-style:normal;font-size:16px;padding:0;border:0;font-kerning:normal;font-variant-ligatures:normal;font-feature-settings:normal;font-optical-sizing:auto',
    // 오래된 브라우저 대체값(vw) — cqw 를 아는 브라우저는 바로 아래 자식에 건 --u 를 쓴다 (godoRootCss 의 @supports 대신)
    `--u:min(${r4(maxW / o.width)}px,calc(100vw / ${o.width}));container-type:inline-size;width:100%;max-width:${maxW}px;margin:0 auto`,
    NO_SELECT,
  ].join(';');
}

/** class 하나에 붙는 선언 (codegen baseCss 의 접두사 class 규칙) */
function classDecls(p: string, tag: string, classes: string[]): string[] {
  const out: string[] = [];
  if (classes.includes(`${p}-s`)) out.push('display:block');
  if (classes.includes(`${p}-sec`)) out.push('background-repeat:no-repeat;background-position:center top;display:flow-root');
  if (classes.includes(`${p}-row`)) out.push('display:flex;align-items:flex-start');
  // 스킨의 `.seem_cont img{max-width:100% !important}` (7-2-2 표) 를 이기려면 인라인도 !important
  if (tag === 'img' && classes.includes(`${p}-img`)) out.push('display:block;width:100%;max-width:none!important;height:auto;float:none');
  if (tag === 'img' && classes.includes(`${p}-tx`)) out.push('display:block;max-width:none!important;height:auto;float:none');
  if (tag === 'img') out.push('-webkit-user-drag:none!important');
  return out;
}

const attrOf = (attrs: string, name: string) => new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i').exec(attrs)?.[1];

/**
 * class 마크업(최상위 `<div class="prefix">…</div>`) → 같은 모양의 인라인 style 마크업.
 * class 는 남긴다 (점검·위치 대조가 쓰고, 지워지지 않는 것도 확인됨). 원래 style 은 뒤에 두어 그대로 이긴다
 */
export function inlineBoard(html: string, o: BoardInlineOptions): string {
  const p = o.prefix;
  // var(--u) 기본값 (2026-11-30 사용자: 게시판은 최대한 안전하게) — 저장 서버가 나중에 사용자 속성(--u)만 지우게 바뀌어도
  // 크기가 한꺼번에 무효(unset)가 되지 않고 PC 최대 폭 배율(최대폭/PSD폭 px)로 보이게. 지금은 --u 가 남는 것을 실측함 (7-2-2)
  const uFallback = `var(--u,${r4(godoMaxWidth(o.width, 'board') / o.width)}px)`;
  const stack: { tag: string; classes: string[]; depth: number }[] = [];
  let rootDepth = -1;
  return html.replace(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g, (m, close: string, tag0: string, attrs: string, self: string) => {
    if (m.startsWith('<!--')) return m;
    const tag = tag0.toLowerCase();
    if (close) {
      // 닫는 태그: 같은 이름이 나올 때까지 꺼낸다 (잘못 닫힌 태그가 있어도 깊이가 틀어지지 않게)
      const i = stack.map((s) => s.tag).lastIndexOf(tag);
      if (i >= 0) {
        if (stack[i].depth === rootDepth) rootDepth = -1;
        stack.length = i;
      }
      return m;
    }
    const classes = (attrOf(attrs, 'class') ?? '').split(/\s+/).filter(Boolean);
    const parent = stack[stack.length - 1];
    const depth = stack.length;
    const isRoot = rootDepth < 0 && classes.includes(p);
    const inRoot = rootDepth >= 0;
    if (!VOID.has(tag) && !self) stack.push({ tag, classes, depth });
    if (isRoot) rootDepth = depth;
    if (!isRoot && !inRoot) return m;
    let decls: string[];
    if (isRoot) decls = [boardRootStyle(o)];
    else {
      decls = [resetOf(tag)].filter(Boolean);
      // cqw 는 가장 가까운 컨테이너(최상위) 폭 — 최상위 바로 아래 자식부터 --u 를 다시 잡는다 (godoRootCss 의 `.p>*`)
      if (parent && parent.depth === rootDepth) decls.push(`--u:calc(100cqw / ${o.width})`);
      if (parent?.classes.includes(`${p}-row`)) decls.push('flex:none;white-space:nowrap');
      decls.push(...classDecls(p, tag, classes));
    }
    if (!decls.length) return m;
    const own = attrOf(attrs, 'style');
    const style = [...decls, own?.trim().replace(/;+$/, '')].filter(Boolean).join(';').replace(/var\(--u\)/g, uFallback);
    const next = own != null ? attrs.replace(/\sstyle\s*=\s*"[^"]*"/i, ` style="${style}"`) : `${attrs} style="${style}"`;
    return `<${tag0}${next}${self}>`;
  });
}
