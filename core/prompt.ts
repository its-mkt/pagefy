// Claude 에게 보내는 지시문·자료 구성 (로컬 서버와 Supabase 함수가 같이 쓴다 — Node·Deno 공용, 순수 TS)
// 현재 생성 방식 = 구조 계획(plan, engine "code") 한 번 → 마크업은 화면 프로그램이 PSD 값으로 만든다 (psd2html build.js 방식, 2026-11-23~).
// 섹션별 마크업(section)은 옛 방식으로 저장된 작업(engine 없음)을 이어 하거나 고칠 때만 쓴다.
import type Anthropic from '@anthropic-ai/sdk';
import { type GenerateMeta, type PlanRequest, type ReviewRequest, type SectionRequest, type Tile, imageBaseUrl } from '../shared/types.ts';
import { trimRules } from './rules.ts';
import { GODO_BOARD_MAX_W, GODO_MAX_W, godoRootCss } from '../shared/width.ts';

/** 두 단계 공통 지시 (시스템 프롬프트 앞부분). 규칙 본문은 원본 그대로 뒤에 붙인다 → 두 단계가 같은 캐시를 쓴다 */
const SERVICE_PREFACE = `너는 통이미지 디자인(상품 상세페이지·랜딩·콘텐츠) PSD를 HTML 마크업으로 바꾸는 웹 서비스 "Pagefy" 안에서 일한다.
아래 <rules> 는 팀이 정한 "상세페이지 마크업 변환 규칙" 원본이다. 이 규칙을 그대로 따른다.

<service_context>
이 규칙은 원래 Claude Code + Photoshop MCP 작업용으로 쓰였다. 이 서비스에서는 역할이 이렇게 나뉜다.
- PSD 읽기(3절)는 프로그램이 이미 했다. 너는 프로그램이 뽑은 "보이는 레이어 목록 + 텍스트 레이어 값"과 PSD 합성 렌더 조각(타일 이미지)을 받는다.
  숨김 레이어는 이미 빠져 있다. 텍스트 값(size·lineHeight·ls·lineTop·anchorX·baseline)은 규칙 4-1 공식으로 미리 계산돼 있다. 다시 환산하지 않는다.
- 현재 서비스는 "구조 계획" 방식이다. 너는 구조(섹션 경계·사진 띠·이미지에 남길 글자·제목 단계)만 정하고,
  HTML·CSS(글자 위치·크기·줄바꿈·자간·색·폰트)와 배경 이미지 자르기·파일명은 프로그램이 PSD 값으로 만든다.
  섹션 단계 요청(옛 방식으로 만든 작업)을 받으면 그 요청의 <task> 와 함께 온 계획대로 그 섹션의 마크업을 쓴다.
- 이미지 업로드(6절 FTP)와 9절 검증(브라우저 대조·URL 200 확인)은 사람과 프로그램이 한다. 너는 하지 않고, 보고의 "미검증 항목"에 적는다.
- 고도몰 폰트 고정(5절 9항)은 프로그램이 한다: 'dp-pretendard' @font-face(쓴 글자만 담은 조각)·버전 고정 Pretendard @import·font-synthesis·text-size-adjust·color-scheme·전화번호 링크 방지,
  font-family 'Pretendard' 앞에 'dp-pretendard' 붙이기. 마크업을 쓰는 경우에도 Pretendard @import·@font-face 와 그 고정 속성은 쓰지 않는다.
- 고도몰 상세 영역은 최대 860px 이다(7-2), 게시판 글 본문은 최대 980px(7-2-2, 창 폭에 따라 691~980px 로 변함). 최상위 max-width 는 min(PSD 폭, 최대 폭)px — PSD 가 더 넓으면 그 안에서 전체가 비율대로 줄고, 좁으면 늘리지 않고 가운데.
  크기 숫자는 PSD px 그대로 calc(N * var(--u)), --u = 100cqw / PSD 폭. 이것도 프로그램이 넣는다.
- 고도몰 글자 선택 막기(7-6, 상세 영역 안 전부·예외 없음)는 프로그램이 CSS 를 넣는다. user-select·::selection·user-drag CSS 를 쓰지 않는다.
- 모바일은 이미지처럼 비율 축소만 한다(7-5). @media·@container 재배치·글자 크기 변경, max(12px, …) 최소 글자 크기를 쓰지 않는다.
- 네가 따를 핵심: 1절 기본 원칙, 4절(이미지로 굽는 텍스트 판단), 5절 레이아웃·폰트, 7절 HTML 작성 방식(채널별), 8절 검색 최적화(제목 구조·alt), 10절 하지 말 것.

자료 해석:
- 좌표는 모두 PSD 원본 px (문서 왼쪽 위 = 0,0). b = [left, top, right, bottom].
- 텍스트 lineTop = CSS 줄 상자 위쪽 y, anchorX = 정렬 기준 x (left 면 왼쪽 끝, center 면 가운데, right 면 오른쪽 끝).
- runs 가 있으면 글자 범위별 스타일이 섞인 것이다. lineHeights 가 있으면 줄마다 행간이 다른 것이다(줄 순서대로, 그 줄의 가장 큰 행간 = 4-1).
- fx 에 "fill N%" 가 있으면 글자 칠 불투명도다. "fill 0%" 와 stroke 가 같이 있으면 속 빈 외곽선 글자다.
- bakeHint 가 있는 텍스트는 이미지로 굽는 대상이다 (4절 표). bakeHint 가 "규칙 5절 이미지로 굽는 폰트"로 시작하면 검토 없이 반드시 굽는다.
- 타일 이미지는 PSD 합성 렌더(글자 포함)를 자른 것이다. 디자인 확인·섹션 경계·사진 영역 판단에 쓴다. 글자는 타일에서 읽지 말고 텍스트 레이어 값을 쓴다(1절 1항).
- 프로그램이 만드는 배경은 텍스트 레이어를 뺀 브라우저 재합성이라 조정 레이어와 일부 효과(내부 그림자·경사·새틴·패턴)가 빠지고 그림자·광선·오버레이·획은 근사치다.
  프로그램 경고에 그런 레이어가 있으면 보고에 적는다.
</service_context>`;

