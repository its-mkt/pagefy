// 오픈마켓 위험 점검 (규칙 7-3-2, 2026-11-30) — 지워지거나 덮여도 안 깨질 것만 통과 — yarn test
import { describe, expect, it } from 'vitest';
import { marketRisks } from '../src/lib/marketRisk';

const img = (n: number) => `<img src="https://example.com/d/s00_bg${n}.jpg" alt="띠 ${n}" width="780" height="300" style="display:block;width:100%;height:auto;border:0">`;
// 섹션 이미지 방식 (7-3-1 1항) 출력 모양
const strips = `<div class="dp-x-s00">\n  ${img(1)}\n  <h2 style="margin:0;padding:0">${img(2)}</h2>\n  ${img(3)}\n</div>`;

describe('marketRisks', () => {
  it('섹션 이미지 방식 출력은 오류·경고가 없다', () => {
    expect(marketRisks(strips, 'max-width:780px;margin:0 auto')).toEqual({ errors: [], warns: [] });
  });

  it('글자 HTML 을 겹쳐 놓는 방식은 깨질 요소를 모두 찾는다', () => {
    const textHtml = `<div style="overflow:hidden;background-image:url('https://e.com/a.jpg');min-height:986px;padding-top:98px"><p style="margin:0;white-space:nowrap;font-size:16px;line-height:20.5px;width:412px;margin-left:98px">NEW</p></div>`;
    const { errors, warns } = marketRisks(textHtml, 'max-width:780px;margin:0 auto');
    expect(errors).toEqual(expect.arrayContaining(['CSS 배경 그림·그라데이션(url()·gradient)', 'overflow 숨김 (글자가 길어지면 잘림)', 'px 줄 간격 (대체 글꼴·모바일 고정 글자에서 줄이 겹침)', '글자·칸의 고정 px 폭 (휴대폰에서 넘침 — % 로)', '글자·칸의 고정 높이 (글자가 길어지면 잘림)']));
    expect(warns).toContain('줄바꿈 막기(nowrap — 대체 글꼴이 넓으면 가로 넘침)');
  });

  it('배치·태그·속성·이미지 형식', () => {
    const html = `<div style="display:flex;gap:10px"><div style="float:left;position:relative;z-index:2;transform:rotate(3deg)"><svg></svg><picture><img src="https://e.com/a.webp" srcset="a.webp 2x" data-x="1"></picture></div></div><a href="https://e.com">x</a>`;
    const { errors } = marketRisks(html, undefined);
    for (const label of ['flex·grid·columns 배치', 'float 배치', 'position (겹치기·떠 있기)', 'z-index', 'transform (변형·회전)', '<svg>', '<picture>·<source>', '링크 <a>', 'srcset·sizes (src 하나만)', 'data-* 속성', 'JPG·PNG·GIF 가 아닌 이미지 형식(svg·webp·avif)']) expect(errors).toContain(label);
  });

  it('http·base64 이미지, 음수 자간·여백, CSS 함수·변수', () => {
    const html = `<img src="http://e.com/a.jpg"><p style="letter-spacing:-1px;margin-top:-4px;font-size:calc(2 * var(--u));--u:1px">가</p>`;
    const { errors } = marketRisks(html, undefined);
    for (const label of ['https 가 아닌 이미지 주소(base64·http·상대 경로)', '음수 자간 (대체 글꼴에서 글자가 겹침)', '음수 여백·위치', 'calc()·var() 같은 CSS 함수', 'CSS 변수']) expect(errors).toContain(label);
  });

  it('장식은 경고만 (지워져도 배치는 그대로)', () => {
    const { errors, warns } = marketRisks(`<p style="border-radius:8px;box-shadow:0 1px 2px #000;opacity:.9">가</p><!-- 메모 -->`, undefined);
    expect(errors).toEqual([]);
    expect(warns).toEqual(expect.arrayContaining(['둥근 모서리(border-radius — 스마트스토어 무시 보고)', '그림자·외곽선', '투명도(opacity)', 'HTML 주석']));
  });

  it('플랫폼 규칙: 스마트스토어 table, ESM max-width', () => {
    expect(marketRisks('<table><tr><td>a</td></tr></table>', undefined, { noTable: true }).errors).toContain('<table>');
    expect(marketRisks(strips, 'max-width:860px', { noMaxWidth: true }).errors).toContain('max-width');
  });
});
