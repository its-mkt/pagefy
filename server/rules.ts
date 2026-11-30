// 마크업 규칙 읽기: 공유 폴더 원본을 매번 읽는다 (규칙을 고치면 다음 생성부터 바로 반영)
// 2026-11-30 부터 세 파일 — 공통 pagefy.md + 고도몰 pagefy-godo.md + 오픈마켓 pagefy-openmarket.md.
// 보낼 때는 rulesFor(rules, channel) 로 공통 + 판매처 파일 하나를 끼워 붙인다 (core/rules.ts assembleRules)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULE_FILES, assembleRules, type RulePlatform } from '../core/rules.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_RULES_FILE = '\\\\192.168.1.254\\마케팅팀\\A_상세페이지\\pagefy.md';
/** 2026-11-25 이름 바꿈(detail_to_markup.md → pagefy.md) — 새 이름이 없을 때만 읽는 옛 이름 (다른 PC 가 아직 옛 이름을 쓰는 동안) */
const OLD_RULES_FILE = DEFAULT_RULES_FILE.replace(/pagefy\.md$/, 'detail_to_markup.md');
const LOCAL_DIR = path.join(HERE, '..', 'rules');

export interface Rules {
  /** 공통 규칙 (pagefy.md) */
  text: string;
  /** 플랫폼 규칙 (없으면 그 판매처는 공통만으로 — assembleRules 가 「못 읽음」을 적는다) */
  parts: Partial<Record<RulePlatform, string>>;
  source: string;
  updatedAt: string | null;
  fallback: boolean;
}

export function loadRules(): Rules {
  const primary = process.env.RULES_FILE || DEFAULT_RULES_FILE;
  for (const [file, fallback] of [
    [primary, false],
    [OLD_RULES_FILE, false],
    [path.join(LOCAL_DIR, 'pagefy.md'), true],
  ] as const) {
    try {
      const text = fs.readFileSync(file, 'utf8');
      let latest = fs.statSync(file).mtime.getTime();
      // 플랫폼 파일은 공통 파일과 같은 폴더에서 (공유 폴더면 공유 폴더, 사본이면 사본)
      const parts: Rules['parts'] = {};
      for (const [p, name] of Object.entries(RULE_FILES) as [RulePlatform, string][]) {
        const f = path.join(path.dirname(file), name);
        try {
          parts[p] = fs.readFileSync(f, 'utf8');
          latest = Math.max(latest, fs.statSync(f).mtime.getTime());
        } catch {
          // 이 판매처 파일 없음
        }
      }
      return { text, parts, source: file, updatedAt: new Date(latest).toISOString(), fallback };
    } catch {
      // 다음 후보로
    }
  }
  throw new Error(`규칙 파일을 찾을 수 없습니다: ${primary} (사본: ${LOCAL_DIR})`);
}

/** Claude 에게 보낼 규칙 — 공통 + 판매처 파일 */
export const rulesFor = (r: Rules, channel: string) => assembleRules(r.text, r.parts, channel);