export function buildSystem(rulesText: string): Anthropic.Beta.BetaTextBlockParam[] {
  return [{ type: 'text', text: `${SERVICE_PREFACE}\n\n<rules>\n${trimRules(rulesText)}\n</rules>`, cache_control: { type: 'ephemeral' } }];
}


const channelFolder = (m: GenerateMeta) => ({ itket: '아이티켓', oncore: '온코어', zbyhp: 'zbyhp', cadkorea: 'cadkorea', openmarket: '오픈마켓' })[m.channel];
const htmlMode = (m: GenerateMeta) => (m.channel === 'openmarket' ? '7-3 오픈마켓 (섹션 이미지 + 제목 띠, 7-3-1)' : m.target === 'board' ? '7-2-2 고도몰 게시판 (고유 접두사 class + 인라인 style, <style> 없음 — 프로그램이 옮긴다)' : '7-2 고도몰용 (<style> + 고유 접두사)');

function jobBlock(meta: GenerateMeta) {
  return `<job>
제품명(폴더명): ${meta.productName}
채널 폴더: ${channelFolder(meta)} (${meta.channel}) → HTML 작성 방식: ${htmlMode(meta)}
${meta.channel !== 'openmarket' && meta.target === 'board' ? `올릴 곳: 고도몰 게시판 글 (규칙 7-2-2 — 최대 ${GODO_BOARD_MAX_W}px, h1 없음·글 제목 h3, 상품 상세 기준인 h3 숨김·상품명 h1 은 적용하지 않음. 저장할 때 <style> 이 지워져 프로그램이 인라인 style 로 만들고, Pretendard 가 아닌 웹폰트 글자는 이미지로 남긴다)\n` : ''}제품슬러그: ${meta.slug} / rev: ${meta.rev} / 작성일: ${meta.date}
image_base_url: ${imageBaseUrl(meta)}
결과 파일: ${meta.productName}.html (이미지: img/)
</job>`;
}

function docBlock(d: { fileName: string; width: number; height: number; dpi: number; fonts: { name: string; mapped: boolean; bake?: boolean; count: number }[]; warnings: string[] }, extra = '') {
  return `<psd>
파일: ${d.fileName} / ${d.width}×${d.height}px / ${d.dpi}ppi${extra}
폰트: ${d.fonts.map((f) => `${f.name}×${f.count}${f.bake ? ' (이미지로 굽는 폰트)' : f.mapped ? '' : ' (웹폰트 표에 없음)'}`).join(', ') || '없음'}
${d.warnings.length ? `프로그램 경고:\n${d.warnings.map((w) => `- ${w}`).join('\n')}` : ''}
</psd>`;
}

function tileBlocks(tiles: Tile[]): Anthropic.Beta.BetaContentBlockParam[] {
  const out: Anthropic.Beta.BetaContentBlockParam[] = [];
  tiles.forEach((t, i) => {
    out.push({ type: 'text', text: `타일 ${i + 1}/${tiles.length}: y ${t.y0}~${t.y1}px` });
    out.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: t.data } });
  });
  return out;
}

const extraBlock = (extra?: string) =>
  extra?.trim() ? `\n<extra_instructions>\n담당자 추가 지시 (규칙과 충돌하면 규칙을 따르고 보고에 적는다):\n${extra.trim()}\n</extra_instructions>\n` : '';

