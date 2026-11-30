// 규칙 본문에서 생성에 필요 없는 부분을 빼서 보낸다 (토큰·생각 시간 절약)
// 빼는 것: 2절 폴더 구조, 3절 Photoshop MCP 절차, 6절 머리(FTP 접속·업로드 — 6-1 파일명 규칙은 남김),
//          9절 검증 절차(프로그램·사람이 함 — 끝의 "완료 보고" 양식은 남김)
// 절 번호로 찾으므로 규칙 문구가 바뀌어도 동작한다. 못 찾으면 그 부분은 그대로 둔다

interface Part {
  head: string;
  body: string;
}

function split(text: string): Part[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const parts: Part[] = [{ head: '', body: '' }];
  for (const l of lines) {
    if (/^#{2,3} /.test(l)) parts.push({ head: l, body: '' });
    else parts[parts.length - 1].body += `${l}\n`;
  }
  return parts;
}

export function trimRules(text: string): string {
  const out: string[] = [];
  for (const p of split(text)) {
    const h = p.head;
    if (/^## 2\.\s/.test(h) || /^## 3\.\s/.test(h)) {
      out.push(`${h}\n(이 서비스에서는 프로그램이 처리 — 생략)\n`);
      continue;
    }
    if (/^## 6\.\s/.test(h)) {
      out.push(`${h}\n(업로드·FTP 는 사람이 함 — 생략. HTML 안 이미지는 모두 절대 URL(https), 상대경로·base64 금지. 사진 JPG, 세로 3,000px 넘으면 나눔)\n`);
      continue;
    }
    if (/^## 9\.\s/.test(h)) {
      const i = p.body.indexOf('**완료 보고**');
      out.push(`${h}\n(검증 절차는 프로그램·사람이 함 — 생략)\n${i >= 0 ? `\n${p.body.slice(i)}` : ''}`);
      continue;
    }
    out.push(h ? `${h}\n${p.body}` : p.body);
  }
  return out.join('').replace(/\n{3,}/g, '\n\n');
}

// ───── 플랫폼별 규칙 파일 (2026-11-30 사용자 결정) ─────
// 공통 규칙 pagefy.md 에 플랫폼 절을 끼울 자리를 표시해 두고, 판매처에 맞는 파일만 끼워 보낸다.
//  - pagefy-godo.md      : 7-2 · 7-2-1 · 7-2-2 · 7-6 ([상세]·[게시판])
//  - pagefy-openmarket.md: 7-3 · 7-3-1 · 7-4 · 7-4-1 ([오픈마켓])
// 절 번호는 나누기 전과 같다 (코드·화면이 「규칙 7-3」처럼 번호로 가리키고 trimRules 도 번호로 자른다)

export type RulePlatform = 'godo' | 'openmarket';
export const RULE_FILES: Record<RulePlatform, string> = { godo: 'pagefy-godo.md', openmarket: 'pagefy-openmarket.md' };
const LABEL: Record<RulePlatform, string> = { godo: '고도몰 [상세]·[게시판] 규칙 (7-2 · 7-2-1 · 7-2-2 · 7-6)', openmarket: '오픈마켓 규칙 (7-3 · 7-3-1 · 7-4 · 7-4-1)' };
/** 공통 파일 안 끼울 자리 — 이 줄 하나를 플랫폼 파일 내용으로 바꾼다 */
export const includeMarker = (p: RulePlatform) => `<!-- @include ${RULE_FILES[p]} -->`;

export const rulePlatform = (channel: string): RulePlatform => (channel === 'openmarket' ? 'openmarket' : 'godo');

/**
 * 공통 규칙 + 판매처의 플랫폼 규칙. 다른 플랫폼 자리는 「해당 없음」 한 줄로 바꾼다.
 * 끼울 자리가 없는 옛 한 파일 규칙은 그대로 돌려준다 (나누기 전 사본을 읽을 때 — 배포 전환 중)
 */
export function assembleRules(common: string, parts: Partial<Record<RulePlatform, string>>, channel: string): string {
  const want = rulePlatform(channel);
  let text = common.replace(/\r\n?/g, '\n');
  for (const p of ['godo', 'openmarket'] as RulePlatform[]) {
    const marker = includeMarker(p);
    if (!text.includes(marker)) continue;
    const body =
      p === want
        ? (parts[p]?.replace(/\r\n?/g, '\n').trim() ?? `(${LABEL[p]} 파일 ${RULE_FILES[p]} 을 읽지 못함 — 이 작업의 플랫폼 규칙 없이 진행. 보고에 적는다)`)
        : `(${LABEL[p]} — 이 작업(${want === 'godo' ? '고도몰' : '오픈마켓'})에는 해당 없어 생략)`;
    text = text.split(marker).join(body);
  }
  return text;
}
