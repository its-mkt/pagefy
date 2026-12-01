// 에디터 테스트 — 고도몰 SmartEditor 2 흉내의 「Editor 탭」을 실제로 고칠 수 있게 (2026-11-25 사용자)
// 도구 막대(글꼴·크기·굵게·기울임·밑줄·취소선·정렬·링크)로 글자를 꾸며 보고, 그 결과가 저장하면 어떻게 바뀌는지 오른쪽 목록·미리보기로 본다.
// 테스트 뷰어라 쇼핑몰에 저장하지 않는다. 고친 내용은 입력 칸(임시 저장)에만 들어간다
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { previewDoc, type EditorProfile } from '../lib/editorSim';
import Select from './Select';
import { Tip } from './ui';
import { Popover } from 'radix-ui';
import { Check, ChevronDown, Info, Redo2, Undo2 } from 'lucide-react';
import { historyKey, useEditHistory, type EditHistory } from '../lib/useEditHistory';
import { Button } from '@its-mkt/its-ui';

/** Editor 탭 안내 (도구 막대의 ⓘ 에 뜬다) */
const EDITOR_NOTE = 'Editor 탭에서는 글자를 바로 고치고 위 도구로 꾸며 볼 수 있습니다 (테스트라 쇼핑몰에는 저장되지 않음). 고도몰은 <style> 을 지우지 않지만, 여기서 저장하면 www.·http:// 글자가 자동 링크가 됩니다.';

/** SmartEditor 2 기본 글꼴 목록 (고도몰 관리자 상세설명 에디터) */
const FONTS = ['나눔고딕', '돋움', '돋움체', '굴림', '굴림체', '바탕', '바탕체', '궁서', 'Arial', 'Tahoma', 'Times New Roman', 'Verdana', 'Courier New'];
/** 글자 크기 추천 목록 (px) — 직접 입력도 된다 (2026-11-30 사용자: pt 대신 px, 정해진 값 말고 입력도) */
const SIZES = [10, 12, 13, 14, 15, 16, 18, 20, 24, 28, 32, 36, 40, 48, 60, 72];
const SIZE_MIN = 1;
const SIZE_MAX = 300;

/** 목록에 없는 지금 글꼴(결과 HTML 의 Pretendard 등)도 고른 상태로 보이게 맨 앞에 끼워 넣는다 */
function withCurrent(list: string[], cur: string | undefined): string[] {
  return !cur || list.includes(cur) ? list : [cur, ...list];
}

export type SeCmd =
  | { k: 'toggle'; cmd: 'bold' | 'italic' | 'underline' | 'strikeThrough' }
  | { k: 'align'; cmd: 'justifyLeft' | 'justifyCenter' | 'justifyRight' | 'justifyFull' }
  | { k: 'font'; name: string }
  | { k: 'size'; px: number }
  | { k: 'link'; url: string };

export interface SeApi {
  exec: (c: SeCmd) => void;
}

/** 커서·고른 글자의 지금 모양 — 도구 막대에 표시 (글꼴·크기는 고른 글자가 섞여 있으면 비움) */
export type SeActive = Partial<Record<'bold' | 'italic' | 'underline' | 'strikeThrough', boolean>> & { font?: string; px?: number; /** 고른 글자 크기가 섞여 있을 때 [가장 작은, 가장 큰] */ pxRange?: [number, number] };
type Active = SeActive;

/** 화면에 보일 px — 소수 한 자리까지 (cqw 단위 글자는 27.6px 처럼 나온다) */
const roundPx = (px: number) => Math.round(px * 10) / 10;

/**
 * 고른 범위의 글꼴(첫 글꼴 이름)·크기(px) — 범위 안 글자를 모두 본다.
 * 크기가 섞여 있으면 px 대신 pxRange(가장 작은~큰), 글꼴이 섞여 있으면 font 를 비운다
 */