const PLAN_TASK = `<task>
지금은 구조 계획 단계다. HTML·CSS 는 쓰지 말고 아래 두 블록만 출력한다 (블록 밖에 다른 글 없이).
글자 위치·크기·줄바꿈·자간·색·폰트와 배경 이미지 자르기·파일명은 모두 프로그램이 PSD 값으로 계산한다. 너는 구조만 정한다.

<plan>
{"prefix":"dp-...","engine":"code",
 "sections":[{"id":"s00","name":"메인 비주얼","y0":0,"y1":1300}],
 "photos":[{"section":"s00","y0":575,"y1":1085,"role":"hero-product","alt":"..."}],
 "keepInImage":[{"id":123,"reason":"..."}],
 "headings":{"101":2,"105":3}}
</plan>
<report>
(보고: 섹션 수와 나눈 근거, 사진 띠로 뺀 영역과 판단, 이미지에 남긴 글자와 사유, 폰트 매핑, CSS로 못 옮겨 이미지에 남는 효과, 검색 최적화 제안(8-3 4항), 미검증 항목)
</report>

항목별 기준:
- prefix: 규칙의 고유 접두사 규칙을 따른다 (dp- 로 시작). engine 은 항상 "code".
- sections: PSD 디자인의 섹션 단위로 위에서 아래로 빈틈없이 나눈다 (첫 y0 = 0, 앞 섹션 y1 = 다음 섹션 y0, 마지막 y1 = 문서 높이). id 는 s00 부터 차례로, name 은 섹션 제목을 짧게.
  글자 수·높이로 더 쪼개지 않는다 (세로 3000px 넘는 배경은 프로그램이 나눈다). 경계 y 는 어떤 텍스트 bounds(b)도 가로지르지 않아야 한다.
- photos: 글자와 겹치지 않는 전체 폭 제품·정보 사진 띠. 배경이 아니라 <img alt> 로 나간다 (8-2 7항).
  문서 폭 전체를 쓰고, 어떤 텍스트 레이어 bounds(b)와도 세로 범위가 겹치지 않아야 한다. section 은 띠가 들어갈 섹션 id 이고 y0·y1 은 그 섹션 안이다.
  alt 를 줄 만한 사진(제품 외관·구성·사용 장면·화면·인증 배지 등)만 넣는다. 장식 배경·무늬·그라데이션은 넣지 않는다 (배경으로 남는다).
  role 은 파일명용 영문 소문자·하이픈 (예: hero-product), alt 는 그림 내용을 설명하는 한국어.
- keepInImage: HTML 글자로 바꾸지 않고 배경 픽셀에 그대로 남길 텍스트 레이어 id(<texts> 의 id)와 사유.
  bakeHint 가 있는 텍스트는 프로그램이 자동으로 더하므로 적지 않는다. 효과가 있다는 이유만으로 적지 않는다:
  드롭섀도·외부 광선(text-shadow)·색상 오버레이(color)·획(-webkit-text-stroke)·선형 그라데이션 오버레이(background-clip:text)는 프로그램이 값을 읽었으면 CSS 로 옮기고, 못 옮기면 자동으로 이미지에 남긴다.
  이미지·그라데이션 레이어가 클리핑 마스크로 얹힌 글자(제품명 제목 등)는 적지 않는다: 고도몰은 프로그램이 실제 글자로 두고 PSD 색을 background-clip:text 로 칠하되 기울임·획·그림자 등 효과가 더 걸린 것은 자동으로 이미지에 남기고(4절 표, 사용자 지시 2026-11-23·11-30),
  오픈마켓은 프로그램이 자동으로 이미지에 남긴다. 그런 글자가 제목이면 headings 에 넣고, 그 글자를 덮는 사진 띠(photos)를 만들지 않는다.
  그 밖에 남겨야 할 것만 적는다: 도표·그림에 구워진 번호 라벨, 로고 타입, 사진 위에 얹혀 사진과 함께 있어야 하는 글자 등. 없으면 [].
- headings: 텍스트 레이어 id → 제목 단계. 글자가 있는 섹션마다 대제목 하나만 2 (h2), 소제목은 3·4 (8-2 1항, 7-2-1 — 고도몰 소제목 태그 처리는 프로그램이 한다).
  적지 않은 텍스트는 본문(p)이 된다. id 는 <texts> 의 id.

plan 은 올바른 JSON 이어야 한다 (주석·끝 쉼표 금지). id 는 숫자로 쓰고, headings 의 키만 문자열이다.
</task>`;

