// 규칙 세 파일 (공통 + 고도몰 + 오픈마켓, 2026-11-30) — 판매처에 맞는 절만 Claude 에 보내는지 — yarn test
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assembleRules, includeMarker, trimRules } from '../core/rules';

const read = (n: string) => fs.readFileSync(`rules/${n}`, 'utf8');
const common = read('pagefy.md');
const parts = { godo: read('pagefy-godo.md'), openmarket: read('pagefy-openmarket.md') };

describe('규칙 끼워 붙이기', () => {
  it('공통 파일에 끼울 자리가 하나씩 있다', () => {
    expect(common.split(includeMarker('godo')).length).toBe(2);
    expect(common.split(includeMarker('openmarket')).length).toBe(2);
    expect(common).not.toMatch(/^### 7-2\. |^### 7-3\. |^### 7-4\. |^### 7-6\. /m);
  });
  it('고도몰 작업: 7-2·7-2-1·7-2-2·7-6 은 있고 7-3·7-4 는 없다', () => {
    const t = trimRules(assembleRules(common, parts, 'itket'));
    for (const h of ['### 7-1. ', '### 7-2. ', '#### 7-2-1. ', '#### 7-2-2. ', '### 7-5. ', '### 7-6. ', '## 8. ']) expect(t).toContain(h);
    expect(t).not.toMatch(/^#{3,4} 7-3|^#{3,4} 7-4/m);
    expect(t).toMatch(/오픈마켓 규칙 .*해당 없어 생략/);
    expect(t).not.toContain('<!-- @include');
  });
  it('오픈마켓 작업: 7-3·7-3-1·7-4·7-4-1 은 있고 7-2·7-6 은 없다', () => {
    const t = trimRules(assembleRules(common, parts, 'openmarket'));
    for (const h of ['### 7-3. ', '#### 7-3-1. ', '### 7-4. ', '#### 7-4-1. ', '### 7-5. ']) expect(t).toContain(h);
    expect(t).not.toMatch(/^#{3,4} 7-2|^### 7-6/m);
    expect(t.length).toBeLessThan(trimRules(common).length + parts.openmarket.length + 500);
  });
  it('오픈마켓 참고 자료(7-3-2 표·7-4-1 상세)는 보낼 때 제목 + 한 줄로 접힌다 — 원본에는 그대로 (2026-11-30 이미지형 정리)', () => {
    const t = trimRules(assembleRules(common, parts, 'openmarket'));
    expect(parts.openmarket).toContain('| 기법 | 깨지는 방식');
    expect(t).toContain('#### 7-3-2. ');
    expect(t).not.toContain('| 기법 | 깨지는 방식');
    expect(t).toContain('플랫폼별 근거 원문. 구조 계획에는 7-4 표로 충분해 생략');
    // 생성에 필요한 7-3-1 1-1항(제목 띠·alt)과 다음 절 7-4 는 남는다
    expect(t).toContain('1-1. **검색·AI 용 구조');
    expect(t).toMatch(/^### 7-4\. /m);
    expect(t).toMatch(/^### 7-5\. /m);
  });
  it('끼울 자리가 없는 옛 한 파일 규칙은 그대로', () => {
    const old = '## 7. HTML\n### 7-2. 고도몰\n…\n### 7-3. 오픈마켓\n…';
    expect(assembleRules(old, {}, 'openmarket')).toBe(old);
  });
  it('판매처 파일을 못 읽으면 그 자리에 「못 읽음」을 적는다', () => {
    expect(assembleRules(common, {}, 'openmarket')).toMatch(/pagefy-openmarket\.md 을 읽지 못함/);
  });
});
