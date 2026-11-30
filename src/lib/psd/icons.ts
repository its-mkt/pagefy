// 아이콘 따로 뽑기 (2026-11-30) — 스마트 오브젝트 아이콘(전화·메일·체크·로고 등)을 배경에 굽지 않고 `ico` 이미지(규칙 6-1)로 낸다.
// 배경에 구우면 HTML 글자와 따로 놀고(웹폰트로 글자 줄이 조금만 밀려도 어긋남) alt 가 없어 검색·AI 가 「전화」「메일」을 모른다.
// 워커가 후보를 고르고 배경에서 지운 뒤(summary.icons), codegen 이 그 자리에 <img alt> 를 놓는다.
// 지우기 어려운 곳(글자와 겹침·아래 배경을 브라우저가 못 그림)은 후보에서 빼서 예전처럼 배경에 둔다
import type { IconInfo, InlineIcon, LayerInfo, TextInfo } from '../../../shared/types';

type Box4 = [number, number, number, number];

/** 아이콘으로 보는 크기 (px) — 로고는 가로로 길어 따로 */
export const ICON_MAX = 120;
export const LOGO_MAX_W = 320;
/** 이 크기보다 작은 것은 점·선 장식이라 뽑지 않는다 */
export const ICON_MIN = 8;

const LOGO_RE = /logo|로고|\bci\b|\bbi\b/i;
const ICON_NAME_RE = /icon|아이콘|ico\b/i;

/** 레이어 이름 → alt. 뜻을 알 수 있는 것만, 나머지는 장식(alt="") */
const ALT_BY_NAME: [RegExp, string][] = [
  [/phone|tel\b|telephone|call|전화/i, '전화'],
  [/e-?mail|envelope|\bmail|메일/i, '메일'],
  [/kakao|카카오/i, '카카오톡'],
  [/youtube|유튜브/i, '유튜브'],
  [/insta/i, '인스타그램'],
  [/facebook|페이스북/i, '페이스북'],
  [/naver|네이버/i, '네이버'],
  [/location|map-?pin|\bpin\b|marker|위치|지도/i, '위치'],
  [/clock|time|시계|시간/i, '시간'],
  [/fax|팩스/i, '팩스'],
  [/home|홈페이지/i, '홈페이지'],
  [/outlook/i, 'Outlook'],
];

/** 기호 글자 → alt (📞 → 전화). 장식 기호(✨·×·…)는 "" */
const ALT_BY_SYMBOL: [RegExp, string][] = [
  [/[📞☎☏📱📲]/u, '전화'],
  [/[✉📧📩📨📮]/u, '메일'],
  [/[📍📌🗺]/u, '위치'],
  [/[⏰🕐-🕧⌚⏱]/u, '시간'],
  [/[📠]/u, '팩스'],
];

export const symbolAlt = (s: string) => ALT_BY_SYMBOL.find(([re]) => re.test(s))?.[1] ?? '';

/** 로고 레이어 이름 → 「회사 로고」 (복사·(2024)·★·가로형 같은 작업 표시는 뺀다) */
function logoAlt(name: string): string {
  const base = name
    .replace(/\.(svg|png|jpe?g|ai|eps|psd)$/i, '')
    .replace(/[★☆*_]+/g, ' ')
    .replace(/\(\s*\d{2,4}\s*\)|복사(\s*\d+)?|가로형|세로형|최종|copy(\s*\d+)?/gi, ' ')
    .replace(/logo|로고|icon|아이콘|vector|벡터/gi, ' ')
    // 숫자뿐인 조각(파일 번호·연도)과 색 표시 한 글자(w·b), white·black·color 는 뜻이 없다
    .replace(/(^|[\s-])(\d+|[a-z]|white|black|colou?r|mono)(?=$|[\s-])/gi, ' ')
    .replace(/(^|[\s-])(\d+|[a-z])(?=$|[\s-])/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s-]+|[\s-]+$/g, '');
  return base ? `${base} 로고` : '로고';
}

export function iconAlt(name: string): string {
  if (LOGO_RE.test(name)) return logoAlt(name);
  return ALT_BY_NAME.find(([re]) => re.test(name))?.[1] ?? '';
}

/**
 * 원본 파일 이름 → 저장 형식. jpg 원본은 jpg, png·gif·webp 와 벡터(svg·ai·eps·pdf)는 png (웹에 벡터로 못 내고, 선명해야 함).
 * 내장 문서(psb·psd)나 이름이 없으면 null = 모름 (2026-11-30 사용자 지시: 포토샵에 있는 파일 확장자를 따른다)
 */
export function extOfSrc(src?: string): 'jpg' | 'png' | null {
  const e = src ? /\.([a-z0-9]+)$/i.exec(src)?.[1]?.toLowerCase() : undefined;
  if (!e) return null;
  if (e === 'jpg' || e === 'jpeg' || e === 'jfif') return 'jpg';
  if (['png', 'gif', 'webp', 'svg', 'ai', 'eps', 'pdf', 'tif', 'tiff', 'bmp'].includes(e)) return 'png';
  return null;
}