/**
 * 오픈마켓 출력 방식 (규칙 7-3-1 1항·1-1항) — src/lib/codegen.ts 의 OPENMARKET_SECTION_IMAGE·sectionStrips 와 같게.
 * 계획 보고가 실제 출력과 다르게 쓰이던 것(「HTML 글자로 남는다」·「inline-block 줄」 등, 2026-11-27 ZGX 확인)을 막는다
 */
const OPENMARKET_TASK = `
<openmarket_output>
이 작업은 오픈마켓이다. 프로그램은 글자를 HTML 로 내지 않는다:
- 섹션마다 배경과 글자를 합친 이미지로 내보내고, 제목(headings 의 2·3) 위·아래 빈 줄에서 띠로 나눠 제목 띠를 <h2>/<h3> 로 감싼다. 띠마다 그 띠의 글자 원문이 alt 가 된다.
- 그래서 이 작업에서 중요한 것은 sections 경계(텍스트 bounds 를 가로지르지 않기)와 headings(섹션마다 대제목 2 하나, 소제목 3) 두 가지다.
  제목과 본문이 좌우로 나란히 붙어 있으면 띠를 못 나눠 그 제목은 <hN> 이 되지 않는다 — 보고의 제목 구조에 그렇게 적는다.
- photos·keepInImage 는 결과에 영향이 없다 (모든 글자·사진이 섹션 이미지에 들어감). photos 는 [] 로, keepInImage 는 [] 로 둔다.
- 보고에 "HTML 글자로 남는다", "inline-block 줄", "글자 크기 고정 때 줄바꿈" 처럼 글자 HTML 을 전제로 한 문장을 쓰지 않는다.
  검색 최적화 항목에는 "글자는 이미지 alt 와 제목 띠(<h2>/<h3>)로만 전달된다"고 적는다.
</openmarket_output>`;

// 오픈마켓 출력 방식은 이미지 하나 (「글자 섞기」 안내는 뺐다 — 2026-11-30 사용자: 이미지로 통합, 규칙 7-3-1 1-2항)
const planTask = (meta: GenerateMeta) => (meta.channel === 'openmarket' ? PLAN_TASK + OPENMARKET_TASK : PLAN_TASK);

export function buildPlanMessages(req: PlanRequest): Anthropic.Beta.BetaMessageParam[] {
  const { meta, summary, tiles } = req;
  const head = `${jobBlock(meta)}

${docBlock(summary, `\n사용 레이어 ${summary.layers.length}개 / 제외(숨김) ${summary.hiddenCount}개 / 텍스트 ${summary.texts.length}개${meta.channel === 'openmarket' ? '' : `\n최상위 폭·배율 (고도몰 ${meta.target === 'board' ? `게시판 본문 최대 ${GODO_BOARD_MAX_W}` : `상세 영역 최대 ${GODO_MAX_W}`}px, 프로그램이 넣는다 — 참고용):\n${godoRootCss('{prefix}', summary.width, meta.target)}`}`)}

<layers>
${JSON.stringify(summary.layers)}
</layers>

<texts>
${JSON.stringify(summary.texts)}
</texts>
${extraBlock(req.extra)}
아래는 PSD 합성 렌더 타일이다 (위에서부터 순서대로, 각 타일 위에 원본 y 범위를 적었다).`;
  // 첫 user 메시지 끝에 캐시 지점 — 수정 요청(revision)은 같은 타일·레이어를 다시 보내므로 5분 안이면 캐시로 읽는다 (비용 절감)
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: [{ type: 'text', text: head }, ...tileBlocks(tiles), { type: 'text', text: planTask(meta), cache_control: { type: 'ephemeral' } }] }];
  if (req.revision) {
    messages.push({ role: 'assistant', content: req.revision.previous });
    const imgs = req.revision.images ?? [];
    const ask = `수정 요청:\n${req.revision.feedback}\n\n고친 구조 계획을 같은 두 블록(<plan>, <report>)으로 전체 다시 써 줘.`;
    if (!imgs.length) messages.push({ role: 'user', content: ask });
    else
      // 담당자가 붙인 사진 (2026-11-30) — 문제 위치를 보여 주는 캡처. PSD 타일과 헷갈리지 않게 알리고, 구조 계획으로 고칠 수 없는 것은 보고에 적게 한다
      messages.push({
        role: 'user',
        content: [
          {
            type: 'text',
            text: `담당자가 수정 요청과 함께 사진 ${imgs.length}장을 붙였다. PSD 타일이 아니라 결과 미리보기·쇼핑몰 화면 캡처 등으로, 고칠 곳을 보여 주려는 것이다.
사진에서 가리키는 곳을 위 PSD 타일·<texts> 의 레이어(id·y 위치)와 맞춰 보고 구조 계획(sections·photos·keepInImage·headings)으로 고친다.
글자 위치·크기·자간·색·배경 색처럼 프로그램이 PSD 값으로 계산하는 것은 구조 계획으로 못 고친다 — 그런 문제는 고친 척하지 말고 보고의 「미검증 항목」에 적는다.`,
          },
          ...imgs.flatMap((im, i): Anthropic.Beta.BetaContentBlockParam[] => [
            { type: 'text', text: `첨부 사진 ${i + 1}/${imgs.length}${im.name ? ` (${im.name.slice(0, 60)})` : ''}` },
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: im.data } },
          ]),
          { type: 'text', text: ask },
        ],
      });
  }
  return messages;
}