function selectionStyle(d: Document, box: HTMLElement): Pick<SeActive, 'font' | 'px' | 'pxRange'> {
  const sel = d.getSelection();
  if (!sel?.rangeCount || !box.contains(sel.anchorNode)) return {};
  const r = sel.getRangeAt(0);
  const els = new Set<Element>();
  if (r.collapsed) {
    const n = r.startContainer;
    const e = n.nodeType === 1 ? (n as Element) : n.parentElement;
    if (e) els.add(e);
  } else {
    const root = r.commonAncestorContainer;
    const w = d.createTreeWalker(root.nodeType === 1 ? root : root.parentNode!, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.textContent!.trim() && r.intersectsNode(n) && n.parentElement) els.add(n.parentElement);
  }
  if (!els.size) return {};
  const fonts = new Set<string>();
  const sizes = new Set<number>();
  for (const e of els) {
    const cs = d.defaultView!.getComputedStyle(e);
    fonts.add(cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, ''));
    sizes.add(roundPx(parseFloat(cs.fontSize)));
  }
  const font = fonts.size === 1 ? [...fonts][0] : undefined;
  if (sizes.size === 1) return { font, px: [...sizes][0] };
  return { font, pxRange: [Math.min(...sizes), Math.max(...sizes)] };
}

const BLOCK = 'p,div,li,h1,h2,h3,h4,h5,h6,td,th,blockquote';
const ALIGN = { justifyLeft: 'left', justifyCenter: 'center', justifyRight: 'right', justifyFull: 'justify' } as const;

/**
 * 정렬 — 고른 글자가 걸친 문단(가장 안쪽 블록)마다 style="text-align: …" (SmartEditor 2 가 쓰는 모양).
 * execCommand('justify…') 는 이 미리보기 iframe 에서 성공을 돌려주고도 아무것도 바꾸지 않아 직접 칠한다
 */
function alignBlocks(d: Document, box: HTMLElement, cmd: keyof typeof ALIGN) {
  const sel = d.getSelection();
  if (!sel?.rangeCount) return;
  const range = sel.getRangeAt(0);
  const blockOf = (n: Node | null) => (n instanceof d.defaultView!.Element ? n : n?.parentElement)?.closest<HTMLElement>(BLOCK) ?? null;
  const inBox = (e: HTMLElement | null) => !!e && e !== box && box.contains(e);
  const hit = [...box.querySelectorAll<HTMLElement>(BLOCK)].filter((e) => range.intersectsNode(e));
  // 가장 안쪽 블록만 (감싸개 div 까지 칠하면 다른 문단도 같이 정렬된다)
  let targets = hit.filter((e) => !hit.some((o) => o !== e && e.contains(o)));
  if (!targets.length) {
    const one = blockOf(range.startContainer);
    targets = inBox(one) ? [one!] : [];
  }
  // 문단 없이 글자만 있으면 그 줄을 <p> 로 감싸 정렬
  if (!targets.length) {
    const p = d.createElement('p');
    p.append(...box.childNodes);
    box.append(p);
    targets = [p];
  }
  for (const t of targets) t.style.textAlign = ALIGN[cmd];
}

/**
 * 고칠 수 있는 칸에서만 쓰는 CSS (2026-11-25) — 결과 HTML 은 그대로 두고 편집 화면에서만 덮어쓴다.
 *  - 글자 선택: 고도몰 결과는 규칙 7-6 으로 상세 영역 안 선택을 막는다(selectable.ts, ID 두 개 수준 !important) → 끌어서 여러 글자를 고를 수 있게 다시 허용.
 *    :not(#…) 세 번 = ID 세 개 수준이라 그 규칙을 이긴다. 선택 색도 막아 두었으므로(투명) 보이게
 *  - 커서: 클리핑 글자는 color·-webkit-text-fill-color 가 transparent 라(codegen 클리핑 글자) 커서도 투명 → 커서 색을 따로
 *  - 맞춤법 물결(spellcheck)은 칸에서 끈다 — 영문 제품명마다 빨간 밑줄이 그어져 디자인을 가린다
 *  (바깥 체크무늬 배경은 previewDoc 이 칠한다 — 에디터 테스트 미리보기와 같음)
 */
