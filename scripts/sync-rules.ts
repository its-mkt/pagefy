// 공유 폴더의 규칙 원본을 저장소 사본(rules/)으로 복사한다.
// 2026-11-30 부터 규칙은 세 파일: 공통 pagefy.md + 고도몰 pagefy-godo.md + 오픈마켓 pagefy-openmarket.md (core/rules.ts assembleRules)
// 배포된 Supabase 함수는 사내 공유 폴더를 읽을 수 없어 GitHub 의 이 사본을 읽는다 → 규칙을 고쳤으면 이걸 돌리고 커밋·push 하면 10분 안에 반영된다.
// usage: yarn sync:rules
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULE_FILES } from '../core/rules.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = process.env.RULES_FILE || '\\\\192.168.1.254\\마케팅팀\\A_상세페이지\\pagefy.md';
const FILES = ['pagefy.md', ...Object.values(RULE_FILES)];

for (const name of FILES) {
  const src = path.join(path.dirname(SOURCE), name === 'pagefy.md' ? path.basename(SOURCE) : name);
  const copy = path.join(ROOT, 'rules', name);
  try {
    const text = fs.readFileSync(src, 'utf8');
    fs.writeFileSync(copy, text);
    console.log(`원본에서 복사: ${src} (${fs.statSync(src).mtime.toISOString()}) → rules/${name} (${text.length.toLocaleString()}자)`);
  } catch {
    if (fs.existsSync(copy)) console.warn(`⚠ 공유 폴더에서 ${name} 을 읽지 못해 저장소 사본을 그대로 둡니다: ${copy}`);
    else console.warn(`⚠ ${name} 이 원본에도 사본에도 없습니다`);
  }
}
console.log('커밋·push 하면 배포 서비스에 반영 (10분 이내)');
