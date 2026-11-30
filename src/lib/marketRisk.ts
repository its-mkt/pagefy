// 오픈마켓 출력 위험 점검 (규칙 7-3 · 7-3-2, 2026-11-30 사용자: 최대한 안 깨지게) — 복사 HTML 을 고치는 marketSafe.ts 와 따로, 여기는 찾아서 알리기만
// 「남을 것」이 아니라 「지워지거나 덮여도 안 깨질 것」 기준 — 근거는 7-4·7-4-1 (네이버 Lucy 필터, 쿠팡 sanitize-html·CSS 덮어쓰기,
// 11번가 모바일 width:auto !important, 스마트스토어 모바일 글자 크기 고정)와 거기서 미루어 본 예측.
//  - error: 지워지거나 덮이면 겹침·잘림·가로 넘침·빈 칸이 생기는 것 → 쓰지 않는다
//  - warn : 지워져도 배치는 그대로지만 모양이 시안과 달라지는 장식 → 이미지에 굽는 것을 권한다
// 규칙 원본 7-3-2 표를 고치면 여기도 맞춘다.
import type { MarketSpec } from '../../shared/markets';

type MarketRules = NonNullable<MarketSpec['rules']>;

type Check = [RegExp, string];

/** 태그 — 허용 목록 밖이라 벗겨지거나(쿠팡) 걸러져(네이버·11번가) 내용이 사라지거나 글자로 드러나는 것 */
const BAD_TAGS: Check[] = [
  [/<style[\s>]/i, '<style>'],
  [/<script[\s>]/i, '<script>'],
  [/<iframe[\s>]/i, '<iframe>'],
  [/<link[\s>]/i, '<link>'],
  [/<a\s/i, '링크 <a>'],
  [/<svg[\s>]/i, '<svg>'],
  [/<(picture|source)[\s>]/i, '<picture>·<source>'],
  [/<(video|audio|canvas|object|embed|applet)[\s>]/i, '동영상·캔버스·플러그인 태그'],
  [/<(form|input|button|select|textarea|label)[\s>]/i, '입력·단추 태그'],
  [/<(details|summary|dialog)[\s>]/i, '접기 태그(details)'],
  [/<(font|center|marquee|blink)[\s>]/i, '옛 꾸밈 태그(font·center)'],
  [/<h1[\s>]/i, '<h1> (상품 페이지에 이미 있음)'],
];