const EDIT_SCOPE = '[data-pf-edit]:not(#pf-e1):not(#pf-e2):not(#pf-e3)';
const EDIT_CSS = `<style data-pf-tool>${EDIT_SCOPE},${EDIT_SCOPE} *{-webkit-user-select:text!important;-moz-user-select:text!important;user-select:text!important;caret-color:#3e63dd!important}${EDIT_SCOPE}::selection,${EDIT_SCOPE} *::selection{background:rgba(62,99,221,.35)!important}</style>`;

/**
 * Editor 탭의 디자인 화면 — 고칠 수 있는 칸 (contenteditable). 고치면 onEdit 로 HTML 을 알린다.
 * 바깥에서 html 이 바뀌면(HTML 탭에서 고침 등) 다시 그리고, 여기서 고쳐 돌아온 html 이면 다시 그리지 않는다 (커서가 튀지 않게)
 */
export const SeEditorView = forwardRef<SeApi, { html: string; p: EditorProfile; onEdit: (html: string) => void; onActive: (a: Active) => void; warn?: React.ReactNode; /** 되돌리기 기록 — 편집 칸 안 Ctrl+Z·Ctrl+Y 를 여기로 (브라우저 기본 기록 대신) */ history?: EditHistory }>(function SeEditorView(
  { html, p, onEdit, onActive, warn, history },
  ref,
) {
  const frame = useRef<HTMLIFrameElement>(null);
  const emitted = useRef<string | null>(null);
  const [seed, setSeed] = useState(html);
  useEffect(() => {
    if (html !== emitted.current) setSeed(html);
  }, [html]);
  const doc = useMemo(() => {
    const t = document.createElement('template');
    t.innerHTML = seed;
    t.content.querySelectorAll('script').forEach((e) => e.remove());
    // 쇼핑몰 감싸개 안에 고칠 칸 하나 — 이 칸의 내용만 HTML 로 돌려준다 (EDIT_CSS 는 칸 밖이라 결과 HTML 에 들어가지 않음)
    return previewDoc(`${EDIT_CSS}<div data-pf-edit contenteditable="true" spellcheck="false" style="outline:none;min-height:4rem">${t.innerHTML}</div>`, p, { mobile: false, marks: false });
  }, [seed, p]);

  const box = () => frame.current?.contentDocument?.querySelector<HTMLElement>('[data-pf-edit]') ?? null;
  // iframe 안 키 처리기는 처음 불러올 때 한 번 붙이므로 늘 최신 기록을 보게
  const histRef = useRef(history);
  histRef.current = history;
  const timer = useRef(0);
  const emit = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const b = box();
      if (!b) return;
      emitted.current = b.innerHTML;
      onEdit(b.innerHTML);
    }, 250);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // 고칠 때마다 알리고, 커서 위치의 굵게·기울임 등을 도구 막대에 표시
  const onLoad = () => {
    const d = frame.current?.contentDocument;
    const b = box();
    if (!d || !b) return;
    b.addEventListener('input', emit);
    d.addEventListener('selectionchange', report);
    d.addEventListener('keydown', (e) => {
      if (histRef.current) historyKey(e, histRef.current);
    });
    // 되돌리기·다시 실행으로 다시 그렸으면 이어서 누를 수 있게 칸에 초점 (커서는 끝)
    if (history && history.jump > 0) {
      frame.current?.contentWindow?.focus();
      b.focus();
      const r = d.createRange();
      r.selectNodeContents(b);
      r.collapse(false);
      d.getSelection()?.removeAllRanges();
      d.getSelection()?.addRange(r);
    }
  };
  /** 커서·고른 글자의 굵게·기울임·글꼴·크기를 도구 막대에 알린다 */
  const report = () => {
    const d = frame.current?.contentDocument;
    const b = box();
    if (!d || !b) return;
    const a: Active = selectionStyle(d, b);
    for (const c of ['bold', 'italic', 'underline', 'strikeThrough'] as const) {
      try {
        a[c] = d.queryCommandState(c);
      } catch {
        /* 지원 안 함 */
      }
    }
    onActive(a);
  };

  useImperativeHandle(ref, () => ({
    exec: (c) => {
      const d = frame.current?.contentDocument;
      const w = frame.current?.contentWindow;
      const b = box();
      if (!d || !w || !b) return;
      w.focus();
      // 선택이 고칠 칸 밖이면 칸 끝에 커서를 둔다 (도구를 먼저 누른 경우)
      const sel = d.getSelection();
      if (!sel || !sel.rangeCount || !b.contains(sel.anchorNode)) {
        const r = d.createRange();
        r.selectNodeContents(b);
        r.collapse(false);
        sel?.removeAllRanges();
        sel?.addRange(r);
      }
      // SmartEditor 2 처럼 글꼴·크기는 <span style="…"> 로 (예전 <font> 태그 대신)
      d.execCommand('styleWithCSS', false, 'true');
      if (c.k === 'toggle') d.execCommand(c.cmd);
      else if (c.k === 'align') alignBlocks(d, b, c.cmd);
      else if (c.k === 'font') d.execCommand('fontName', false, c.name);
      else if (c.k === 'link') d.execCommand('createLink', false, c.url);
      else if (c.k === 'size') {
        // execCommand 의 크기는 1~7 단계뿐 → 7 로 칠한 뒤 그 자리를 px 값으로 바꾼다
        d.execCommand('fontSize', false, '7');
        b.querySelectorAll<HTMLElement>('[style*="xxx-large"], [style*="-webkit-xxx-large"]').forEach((e) => (e.style.fontSize = `${c.px}px`));
        b.querySelectorAll('font[size="7"]').forEach((f) => {
          const s = d.createElement('span');
          s.style.fontSize = `${c.px}px`;
          s.append(...f.childNodes);
          f.replaceWith(s);
        });
      }
      report(); // 고른 범위가 그대로라 selectionchange 가 안 올 수 있다
      emit();
    },
  }));

  return (
    <div className="edsim__design">
      {/* 호출자가 준 경고(저장 전 주의 등)만 띠로 보인다. 기본 안내(Editor 탭 설명)는 도구 막대의 ⓘ 에 있다 */}
      {warn && <p className="edsim__warn">{warn}</p>}
      <iframe ref={frame} title="에디터 디자인 모드" sandbox="allow-same-origin" srcDoc={doc} onLoad={onLoad} />
    </div>
  );
});

