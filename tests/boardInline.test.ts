// 고도몰 게시판 글 = 인라인 방식 (규칙 7-2-2, 2026-11-30 test 게시판 실측: 저장할 때 <style> 이 지워지고 인라인 style 은 남음) — yarn test
import { describe, expect, it } from 'vitest';
import { generateMarkup, keepMap } from '../src/lib/codegen';
import { assembleHtml } from '../src/lib/assemble';
import { inlineBoard } from '../src/lib/boardInline';
import { checkOutput, copySection } from '../src/lib/output';
import type { GenerateMeta, Plan, PsdSummary, TextInfo } from '../shared/types';

const text = (id: number, font: string, extra: Partial<TextInfo> = {}): TextInfo =>
  ({ id, path: `t${id}`, text: `글자 ${id}`, lines: [`글자 ${id}`], b: [100, 100 * id, 300, 100 * id + 40], font, size: 40, lineHeight: 52, weight: 400, color: '000000', ls: 0, align: 'left', shape: 'point', baseline: 100 * id + 35, lineTop: 100 * id - 5, anchorX: 100, ...extra }) as TextInfo;
const summary = (texts: TextInfo[], width = 960) => ({ fileName: 'b.psd', width, height: 600, dpi: 72, layers: [], texts, hiddenCount: 0, fonts: [], warnings: [] }) as unknown as PsdSummary;
const plan = { prefix: 'dp-b', sections: [{ id: 's00', name: '본문', y0: 0, y1: 600 }], images: [], engine: 'code', photos: [], keepInImage: [], headings: { '1': 2 } } as unknown as Plan;
const meta: GenerateMeta = { productName: 'b', channel: 'itket', slug: 'b', rev: '20261130', publicRoot: 'https://example.com/data/detail', date: '2026-11-30', target: 'board', board: 'event', boardMode: 'text' }; // 글자 방식 검사 (기본은 이미지 띠 — boardStrips.test.ts)

const build = (m: GenerateMeta, texts: TextInfo[]) => {
  const s = summary(texts);
  const gen = generateMarkup(m, s, plan);
  return { s, gen, html: assembleHtml(m, gen.bundle, gen.sections, s) };
};

describe('게시판 글은 <style> 없이 인라인', () => {
  const { s, gen, html } = build(meta, [text(1, 'Pretendard-Bold'), text(2, 'Pretendard-Regular')]);
  const copy = copySection(html);

  it('<style> 이 없고 최상위에 폭·배율·글자 선택 막기가 인라인으로', () => {
    expect(copy).not.toMatch(/<style[\s>]/i);
    const root = /<div class="dp-b" style="([^"]*)"/.exec(copy)?.[1] ?? '';
    expect(root).toContain('--u:min(1px,calc(100vw / 960))');
    expect(root).toContain('container-type:inline-size');
    expect(root).toContain('max-width:960px');
    expect(root).toContain("font-family:'Pretendard'");
    expect(root).toContain('user-select:none!important');
  });

  it('최상위 바로 아래 자식은 cqw 배율, 모든 요소에 초기화', () => {
    expect(copy).toMatch(/<section class="dp-b-s"[^>]*style="[^"]*--u:calc\(100cqw \/ 960\)/);
    expect(copy).toMatch(/<h2 [^>]*style="margin:0;padding:0;border:0;font:inherit;color:inherit/);
    // 글자 선택 막기는 최상위 한 번만 (요소마다 반복하지 않음)
    expect(copy.match(/(?<![-\w])user-select:none!important/g)?.length).toBe(1);
  });

  it('class 규칙(-sec·-row·줄 안 칸)이 인라인으로 옮겨지고, 원래 인라인 값이 뒤에 남는다', () => {
    expect(copy).toMatch(/class="dp-b-row"[^>]*style="[^"]*display:flex;align-items:flex-start/);
    // 줄 안 글자: flex:none·nowrap 다음에 원래 글자 크기(calc var)가 와서 이긴다
    expect(copy).toMatch(/flex:none;white-space:nowrap;[^"]*font-size:calc\(40 \* var\(--u,[\d.]+px\)\)/);
  });

  it('var(--u) 에는 기본값(PC 최대 폭 배율 px)이 붙는다 — 저장 서버가 --u 만 지워도 크기가 무효가 되지 않게', () => {
    expect(copy).not.toMatch(/var\(--u\)/);
    expect(copy).toMatch(/var\(--u,[\d.]+px\)/);
  });

  it('미리보기용 Pretendard 는 문서 <head> 에만 (복사 구간에는 없음)', () => {
    expect(html.split('<body')[0]).toContain('pretendard.min.css');
    expect(copy).not.toContain('pretendard.min.css');
  });

  it('태그 사이에 두 칸 이상 공백·줄바꿈이 없다 (고도몰 게시판이 연속 공백을 &nbsp; 로 바꿔 줄이 밀림)', () => {
    expect(copy).not.toMatch(/>\s{2,}</);
    expect(copy).not.toMatch(/>\n/);
  });

  it('점검·재검증이 게시판 기준으로 본다 (<style> 없음을 오류로 보지 않음)', () => {
    const checks = checkOutput({ plan: gen.bundle.plan, html, report: '' }, s, 'https://example.com/data/post/itket/event/2026/b', undefined, 'board');
    expect(checks.filter((c) => c.level === 'error')).toEqual([]);
    expect(checks.some((c) => /max-width:960px 가 없음|user-select/.test(c.message))).toBe(false);
  });

  it('게시판에 <style> 이 남으면 오류', () => {
    const checks = checkOutput({ plan: gen.bundle.plan, html: html.replace('<div class="dp-b"', '<style>.x{}</style><div class="dp-b"'), report: '' }, s, 'https://example.com/data/post/itket/event/2026/b', undefined, 'board');
    expect(checks.some((c) => c.level === 'error' && /게시판 글에 <style>/.test(c.message))).toBe(true);
  });
});

describe('상품 상세는 그대로 <style>', () => {
  it('target 없으면 <style> + class', () => {
    const { html } = build({ ...meta, target: undefined, board: undefined }, [text(1, 'Pretendard-Bold')]);
    expect(copySection(html)).toMatch(/<style>/);
  });
});

describe('게시판은 Pretendard 밖 웹폰트 글자를 이미지로', () => {
  it('프리젠테이션 글자 → 이미지(게시판), 상품 상세는 글자', () => {
    const s = summary([text(1, 'Freesentation-5Medium'), text(2, 'Pretendard-Regular')]);
    expect(keepMap(s, plan, false, true, false).get(1)).toMatch(/웹폰트/);
    expect(keepMap(s, plan, false, true, false).has(2)).toBe(false);
    expect(keepMap(s, plan).has(1)).toBe(false);
  });
});

describe('inlineBoard', () => {
  it('img 는 스킨 !important 를 이기게 max-width:none!important, br 은 건드리지 않음', () => {
    const out = inlineBoard('<div class="p"><section class="p-s"><img class="p-img" src="a.jpg" alt="a" style="width:10px"><p>a<br>b</p></section></div>', { prefix: 'p', width: 860, family: 'x' });
    expect(out).toMatch(/<img [^>]*style="[^"]*max-width:none!important[^"]*;width:10px"/);
    expect(out).toContain('a<br>b');
    expect(out).not.toMatch(/<br style/);
  });
  it('최상위 밖은 그대로', () => {
    const src = '<p class="x">밖</p><div class="p"></div>';
    expect(inlineBoard(src, { prefix: 'p', width: 860, family: 'x' })).toMatch(/^<p class="x">밖<\/p>/);
  });
});