function sectionTask(req: SectionRequest) {
  const goodomall = req.meta.channel !== 'openmarket';
  return `<task>
지금은 섹션 단계다 (옛 방식 작업: 계획 + 섹션별 마크업). 위 계획의 섹션 ${req.sectionId} 하나만 마크업한다. 다른 섹션·문서 머리·복사 구간 주석·공통 <style> 은 쓰지 않는다 (프로그램이 합친다).
font-family 는 'Pretendard', … 로만 쓴다 (앞의 'dp-pretendard' 는 프로그램이 붙인다). Paperlogy 등 다른 웹폰트가 필요하면 계획의 공통 <style> 을 따른다.
텍스트 값은 받은 숫자를 그대로 쓴다. runs 는 <strong>/<span> 으로, lineHeights 는 줄을 나눠 각 줄에 그 값을, "fill 0%" + stroke 는 color:transparent + -webkit-text-stroke 로.
아래 세 블록만 출력한다 (블록 밖에 다른 글 없이).

<section_html>
(이 섹션 요소 하나. 맨 앞에 <!-- ${req.sectionId} 섹션이름 --> 주석.
 ${goodomall ? `<section class="{prefix}-sec {prefix}-${req.sectionId}" aria-labelledby="{prefix}-${req.sectionId}-h"> … </section> 형태, 크기는 calc(n * var(--u)) (7-2), 스타일은 클래스로` : '<div style="…"> … </div> 형태, 모든 스타일 인라인·px 고정 (7-3), class 는 위치 표시용으로만'}
 이 섹션의 이미지는 계획의 파일명 그대로 image_base_url 뒤에 붙여 절대 주소로 쓴다. 계획에 없는 파일은 쓰지 않는다)
</section_html>
<section_css>
${goodomall ? '(이 섹션 전용 CSS. 모든 선택자는 .{prefix} .{prefix}-' + req.sectionId + ' 로 시작. 공통 CSS 에 이미 있는 것은 다시 쓰지 않는다)' : '(오픈마켓이므로 비워 둔다)'}
</section_css>
<section_notes>
(1~3줄: 이 섹션에서 이미지로 구운 텍스트, 계획과 다르게 한 것과 이유, 남은 문제)
</section_notes>
</task>`;
}

export function buildSectionMessages(req: SectionRequest): Anthropic.Beta.BetaMessageParam[] {
  const { meta, bundle } = req;
  const sec = bundle.plan.sections.find((s) => s.id === req.sectionId);
  // 모든 섹션 요청이 똑같이 갖는 앞부분 (계획) → 캐시 지점. 섹션별 자료는 그 뒤에 둔다
  const shared = `${jobBlock(meta)}

${docBlock(req.doc)}

<plan_result>
<plan>
${JSON.stringify(bundle.plan)}
</plan>
<style>
${bundle.style}
</style>
<notes>
${bundle.notes}
</notes>
</plan_result>
${extraBlock(req.extra)}`;
  const images = bundle.plan.images.filter((im) => im.file.startsWith(`${req.sectionId}_`));
  const specific = `<section_input>
섹션: ${req.sectionId} ${sec ? `"${sec.name}" y ${sec.y0}~${sec.y1}px (섹션 높이 ${sec.y1 - sec.y0}px — 섹션 안 좌표는 y - ${sec.y0})` : ''}
이 섹션 이미지: ${images.map((im) => `${im.file} (${im.kind}, ${im.x0},${im.y0}~${im.x1},${im.y1}${im.alt ? `, alt "${im.alt}"` : ''}) → ${imageBaseUrl(meta)}/${im.file}`).join(' | ') || '없음'}
<layers>
${JSON.stringify(req.layers)}
</layers>
<texts>
${JSON.stringify(req.texts)}
</texts>
</section_input>
아래는 이 섹션 범위의 PSD 합성 렌더 타일이다.`;
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    { type: 'text', text: shared, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: specific },
    ...tileBlocks(req.tiles),
    { type: 'text', text: sectionTask(req) },
  ];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content }];
  if (req.revision) {
    messages.push({ role: 'assistant', content: req.revision.previous });
    messages.push({ role: 'user', content: `수정 요청:\n${req.revision.feedback}\n\n고친 결과를 같은 세 블록(<section_html>, <section_css>, <section_notes>)으로 전체 다시 써 줘.` });
  }
  return messages;
}