/** SmartEditor 2 도구 막대 — Editor 탭에서만 누를 수 있다 (HTML·TEXT 탭에서는 회색, 설명 툴팁) */
/**
 * common = 오픈마켓용 공통 도구만 (굵게·기울임·밑줄·취소선·정렬·링크). 글꼴·크기는 플랫폼 에디터마다 달라 뺀다.
 * 실제 플랫폼 에디터와 결과가 다를 수 있으므로 화면에 그 안내를 같이 둔다.
 */
export function SeToolbar({ api, enabled, active, onGoEditor, common = false, history }: { api: React.RefObject<SeApi | null>; enabled: boolean; active: Active; onGoEditor?: () => void; common?: boolean; /** 되돌리기·다시 실행 (Editor·HTML 탭 모두) */ history?: EditHistory }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [url, setUrl] = useState('https://');
  const off = enabled ? undefined : 'Editor 탭에서 쓸 수 있습니다';
  const run = (c: SeCmd) => {
    history?.cut(); // 도구 한 번 = 한 단계 (앞의 타이핑과 묶지 않음)
    api.current?.exec(c);
  };
  // 단추를 눌러도 에디터의 글자 선택이 풀리지 않게 (마우스 누름의 기본 동작 = 초점 옮기기 막음)
  const keep = (e: React.MouseEvent) => e.preventDefault();
  const btn = (label: React.ReactNode, title: string, c: SeCmd, on?: boolean) => (
    <Tip content={off ?? title}>
      <button type="button" className={`edsim__tool${on ? ' is-on' : ''}`} disabled={!enabled} aria-pressed={on} aria-label={title} onMouseDown={keep} onClick={() => run(c)}>
        {label}
      </button>
    </Tip>
  );
  return (
    <div className="edsim__tools" role="toolbar" aria-label="SmartEditor 도구">
      {history && (
        <>
          <Tip content="되돌리기 (Ctrl+Z)">
            <button type="button" className="edsim__tool" disabled={!history.canUndo} aria-label="되돌리기" onMouseDown={keep} onClick={history.undo}>
              <Undo2 className="btn__ico" aria-hidden="true" />
            </button>
          </Tip>
          <Tip content="다시 실행 (Ctrl+Y)">
            <button type="button" className="edsim__tool" disabled={!history.canRedo} aria-label="다시 실행" onMouseDown={keep} onClick={history.redo}>
              <Redo2 className="btn__ico" aria-hidden="true" />
            </button>
          </Tip>
          <i />
        </>
      )}
      {!common && (
        <>
          <Select<string>
            size="sm"
            layered
            className="edsim__pick"
            aria-label="글꼴"
            disabled={!enabled}
            value={enabled ? (active.font ?? '') : ''}
            onChange={(v) => v && run({ k: 'font', name: v })}
            options={[{ value: '', label: '글꼴' }, ...withCurrent(FONTS, enabled ? active.font : undefined).map((f) => ({ value: f, label: <span style={{ fontFamily: f }}>{f}</span>, text: f }))]}
          />
          <SizeInput value={enabled ? active.px : undefined} range={enabled ? active.pxRange : undefined} disabled={!enabled} onApply={(px) => run({ k: 'size', px })} />
          <i />
        </>
      )}
      {btn(<b>B</b>, '굵게', { k: 'toggle', cmd: 'bold' }, active.bold)}
      {btn(<em>I</em>, '기울임', { k: 'toggle', cmd: 'italic' }, active.italic)}
      {btn(<u>U</u>, '밑줄', { k: 'toggle', cmd: 'underline' }, active.underline)}
      {btn(<s>S</s>, '취소선', { k: 'toggle', cmd: 'strikeThrough' }, active.strikeThrough)}
      <i />
      {btn('왼쪽', '왼쪽 정렬', { k: 'align', cmd: 'justifyLeft' })}
      {btn('가운데', '가운데 정렬', { k: 'align', cmd: 'justifyCenter' })}
      {btn('오른쪽', '오른쪽 정렬', { k: 'align', cmd: 'justifyRight' })}
      <i />
      <Tip content={off ?? '고른 글자에 링크 걸기'}>
        <button type="button" className={`edsim__tool${linkOpen ? ' is-on' : ''}`} disabled={!enabled} aria-expanded={linkOpen} onMouseDown={keep} onClick={() => setLinkOpen((o) => !o)}>
          링크
        </button>
      </Tip>
      <Tip content="테스트 뷰어에서는 지원하지 않습니다 — 그림·표는 HTML 탭에서 넣어 주세요">
        <span className="edsim__tool is-na" tabIndex={0}>
          사진
        </span>
      </Tip>
      {/* Editor 탭 안내 (예전엔 편집 화면 위 띠) — 마우스를 올리거나 눌러 본다 */}
      <Tip content={EDITOR_NOTE}>
        <span className="edsim__tool is-info" tabIndex={0} aria-label="Editor 탭 안내">
          <Info className="btn__ico" aria-hidden="true" />
        </span>
      </Tip>
      <Tip content="테스트 뷰어에서는 지원하지 않습니다 — 그림·표는 HTML 탭에서 넣어 주세요">
        <span className="edsim__tool is-na" tabIndex={0}>
          표
        </span>
      </Tip>
      {/* HTML·TEXT 탭: 막힌 단추는 툴팁이 안 떠서 이유가 안 보인다 → 막대 안에 바로 안내 + Editor 탭으로 가는 단추 (2026-11-25 사용자: 왜 선택이 안 되는지) */}
      {!enabled && (
        <span className="edsim__off">
          꾸미기 도구는 Editor 탭에서 쓸 수 있습니다
          {onGoEditor && (
            <Button variant="link" onClick={onGoEditor}>
              Editor 탭으로
            </Button>
          )}
        </span>
      )}
      {enabled && linkOpen && (
        <span className="edsim__link">
          <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="링크 주소" onMouseDown={(e) => e.stopPropagation()} />
          <button
            type="button"
            className="edsim__tool"
            onMouseDown={keep}
            onClick={() => {
              if (/^https?:\/\/\S+\.\S+/.test(url)) run({ k: 'link', url });
              setLinkOpen(false);
            }}
          >
            적용
          </button>
        </span>
      )}
    </div>
  );
}