const hit = (a: Box4, b: Box4, pad = 0) => !(a[2] + pad <= b[0] || a[0] - pad >= b[2] || a[3] + pad <= b[1] || a[1] - pad >= b[3]);

/** 효과(획·그림자·광선)가 레이어 상자 밖으로 퍼지는 여유 */
export const iconPad = (l: Pick<LayerInfo, 'fx'>) => 3 + ((l.fx || []).some((f) => f === 'dropShadow' || f === 'outerGlow') ? 8 : (l.fx || []).includes('stroke') ? 3 : 0);

/**
 * 따로 뽑을 아이콘 후보. 스마트 오브젝트(작은 것)와, 이름에 icon·로고가 들어간 픽셀 레이어.
 * 도형(사각형·원) 레이어는 장식·배지 바탕이라 뺀다. 글자 상자와 겹치는 것(글자 밑 바탕·글자 위 장식)은 배경에 둔다.
 * 서로 닿는 후보(아이콘 여러 겹으로 만든 아이콘)는 하나로 묶는다
 */
export function iconCandidates(layers: LayerInfo[], texts: TextInfo[], W: number, H: number): IconInfo[] {
  const picked = layers.filter((l) => {
    const w = l.b[2] - l.b[0];
    const h = l.b[3] - l.b[1];
    if (w < ICON_MIN || h < ICON_MIN || l.clip) return false;
    const logo = LOGO_RE.test(l.name);
    if (l.kind === 'smartObject') {
      if (!(w <= ICON_MAX && h <= ICON_MAX) && !(logo && w <= LOGO_MAX_W && h <= ICON_MAX)) return false;
    } else if (l.kind === 'pixel') {
      if (!(ICON_NAME_RE.test(l.name) || logo)) return false;
      if (!(w <= (logo ? LOGO_MAX_W : ICON_MAX) && h <= ICON_MAX)) return false;
    } else return false;
    return !texts.some((t) => t.text.trim() && hit(l.b, t.b, 1));
  });
  // 아이콘을 감싸는 작은 도형 바탕(원·둥근 네모)은 아이콘과 한 묶음으로 뽑는다 — 바탕만 배경에 남기면
  // 브라우저가 도형(벡터 마스크)을 원본과 다르게 그려 원이 네모가 되는 일이 있다 (2026-11-30 카드뉴스)
  const plates = layers.filter((l) => {
    if (l.kind !== 'shape' && l.kind !== 'fill') return false;
    const w = l.b[2] - l.b[0];
    const h = l.b[3] - l.b[1];
    if (w > ICON_MAX + 40 || h > ICON_MAX + 40) return false;
    if (!picked.some((p) => p.b[0] >= l.b[0] - 2 && p.b[1] >= l.b[1] - 2 && p.b[2] <= l.b[2] + 2 && p.b[3] <= l.b[3] + 2)) return false;
    return !texts.some((t) => t.text.trim() && hit(l.b, t.b, 1));
  });
  picked.push(...plates);
  // 닿는 것끼리 묶기 (서로의 여유 폭 안이면)
  const groups: { ids: number[]; b: Box4; names: string[]; pad: number; exts: ('jpg' | 'png' | null)[] }[] = [];
  for (const l of picked) {
    const g = { ids: [l.id], b: [...l.b] as Box4, names: [l.name], pad: iconPad(l), exts: [l.kind === 'smartObject' ? extOfSrc(l.src) : l.kind === 'pixel' ? ('png' as const) : null] };
    for (let i = groups.length - 1; i >= 0; i--) {
      if (!hit(groups[i].b, g.b, groups[i].pad + g.pad + 1)) continue; // 여유까지 넣은 자리가 닿으면 한 묶음 — 지울 때 옆 아이콘 조각이 같이 지워지지 않게
      const o = groups.splice(i, 1)[0];
      g.ids.push(...o.ids);
      g.names.push(...o.names);
      g.exts.push(...o.exts);
      g.b = [Math.min(g.b[0], o.b[0]), Math.min(g.b[1], o.b[1]), Math.max(g.b[2], o.b[2]), Math.max(g.b[3], o.b[3])];
      g.pad = Math.max(g.pad, o.pad);
    }
    groups.push(g);
  }
  return groups
    .map((g) => {
      const r: Box4 = [Math.max(0, Math.floor(g.b[0] - g.pad)), Math.max(0, Math.floor(g.b[1] - g.pad)), Math.min(W, Math.ceil(g.b[2] + g.pad)), Math.min(H, Math.ceil(g.b[3] + g.pad))];
      const alt = g.names.map(iconAlt).find(Boolean) ?? '';
      // 묶인 원본이 모두 jpg 면 jpg, 하나라도 png(투명·벡터) 이거나 모르면 png — 아이콘은 선명함이 먼저
      const known = g.exts.filter((x): x is 'jpg' | 'png' => !!x);
      const ext: 'jpg' | 'png' = known.length && known.every((x) => x === 'jpg') ? 'jpg' : 'png';
      return { ids: g.ids, name: g.names[0], b: r, alt, ext };
    })
    // 여유까지 넣은 자리가 글자에 닿거나 너무 커진 묶음은 배경에 둔다
    .filter((ic) => !texts.some((t) => t.text.trim() && hit(ic.b, t.b)) && ic.b[3] - ic.b[1] <= ICON_MAX + 30);
}