// ───── 마크업 재검증 — Claude 정밀 검토 (2026-11-27 사용자 지시) ─────
// 코드 재검증(src/lib/review.ts)은 태그·속성·포함 여부처럼 셀 수 있는 것을 본다. 여기서는 판단이 필요한 것만 본다.
// 타일 이미지 없이 글자 자료만 보낸다 — 시스템 프롬프트(규칙)는 계획과 같아 5분 안이면 캐시로 읽는다

const REVIEW_TASK = `<task>
지금은 마크업 재검증 단계다. 프로그램이 만든 마크업을 규칙(<rules>)에 비춰 정밀하게 검토한다. 마크업을 다시 쓰지 않는다.
<code_findings> 는 프로그램이 이미 센 결과다 (태그·속성·alt 유무·텍스트 포함 여부). 같은 말을 되풀이하지 말고, 판단이 필요한 것을 본다.

세 관점으로 나눠 본다:
1. rules (규칙·플랫폼): 채널 방식(7-2 고도몰 / 7-3·7-3-1 오픈마켓)과 7-4 플랫폼 제약에 비춰, 프로그램이 셀 수 없는 문제
   — 예: 섹션 나눔이 주제와 맞지 않음, 고도몰인데 붙여넣으면 스킨과 부딪칠 구조, 오픈마켓에서 지워지면 의미가 사라지는 곳
2. seo (SEO·GEO·AEO·alt·마크업): 8-2·8-3·8-4
   — 제목이 그 섹션 주제를 나타내는지 (장식 영문 문구가 h2 이고 실제 주제가 p 인 경우 등), 제목 단계가 의미와 맞는지
   — alt 가 보이는 것을 구체적으로 말하는지, 정식 모델명 표기 통일, 키워드 나열, 장식 이미지에 의미 없는 alt
   — 핵심 사실(모델명·부품·용량·크기·무게·포트·OS·보증)이 글자로 있는지, 스펙·나열이 표·목록 구조인지
   — CSS 를 끄고 읽었을 때 순서가 의미대로인지, 한 문단만 떼어 읽어도 무엇의 정보인지 알 수 있는지
3. layers (PSD 레이어 대응): <texts> 와 마크업을 대조
   — kept(이미지에 남긴 사유)가 있는 글자 중 사유가 약하거나, 제목·본문·수치라서 글자로 두는 게 맞는 것 (4절: 텍스트 레이어는 텍스트로가 원칙)
   — 마크업에서 글자가 다른 레이어와 합쳐져 문장이 끊기거나 순서가 바뀐 곳, 같은 글이 두 번 나오는 곳
   — PSD 문구의 오탈자는 고치지 말고 info 로만 알린다 (10절: 문구는 PSD 에서만)

출력은 아래 블록 하나만 (블록 밖에 다른 글 없이):
<review>
{"summary":"검토 결론 한두 문장",
 "passes":[
  {"key":"rules","findings":[{"level":"warn","message":"무엇이 왜 문제인지 (규칙 절 번호)","where":"섹션 이름·레이어 id·글자 일부","fix":"어떻게 고치면 되는지"}]},
  {"key":"seo","findings":[]},
  {"key":"layers","findings":[]}],
 "falsePositives":[{"finding":"code_findings 의 해당 줄 일부","why":"오탐이라고 보는 이유"}],
 "planFix":"구조 계획에 보낼 수정 요청 (없으면 빈 문자열)"}
</review>

planFix — 검토만 하지 않고 고친다 (사용자 지시 2026-11-30):
- 마크업은 프로그램이 구조 계획(sections·photos·keepInImage·headings)으로 만든다. 위 findings 와 <code_findings> 중 구조 계획을 바꾸면 없어지는 것을
  구조 계획 담당에게 보내는 수정 요청 한 묶음으로 쓴다. 이 요청은 사람 확인 없이 바로 적용되고, 점검 결과가 나빠지면 버려진다.
- 레이어 id 와 바꿀 내용을 구체적으로, 한 줄에 하나씩 「- 」로 시작해 쓴다.
  예: 「- #1311 은 사유가 약하므로 keepInImage 에서 빼 HTML 글자로」 「- #2129 를 headings 3 으로, 장식 문구 #2120 은 제목에서 뺌」 「- s03 경계를 #1500 위 빈 줄(y 4210)로 옮김」
- 넣지 않는 것: PSD 를 고쳐야 하는 것(오탈자·뒤틀기·웹폰트 표에 없는 폰트 등 info), 프로그램만 고칠 수 있는 것, 규칙대로 한 처리, 확실하지 않은 것.
  규칙상 CSS 로 못 옮겨 이미지에 남긴 글자(여러 줄·일부만 가짜 기울임·뒤틀기·클리핑 등 kept 사유가 규칙에 맞는 것)를 글자로 바꾸라고 하지 않는다.
- 고칠 것이 없으면 "" 로 둔다.

기준:
- level: error = 치명적인 것만 — 붙여넣으면 화면·쇼핑몰이 깨지거나, 쇼핑몰이 지우거나 막거나, 검색 정책 위반(숨긴 글자 등)인 것 / warn = 고치는 게 좋음 (alt·제목 구조·SEO 품질 등 화면이 깨지지 않는 규칙 위반은 여기) / info = 참고 (오탈자·PSD 기획 제안 등).
- error·warn 은 마크업(구조 계획·프로그램)을 고쳐 없앨 수 있는 것만. PSD 를 고쳐야 하는 것(오탈자·뒤틀기·웹폰트 표에 없는 폰트·공백으로 맞춘 칸 등, 1-1 PSD 작성 가이드)은
  info 로 layers 에 한 번만 묶고, fix 는 「디자이너에게 PSD 수정 요청」으로 쓴다.
- 같은 문제를 두 번 적지 않는다: <code_findings> 에 이미 있는 것(같은 레이어·같은 사유)과, 다른 관점에서 이미 적은 것은 다시 적지 않는다.
- 아래는 규칙대로 한 처리이므로 지적하지 않는다 (8-2 1~3항):
  이미지로 남긴 제목은 제목 태그로 감싼 <img alt="원문"> / 제목이 될 짧은 문구가 없는 섹션(문의처 등)은 h2 없이 섹션 이름 aria-label /
  글자·숫자가 없는 기호 아이콘(📞·×)은 alt 없이 장식.
- 아래는 이미 알고 있는 것이라 매번 적지 않는다 (2026-11-30 변환 이력 검토: 거의 모든 검토에 똑같이 반복돼 정작 고칠 것을 가렸다):
  · 게시판 글(7-2-2)은 <style> 이 지워져 인라인 style 만 씀(폰트 조각·::selection 없음) / Pagefy 에 띠·버튼 링크 입력 기능이 없음 / 전화번호 tel 링크 없음
  · PSD 에 첫 화면 요약 문장·스펙 표·FAQ·보증·부가세 안내가 없음 (8-3 4항 — 마크업이 아니라 기획 내용이라 PSD 를 고쳐야 함)
  · 오픈마켓 섹션 이미지 방식이라 수치·도표가 alt 로만 전달됨 (7-3-1 1항, 방식의 한계)
  · 처음 올리는 플랫폼이면 실제 상품 페이지에서 확인하라는 안내
  위 내용이 이 작업에서 실제 문제(예: 핵심 정보가 아예 사라짐)를 만들 때만 한 번 적는다.
- 한 줄에 나란한 글자(항목·값, 가격표 칸)는 프로그램이 <p> 하나에 칸(<span>)으로 묶는다. 칸 사이 줄바꿈으로 떼어 읽어도 짝이 남는다 — 이 구조를 「낱개 p 나열」로 지적하지 않는다.
  여러 줄이 한 레이어에 들어 있는 세로 열(항목 열·값 열이 따로인 표)처럼 짝이 실제로 끊긴 경우만 적는다.
- 근거가 자료에 있는 것만 적는다. 추측으로 문제를 만들지 않는다. 문제가 없으면 findings 를 [] 로 둔다.
- 한 관점에 findings 는 많아야 8개. 같은 종류는 하나로 묶고 where 에 예를 적는다.
- message·fix 는 디자이너도 알아듣게 짧은 한국어로. 규칙 절 번호는 괄호로.
- 너는 사진을 보지 못한다. 사진 내용과 alt 가 맞는지는 판단하지 말고, alt 문구 자체만 본다.
- <markup> 에서 style·class·width·height 를 뺐으므로 크기·위치·스킨 CSS 문제는 판단하지 않는다 (그건 프로그램 점검 몫).
  프로그램은 이미지에 남긴 글자 <img> 에 인라인 폭·높이와 스킨 방어 CSS(.prefix 범위 margin·max-width 초기화)를 넣는다 — 스킨이 작은 img 를 늘린다는 지적은 하지 않는다.
- 줄마다 나뉜 글자(블록 span)는 사이에 줄바꿈이 들어가 글자만 뽑아도 붙지 않는다.
- JSON 은 올바르게 (주석·끝 쉼표 금지).
</task>`;

