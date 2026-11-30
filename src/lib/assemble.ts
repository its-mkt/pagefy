// 계획 + 섹션별 결과 → 규칙 7-1 모양의 완전한 HTML 문서 (복사 구간 주석 포함)
import type { GenerateMeta, PlanBundle, PsdSummary } from '../../shared/types';
import { applyFontLock, lockFamily, PRETENDARD_CSS_URL } from './fontLock';
import { selectCss } from './selectable';
import { inlineBoard } from './boardInline';
import { FALLBACK_FAMILY } from './codegen';

export interface SectionOut {
  id: string;
  name: string;
  html: string;
  css: string;
  notes: string;
  raw: string;
}

import { esc } from './html';
const indent = (s: string, n = 2) => s.split('\n').map((l) => (l ? ' '.repeat(n) + l : l)).join('\n');

export function assembleHtml(meta: GenerateMeta, bundle: PlanBundle, sections: SectionOut[], summary?: PsdSummary): string {
  const { plan } = bundle;
  const goodomall = meta.channel !== 'openmarket';
  const channel = goodomall ? (meta.target === 'board' ? '고도몰 게시판' : '고도몰') : '오픈마켓';
  // 고도몰 게시판 글: 저장할 때 서버가 <style> 을 지워 CSS 가 글자로 보인다 → 공통 CSS 를 요소마다 인라인으로 (규칙 7-2-2, boardInline.ts)
  if (goodomall && meta.target === 'board' && plan.engine === 'code' && summary) return assembleBoard(meta, bundle, sections, summary.width);
  const rawCss = [bundle.style, ...sections.map((s) => s.css).filter(Boolean)].filter(Boolean).join('\n\n');
  // 고도몰: 폰트 고정 블록(규칙 5절 9항)을 코드가 만들어 <style> 앞에 둔다. 오픈마켓은 <style> 을 못 써서 해당 없음
  const lock = goodomall && summary ? applyFontLock(plan.prefix, summary, rawCss) : null;
  // 고도몰: 글자 선택 막기(규칙 7-6) — 상세 영역 안 모든 요소, 예외 없음
  const fixedCss = goodomall ? [lock?.css, `/* 글자 선택 막기 (규칙 7-6) — 상세 영역 안 전부, 예외 없음. 보안 기능 아님 */\n${selectCss(plan.prefix)}`].filter(Boolean).join('\n\n') : '';
  const css = goodomall ? [...(lock?.imports ?? []), fixedCss, (lock ? lock.rest : rawCss).trim()].filter(Boolean).join('\n\n') : rawCss;
  const body = sections.map((s) => indent(s.html ? (lock ? lockFamily(s.html) : s.html) : `<!-- ${s.id} ${s.name}: 생성 실패 -->`)).join('\n\n');
  const wrapperOpen = goodomall ? `<div class="${plan.prefix}">` : `<div class="${plan.prefix}"${plan.wrapperStyle ? ` style="${plan.wrapperStyle.replace(/"/g, '&quot;')}"` : ''}>`;
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(meta.productName)} 상세페이지</title></head>
<body style="margin:0">
<!-- ▼▼▼ 여기부터 복사 (${esc(meta.productName)} / 채널: ${channel} / 작성일 ${meta.date}) ▼▼▼ -->
${goodomall && css ? `<style>\n${css}\n</style>\n` : ''}${wrapperOpen}
${body}
</div>
<!-- ▲▲▲ 여기까지 복사 ▲▲▲ -->
</body></html>
`;
}

/** 고도몰 게시판 글 — <style> 없이 인라인 style 만 (규칙 7-2-2). 폰트 고정 조각·::selection 은 인라인으로 옮길 수 없어 빠진다 */
function assembleBoard(meta: GenerateMeta, bundle: PlanBundle, sections: SectionOut[], width: number): string {
  const { plan } = bundle;
  const body = sections.map((s) => indent(s.html || `<!-- ${s.id} ${s.name}: 생성 실패 -->`)).join('\n\n');
  // 태그 사이 들여쓰기는 한 칸으로 — 고도몰 게시판은 저장할 때 연속 공백을 「&nbsp; 」로 바꿔, 태그 사이 빈칸이 실제 글자가 된다.
  // 그러면 flex 줄에서 빈칸이 칸 하나가 되어 글자가 28px씩 밀리고, 블록 사이엔 한 줄(19px)씩 벌어진다 (2026-11-30 test 게시판 실측).
  // 한 칸은 바뀌지 않고, 공백만 든 글자 조각이라 화면에 영향이 없으며 글자만 뽑을 때 칸 사이 띄어쓰기는 남는다
  const copy = inlineBoard(`<div class="${plan.prefix}">\n${body}\n</div>`, { prefix: plan.prefix, width, family: `'Pretendard',${FALLBACK_FAMILY}` }).replace(/>\s+</g, '> <');
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(meta.productName)} 상세페이지</title>
<!-- 미리보기용: 쇼핑몰 게시판 스킨이 Pretendard 를 불러오는 것을 흉내 (복사 구간 밖 — 붙여넣지 않음) -->
<link rel="stylesheet" href="${PRETENDARD_CSS_URL}"></head>
<body style="margin:0">
<!-- ▼▼▼ 여기부터 복사 (${esc(meta.productName)} / 채널: 고도몰 게시판 · 인라인 / 작성일 ${meta.date}) ▼▼▼ -->
${copy}
<!-- ▲▲▲ 여기까지 복사 ▲▲▲ -->
</body></html>
`;
}

/** 계획 보고 + 섹션별 메모를 하나의 완료 보고로 */
export function assembleReport(planReport: string, sections: SectionOut[]): string {
  const notes = sections.filter((s) => s.notes.trim()).map((s) => `- ${s.id} ${s.name}: ${s.notes.trim().replace(/\n+/g, ' / ')}`);
  return `${planReport.trim()}${notes.length ? `\n\n[섹션별 메모]\n${notes.join('\n')}` : ''}`;
}
