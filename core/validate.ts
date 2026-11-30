// 요청 검사 (로컬 서버·Supabase 함수 공용)
import { type GenerateMeta, type PlanRequest, type ReviewRequest, type SectionRequest, REVISION_IMAGE_MAX, REVISION_IMAGE_MAX_B64, boardIdOk } from '../shared/types.ts';

function checkMeta(m: GenerateMeta | undefined): string | null {
  if (!m) return '요청 자료가 비어 있습니다.';
  if (!['itket', 'oncore', 'zbyhp', 'cadkorea', 'openmarket'].includes(m.channel)) return '채널 값이 올바르지 않습니다.';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(m.slug || '')) return '제품슬러그는 영문 소문자·숫자·하이픈만 씁니다 (규칙 6-1).';
  if (!/^\d{8}(-\d+)?$/.test(m.rev || '')) return 'rev 는 YYYYMMDD 또는 YYYYMMDD-2 형식입니다 (규칙 6-1).';
  if (!/^https:\/\//.test(m.publicRoot || '')) return '이미지 공개 주소는 https:// 로 시작해야 합니다 (규칙 6절).';
  // 게시판 글은 게시판 폴더 이름이 이미지 주소에 들어간다 (/data/post/<채널>/<게시판>/<슬러그>, 2026-11-27)
  if (m.target !== undefined && (m.target !== 'board' || m.channel === 'openmarket' || !boardIdOk(m.board))) return '게시판 폴더 이름은 영문 소문자·숫자·하이픈만 씁니다 (규칙 6-1).';
  // 테스트용 작업은 이미지 주소에 _test 폴더가 들어간다 (shared/types.ts imageFolder, 2026-11-30)
  if (m.test !== undefined && m.test !== true) return '테스트 작업 값이 올바르지 않습니다.';
  // 예전 「글자 섞기」 작업의 meta.omText — 지금은 쓰지 않지만(이미지로 통합, 2026-11-30) 옛 작업의 수정 요청이 막히지 않게 값만 받아 준다
  if (m.omText !== undefined && (m.omText !== true || m.channel !== 'openmarket')) return '출력 방식 값이 올바르지 않습니다 (글자 섞기는 오픈마켓만).';
  return null;
}

/** 계획 요청의 타일 이미지 합계 상한 (base64 글자 수) — Claude API 요청 한도(32MB) 안에 레이어 정보까지 들어가게. 화면 App.tsx 의 MAX_TILE_B64 와 같게 */
export const MAX_TILE_B64 = 24 * 1024 * 1024;

export function validatePlan(b: PlanRequest): string | null {
  const e = checkMeta(b?.meta);
  if (e) return e;
  if (!b.summary || !Array.isArray(b.tiles)) return '요청 자료가 비어 있습니다.';
  if (b.tiles.length > 90) return `타일이 너무 많습니다 (${b.tiles.length}장). PSD 높이를 확인하세요.`;
  // 수정 요청에 붙인 사진 (2026-11-30) — 장수·크기 한도, 타일과 합쳐 요청 한도 안에
  const imgs = b.revision?.images;
  if (imgs !== undefined) {
    if (!Array.isArray(imgs) || imgs.length > REVISION_IMAGE_MAX || imgs.some((i) => typeof i?.data !== 'string' || !i.data)) return `수정 요청 사진은 ${REVISION_IMAGE_MAX}장까지입니다.`;
    const sum = imgs.reduce((n, i) => n + i.data.length, 0);
    if (sum > REVISION_IMAGE_MAX_B64) return `수정 요청 사진이 너무 큽니다 (${(sum / 1048576).toFixed(1)}MB, 한도 ${REVISION_IMAGE_MAX_B64 / 1048576}MB). 장수를 줄여 주세요.`;
  }
  const total = b.tiles.reduce((n, t) => n + (typeof t?.data === 'string' ? t.data.length : 0), 0) + (imgs ?? []).reduce((n, i) => n + i.data.length, 0);
  if (total > MAX_TILE_B64) return `보낼 이미지가 너무 큽니다 (${(total / 1048576).toFixed(0)}MB, 한도 ${MAX_TILE_B64 / 1048576}MB). PSD 를 나눠서 만들어 주세요.`;
  return null;
}

export function validateSection(b: SectionRequest): string | null {
  const e = checkMeta(b?.meta);
  if (e) return e;
  if (!b.bundle?.plan?.sections || !b.sectionId || !Array.isArray(b.tiles) || !b.doc) return '섹션 요청 자료가 비어 있습니다.';
  if (!b.bundle.plan.sections.some((s) => s.id === b.sectionId)) return `계획에 없는 섹션입니다: ${b.sectionId}`;
  if (b.tiles.length > 20) return `섹션 타일이 너무 많습니다 (${b.tiles.length}장).`;
  return null;
}

/** 재검증 요청 뼈대 HTML 상한 (글자 수) — 화면 src/lib/review.ts 도 이 값으로 자른다 */
export const MAX_REVIEW_MARKUP = 400_000;
/** 화면 대조 이미지 장수·전체 크기(base64 글자 수) 상한 — 화면 src/lib/renderShot.ts 가 이 안에서 만든다 */
export const MAX_REVIEW_SHOTS = 24;
export const MAX_REVIEW_SHOT_CHARS = 7_000_000;

export function validateReview(b: ReviewRequest): string | null {
  const e = checkMeta(b?.meta);
  if (e) return e;
  if (typeof b.markup !== 'string' || !b.markup.trim() || !Array.isArray(b.texts) || !Array.isArray(b.images) || !Array.isArray(b.codeFindings) || !b.doc) return '재검증 요청 자료가 비어 있습니다.';
  if (b.texts.length > 3000 || b.images.length > 1000 || b.codeFindings.length > 300) return '재검증 요청 자료가 너무 많습니다.';
  if (b.markup.length > MAX_REVIEW_MARKUP) return `검토할 마크업이 너무 큽니다 (${Math.round(b.markup.length / 1000)}천 자).`;
  if (b.shots !== undefined) {
    if (!Array.isArray(b.shots) || b.shots.length > MAX_REVIEW_SHOTS) return `화면 대조 이미지가 너무 많습니다 (최대 ${MAX_REVIEW_SHOTS}장).`;
    let total = 0;
    for (const s of b.shots) {
      if (typeof s?.image !== 'string' || !s.image || typeof s.y0 !== 'number' || typeof s.y1 !== 'number') return '화면 대조 이미지 형식이 맞지 않습니다.';
      total += s.image.length;
    }
    if (total > MAX_REVIEW_SHOT_CHARS) return `화면 대조 이미지가 너무 큽니다 (${Math.round(total / 1e6)}MB).`;
  }
  return null;
}