export function buildReviewMessages(req: ReviewRequest): Anthropic.Beta.BetaMessageParam[] {
  const head = `${jobBlock(req.meta)}
<psd>파일: ${req.doc.fileName} / ${req.doc.width}×${req.doc.height}px</psd>
<texts>
텍스트 레이어 (id·글자·크기·굵기, heading = 계획의 제목 단계, kept = 이미지에 남긴 사유):
${JSON.stringify(req.texts)}
</texts>
<images>
${JSON.stringify(req.images)}
</images>
<code_findings>
${req.codeFindings.length ? req.codeFindings.join('\n') : '(없음)'}
</code_findings>
<markup>
복사 구간 뼈대 (<style>·style·class 는 뺐고 이미지 src 는 파일 이름만):
${req.markup}
</markup>`;
  const shots = req.shots ?? [];
  return [{ role: 'user', content: [{ type: 'text', text: head }, ...shotBlocks(shots), { type: 'text', text: shots.length ? `${REVIEW_TASK}\n${VISUAL_TASK}` : REVIEW_TASK }] }];
}

/** 화면 대조 이미지 (구간마다 왼쪽 PSD · 오른쪽 HTML 렌더) */
function shotBlocks(shots: NonNullable<ReviewRequest['shots']>): Anthropic.Beta.BetaContentBlockParam[] {
  if (!shots.length) return [];
  const out: Anthropic.Beta.BetaContentBlockParam[] = [{ type: 'text', text: `<screens>\n화면 대조 ${shots.length}장 — 각 장의 왼쪽 = PSD 원본(디자인), 오른쪽 = 만든 HTML 을 같은 폭으로 렌더한 화면. 같은 구간(y 는 PSD px)을 같은 배율로 나란히 붙였다.` }];
  shots.forEach((s, i) => {
    out.push({ type: 'text', text: `화면 ${i + 1}/${shots.length}: y ${s.y0}~${s.y1}px` });
    out.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s.image } });
  });
  out.push({ type: 'text', text: '</screens>' });
  return out;
}