/**
 * 글자 크기 칸 (px) — 숫자를 직접 넣고 Enter, 또는 ▼ 목록(글꼴 상자와 같은 모양)에서 고른다.
 * 고른 글자의 크기가 칸에 보이고, 섞여 있으면 「16~27.6」처럼 범위가 흐리게 보인다.
 * 실제 고도몰 SmartEditor 2 메뉴는 pt 목록이지만, Pagefy 결과·디자인 값이 px 라 px 로 맞춘다 (2026-11-30 사용자)
 */
function SizeInput({ value, range, disabled, onApply }: { value?: number; range?: [number, number]; disabled: boolean; onApply: (px: number) => void }) {
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  // 고치는 중이 아니면 고른 글자의 크기를 따라간다
  useEffect(() => {
    if (!editing) setDraft(value ? String(value) : '');
  }, [value, editing]);
  const apply = (v: string | number) => {
    const n = Math.round(Number(v) * 10) / 10;
    if (!Number.isFinite(n) || n < SIZE_MIN || n > SIZE_MAX) return;
    onApply(n);
  };
  const now = value ? `고른 글자 ${value}px` : range ? `고른 글자 ${range[0]}~${range[1]}px (섞임)` : '';
  return (
    <Popover.Root open={open && !disabled} onOpenChange={setOpen}>
      <Tip content={disabled ? 'Editor 탭에서 쓸 수 있습니다' : `${now ? `${now} — ` : ''}숫자를 넣고 Enter, 또는 ▼ 에서 고르기 (${SIZE_MIN}~${SIZE_MAX}px)`}>
        <Popover.Anchor asChild>
          <label className={`sel sel--sm edsim__size${disabled ? ' is-off' : ''}`} data-state={open ? 'open' : 'closed'}>
            <input
              type="number"
              inputMode="decimal"
              min={SIZE_MIN}
              max={SIZE_MAX}
              step="any"
              placeholder={range ? `${range[0]}~${range[1]}` : '크기'}
              aria-label={`글자 크기 (px)${now ? `: ${now}` : ''}`}
              disabled={disabled}
              value={draft}
              onFocus={() => setEditing(true)}
              onBlur={() => setEditing(false)}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  apply(draft);
                } else if (e.key === 'Escape') {
                  setDraft(value ? String(value) : '');
                  e.currentTarget.blur();
                } else if (e.key === 'ArrowDown' && e.altKey) {
                  e.preventDefault();
                  setOpen(true);
                }
              }}
            />
            <span className="edsim__unit" aria-hidden="true">px</span>
            <Popover.Trigger asChild>
              <button type="button" className="sel__chev edsim__size-btn" aria-label="글자 크기 목록" disabled={disabled}>
                <ChevronDown />
              </button>
            </Popover.Trigger>
          </label>
        </Popover.Anchor>
      </Tip>
      <Popover.Portal>
        <Popover.Content className="sel__list edsim__sizes" align="start" sideOffset={4} collisionPadding={8} onOpenAutoFocus={(e) => e.preventDefault()}>
          <div className="sel__viewport" role="listbox" aria-label="글자 크기 (px)">
            {SIZES.map((px) => (
              <button
                key={px}
                type="button"
                role="option"
                aria-selected={px === value}
                className="sel__opt"
                data-state={px === value ? 'checked' : 'unchecked'}
                onClick={() => {
                  setOpen(false);
                  apply(px);
                }}
              >
                {px}px
                {px === value && (
                  <span className="sel__check">
                    <Check />
                  </span>
                )}
              </button>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * 손보기 상자 — 에디터 테스트와 같은 편집기(도구 막대 + Editor·HTML 탭)를 다른 화면에서 쓸 때 (결과 화면 「손보기」 탭, 2026-11-25 사용자).
 * html 은 원래 서버 주소 그대로 받고 돌려준다. localize = [서버 주소, 미리보기 주소] — 아직 안 올린 그림도 편집 화면에 보이게
 */
/** resetKey 가 바뀌면 편집 화면을 새로 그린다 — 「고친 것 버리기」처럼 같은 html 로 되돌릴 때 (같은 값이면 다시 그리지 않아 고친 모양이 남는다) */
export function SeEditBox({ html, onChange, p, images = [], title, note, warn, resetKey, common = false }: { html: string; onChange: (html: string) => void; p: EditorProfile; images?: [string, string][]; title: string; note?: React.ReactNode; warn?: React.ReactNode; resetKey?: number; /** 오픈마켓: 공통 도구만 */ common?: boolean }) {
  const [tab, setTab] = useState<'editor' | 'html'>('editor');
  const api = useRef<SeApi>(null);
  // 편집 칸 높이 — 아래 손잡이로 조절 (에디터 테스트와 같음)
  const bodyRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<Active>({});
  const localize = (h: string) => images.reduce((acc, [from, to]) => acc.split(from).join(to), h);
  const unlocalize = (h: string) => images.reduce((acc, [from, to]) => acc.split(to).join(from), h);
  // 되돌리기·다시 실행 — resetKey(버리기·원래대로) 때 비운다
  const history = useEditHistory(html, onChange, resetKey);
  return (
    <div className="edsim">
      <div className="edsim__bar">
        <b>{title}</b>
        {note && <span>{note}</span>}
      </div>
      <SeToolbar api={api} enabled={tab === 'editor'} active={active} common={common} onGoEditor={() => setTab('editor')} history={history} />
      <div className="edsim__body" ref={bodyRef}>
        {tab === 'editor' ? (
          <SeEditorView key={`${resetKey ?? 0}-${history.jump}`} ref={api} html={localize(html)} p={p} onEdit={(h) => onChange(unlocalize(h))} onActive={setActive} warn={warn} history={history} />
        ) : (
          <textarea className="edsim__src" value={html} spellCheck={false} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => historyKey(e, history)} aria-label="HTML 고치기" />
        )}
      </div>
      <div className="edsim__modes" role="tablist" aria-label="편집 모드">
        {(
          [
            ['editor', 'Editor'],
            ['html', 'HTML'],
          ] as const
        ).map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={tab === v} className={tab === v ? 'is-on' : ''} onClick={() => setTab(v)}>
            {label}
          </button>
        ))}
      </div>
      <EdsimGrip target={bodyRef} />
    </div>
  );
}

