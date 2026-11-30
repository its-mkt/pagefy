/** HTML 본문·속성에 넣을 글자 이스케이프 (생성 HTML 공용) */
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escAttr = (s: string) => esc(s).replace(/"/g, '&quot;');

/** 글자·숫자가 없는 기호뿐인 글자 (📞·× 같은 아이콘) — 정보가 없어 alt 가 없어도 검색에 잃는 것이 없다 */
export const symbolOnly = (s: string) => !!s.trim() && !/[\p{L}\p{N}]/u.test(s);