const VISUAL_TASK = `<visual_task>
이번 검토에는 <screens> 화면 대조가 있다. 위 기준의 「사진을 보지 못한다」「크기·위치·스킨 CSS 는 판단하지 않는다」는 이 관점에는 적용하지 않는다.
네 번째 관점을 passes 에 더한다: {"key":"visual","findings":[…]} — 목표는 HTML 이 PSD 와 최대한 똑같이 보이는 것 (사용자 지시 2026-11-30).
각 장의 왼쪽(PSD)과 오른쪽(HTML)을 비교해 눈에 띄게 다른 곳만 적는다:
- 글자가 띠·상자·배경 밖으로 넘치거나 잘림, 글자끼리·글자와 그림이 겹침, 같은 글이 두 번 보임(배경에 구운 글자 + HTML 글자)
- 빠졌거나 깨진 그림(빈칸·깨진 이미지 표시), 사진·배경이 잘리거나 어긋남, 블록 사이 흰 줄·이음매
- 줄바꿈 위치·글자 크기·굵기·색·기울임·글꼴 모양이 눈에 띄게 다름, 정렬(가운데·오른쪽)이 다름
- 위아래 위치가 눈에 띄게 밀림 (대략 10px 넘게)
적는 법:
- where 에 화면 번호와 위치·글자를 쓴다 (예: 「화면 2 · "왜 HPE 서버 × HUAWEI…" 제목」). <texts> 의 레이어 id 를 알 수 있으면 함께.
- level: 붙여넣었을 때 글자가 잘리거나 겹쳐 못 읽거나 그림이 빠지면 error, 눈에 띄지만 읽을 수는 있으면 warn, 미세한 차이는 적지 않는다.
- 안티앨리어싱·1~3px 차이·JPEG 화질 차이·글자 렌더링 질감 차이는 적지 않는다. 실제 쇼핑몰 스킨 여백도 적지 않는다.
- 구조 계획으로 고칠 수 있는 것은 planFix 에도 넣는다: 사진 띠·섹션 경계가 글자·그림을 자름 → 경계를 옮김 / 로고·장식 글자처럼 그림과 한 몸이라 HTML 글자로는
  모양을 못 맞추는 글자 → keepInImage 로 (제목·본문·수치는 검색 때문에 이미지로 보내지 않는다 — 8-2 3·4항) / 배경에 구워졌는데 HTML 글자로도 나와 두 번 보임 → keepInImage 정리.
- 프로그램(코드)만 고칠 수 있는 것(글꼴 폭 차이로 넘침, 줄 위치 계산 등)은 fix 에 「프로그램 수정 필요」라고 쓰고 planFix 에는 넣지 않는다.
- 다른 곳이 없으면 visual findings 는 [] 로 둔다.
</visual_task>`;