/** 편집 칸 아래 가장자리 손잡이 — 마우스·터치로 끌거나 화살표 키로 높이를 바꾼다 (최소 16rem = 256px) */
export function EdsimGrip({ target }: { target: React.RefObject<HTMLDivElement | null> }) {
  const MIN = 416; // 26rem — CSS 최소 높이와 같게 (너무 작아져 스크롤 영역이 사라지지 않게)
  const setH = (px: number) => {
    const el = target.current;
    if (el) el.style.height = `${Math.max(MIN, Math.round(px))}px`;
  };
  return (
    <Tip content="끌어서 높이 조절 (위·아래 화살표 키도 됩니다)" side="top">
    <div
      className="edsim__grip"
      role="separator"
      aria-orientation="horizontal"
      aria-label="편집 칸 높이 조절"
      tabIndex={0}
      onPointerDown={(e) => {
        const el = target.current;
        if (!el) return;
        e.preventDefault();
        const startY = e.clientY;
        const startH = el.getBoundingClientRect().height;
        const move = (ev: PointerEvent) => setH(startH + ev.clientY - startY);
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const h = target.current?.getBoundingClientRect().height ?? MIN;
        setH(h + (e.key === 'ArrowDown' ? 32 : -32));
      }}
    >
      <span className="edsim__grip-mark" aria-hidden="true" />
    </div>
    </Tip>
  );
}