/**
 * 글자 상자 안 공백 자리에 놓인 아이콘 (2026-11-30, HUAWEI 문의처 「김성건 이사 ✉ | sgkim@itket.com 📞 | 070…」).
 * 디자이너가 글자 사이에 공백을 여러 칸 넣고 그 자리에 아이콘(스마트 오브젝트·기호 글자)을 얹은 경우 — 배경에 고정하면
 * 글꼴이 조금만 달라도 글자만 밀려 아이콘과 어긋난다. 어느 줄의 몇째 공백 칸인지 찾아 codegen 이 그 칸 안에 <img> 를 넣는다 (글자와 함께 움직임).
 * 가로 위치는 줄 안 글자 비율로 어림해 가장 가까운 공백 칸에 붙인다 (정확한 자리는 lsAdjust 가 잰 앞 글자 폭으로 codegen 이 맞춘다)
 */
export function inlineIconCandidates(layers: LayerInfo[], texts: TextInfo[]): InlineIcon[] {
  const out: InlineIcon[] = [];
  const hosts = texts.filter((t) => t.text.trim() && t.shape !== 'box' && / {2,}/.test(t.text) && !/^[\s\p{P}\p{S}]*$/u.test(t.text));
  const used = new Set<string>();
  const inside = (b: Box4, h: TextInfo) => b[0] >= h.b[0] - 2 && b[2] <= h.b[2] + 2 && b[1] >= h.b[1] - 4 && b[3] <= h.b[3] + 4;
  type Src = { b: Box4; ids?: number[]; textId?: number; name: string; alt: string; ext: 'jpg' | 'png' };
  const srcs: Src[] = [
    ...layers
      .filter((l) => (l.kind === 'smartObject' || l.kind === 'pixel') && !l.clip && l.b[2] - l.b[0] >= 4 && l.b[3] - l.b[1] >= 4)
      .map((l) => ({ b: l.b, ids: [l.id], name: l.name, alt: iconAlt(l.name), ext: (l.kind === 'smartObject' ? extOfSrc(l.src) : 'png') === 'jpg' ? ('jpg' as const) : ('png' as const) })),
    ...texts.filter((t) => t.text.trim() && /^[^\p{L}\p{N}]+$/u.test(t.text.trim())).map((t) => ({ b: t.b, textId: t.id, name: t.text.trim(), alt: symbolAlt(t.text), ext: 'png' as const })),
  ];
  for (const s of srcs) {
    const h = hosts.find((t) => t.id !== s.textId && inside(s.b, t) && s.b[3] - s.b[1] <= t.size * 2.2);
    if (!h) continue;
    const lines = h.text.split(/\r\n|[\r\n\u0003]/);
    const cy = (s.b[1] + s.b[3]) / 2;
    let top = h.lineTop;
    let k = -1;
    for (let i = 0; i < lines.length; i++) {
      const lead = h.lineHeights?.[i] ?? h.lineHeight;
      if (cy >= top && cy < top + lead) {
        k = i;
        break;
      }
      top += lead;
    }
    if (k < 0) continue;
    const line = lines[k];
    const runs = [...line.matchAll(/ {2,}/g)].map((m) => ({ at: m.index!, len: m[0].length }));
    const cx = (s.b[0] + s.b[2]) / 2;
    const est = (r: { at: number; len: number }) => h.b[0] + ((r.at + r.len / 2) / Math.max(1, line.length)) * (h.b[2] - h.b[0]);
    const free = runs.filter((r) => !used.has(`${h.id}:${k}:${r.at}`)).sort((a, b) => Math.abs(est(a) - cx) - Math.abs(est(b) - cx));
    if (!free.length) continue;
    used.add(`${h.id}:${k}:${free[0].at}`);
    // 이름으로 뜻을 모르면 바로 뒤 글자로 짐작한다 — 이메일 앞 아이콘 = 메일, 전화번호 앞 = 전화 (「벡터 스마트 오브젝트」 같은 이름이 많다)
    const next = line.slice(free[0].at + free[0].len).replace(/^[\s|·:：-]+/, '');
    const alt = s.alt || (/^[\w.+-]+@[\w-]+\./.test(next) ? '메일' : /^(\+?\d{1,3}[- ]?)?\(?\d{2,4}\)?[- .]?\d{3,4}[- .]\d{4}/.test(next) ? '전화' : '');
    out.push({ host: h.id, line: k, at: free[0].at, b: [...s.b] as Box4, ids: s.ids, textId: s.textId, name: s.name, alt, ext: s.ext });
  }
  return out;
}