/** 속성 — 지워지면 이미지·크기가 빠지는 것 */
const BAD_ATTRS: Check[] = [
  [/\s(srcset|sizes)\s*=/i, 'srcset·sizes (src 하나만)'],
  [/\son[a-z]+\s*=/i, 'on… 이벤트 속성'],
  [/\sdata-[\w-]+\s*=/i, 'data-* 속성'],
  [/\scontenteditable\s*=/i, 'contenteditable'],
  [/\ssrc\s*=\s*"(?!https:\/\/)/i, 'https 가 아닌 이미지 주소(base64·http·상대 경로)'],
  [/\ssrc\s*=\s*"[^"]*\.(svg|webp|avif)(\?[^"]*)?"/i, 'JPG·PNG·GIF 가 아닌 이미지 형식(svg·webp·avif)'],
];

/** 인라인 CSS — 지워지거나 플랫폼 CSS·대체 글꼴·모바일 고정 글자 크기를 만나면 배치가 무너지는 것 */
const BAD_CSS: Check[] = [
  [/\b(calc|var|min|max|clamp|env|attr)\(/i, 'calc()·var() 같은 CSS 함수'],
  [/(^|;)\s*--[\w-]+\s*:/, 'CSS 변수'],
  [/\d(cqw|cqh|cqi|vw|vh|vmin|vmax|dvh|svh|rem|em|ch|ex)\b/i, 'px·% 가 아닌 단위'],
  [/(^|;)\s*position\s*:\s*(absolute|fixed|sticky|relative)/i, 'position (겹치기·떠 있기)'],
  [/(^|;)\s*z-index\s*:/i, 'z-index'],
  [/(^|;)\s*(margin|top|left|right|bottom|text-indent)[\w-]*\s*:[^;]*-\d/i, '음수 여백·위치'],
  [/(^|;)\s*(transform|translate|rotate|scale)\s*:/i, 'transform (변형·회전)'],
  [/background-clip\s*:\s*text|-webkit-text-fill-color/i, '글자 채우기 효과'],
  [/\burl\(|gradient\(/i, 'CSS 배경 그림·그라데이션(url()·gradient)'],
  [/(^|;)\s*display\s*:\s*(inline-)?(flex|grid)|(^|;)\s*(flex|grid|gap|order|columns|column-count)[\w-]*\s*:/i, 'flex·grid·columns 배치'],
  [/(^|;)\s*float\s*:\s*(left|right)/i, 'float 배치'],
  [/(^|;)\s*overflow[\w-]*\s*:\s*(hidden|clip|scroll|auto)/i, 'overflow 숨김 (글자가 길어지면 잘림)'],
  [/text-overflow\s*:|line-clamp\s*:/i, '말줄임(text-overflow·line-clamp)'],
  [/(^|;)\s*(animation|transition)[\w-]*\s*:|@keyframes/i, '애니메이션·전환'],
  [/(^|;)\s*(filter|backdrop-filter|mix-blend-mode|isolation|clip-path|mask)[\w-]*\s*:/i, '필터·합성·자르기 효과'],
  [/(^|;)\s*(aspect-ratio|object-fit|object-position|writing-mode|zoom)\s*:/i, '새 CSS·세로쓰기·zoom'],
  [/(^|;)\s*line-height\s*:\s*[\d.]+px/i, 'px 줄 간격 (대체 글꼴·모바일 고정 글자에서 줄이 겹침)'],
  [/(^|;)\s*letter-spacing\s*:\s*-/i, '음수 자간 (대체 글꼴에서 글자가 겹침)'],
];

/** 지워져도 배치는 그대로인 장식 — 경고만 (이미지에 굽기를 권함) */
const FRAGILE_CSS: Check[] = [
  [/(^|;)\s*border-radius\s*:/i, '둥근 모서리(border-radius — 스마트스토어 무시 보고)'],
  [/(^|;)\s*(box-shadow|text-shadow|-webkit-text-stroke)\s*:/i, '그림자·외곽선'],
  [/(^|;)\s*opacity\s*:/i, '투명도(opacity)'],
  [/(^|;)\s*white-space\s*:\s*nowrap/i, '줄바꿈 막기(nowrap — 대체 글꼴이 넓으면 가로 넘침)'],
  [/!important/i, '!important'],
];

/** 고정 폭 — 11번가 모바일 CSS 가 width:auto !important 로 덮고, 휴대폰보다 넓으면 가로 넘침 */
const FIXED_W = /(^|;)\s*(min-)?width\s*:\s*(\d{3,})px/i;
/** 고정 높이 — 글자가 길어지면 넘치거나 잘림 (이미지 빼고) */
const FIXED_H = /(^|;)\s*(min-|max-)?height\s*:\s*\d+(\.\d+)?px/i;

export interface MarketRisk {
  errors: string[];
  warns: string[];
}

/**
 * 오픈마켓 복사 HTML(섹션 HTML + 최상위 style)의 위험 요소.
 * wrapperStyle = 최상위 div 의 style (플랫폼 폭 고정은 정상이므로 고정 폭 검사에서 뺀다)
 */
export function marketRisks(html: string, wrapperStyle: string | undefined, rules?: MarketRules): MarketRisk {
  const errors: string[] = [];
  const warns: string[] = [];
  const hit = (list: Check[], text: string, out: string[]) => {
    for (const [re, label] of list) if (re.test(text) && !out.includes(label)) out.push(label);
  };
  hit(BAD_TAGS, html, errors);
  if (rules?.noTable && /<table[\s>]/i.test(html)) errors.push('<table>');
  hit(BAD_ATTRS, html, errors);
  // 요소별 style (태그 이름과 함께 — 이미지의 높이·폭은 정상)
  const styles = [...html.matchAll(/<([a-z][\w-]*)\b[^>]*\sstyle="([^"]*)"/gi)].map((m) => ({ tag: m[1].toLowerCase(), css: m[2] }));
  const all = [...styles.map((s) => s.css), wrapperStyle ?? ''].join(';');
  hit(BAD_CSS, all, errors);
  if (rules?.noMaxWidth && /max-width/i.test(all)) errors.push('max-width');
  hit(FRAGILE_CSS, all, warns);
  if (styles.some((s) => s.tag !== 'img' && FIXED_W.test(s.css))) errors.push('글자·칸의 고정 px 폭 (휴대폰에서 넘침 — % 로)');
  if (styles.some((s) => s.tag !== 'img' && FIXED_H.test(s.css))) errors.push('글자·칸의 고정 높이 (글자가 길어지면 잘림)');
  // HTML 주석 — 쿠팡이 지우고, 네이버는 걸러진 자리에 주석을 남기므로 우리 주석과 섞이면 원인을 찾기 어렵다
  if (/<!--/.test(html)) warns.push('HTML 주석');
  // &nbsp;·<br> 를 여러 개 이어 간격을 만들면 에디터가 합치거나 지운다
  if (/(&nbsp;\s*){2,}|(<br\s*\/?>\s*){3,}/i.test(html)) warns.push('&nbsp;·<br> 연속으로 만든 간격');
  return { errors, warns };
}
