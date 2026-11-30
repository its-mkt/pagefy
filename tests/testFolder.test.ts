// 테스트용 작업 이미지 폴더 (_test, 2026-11-30) — 화면 이미지 주소와 업로드 주소가 같은 곳을 가리키는지 — yarn test
import { describe, expect, it } from 'vitest';
import { imageBaseUrl, type GenerateMeta } from '../shared/types';
import { checkTarget, publicUrlOf } from '../core/upload';
import { uploadTargetFor } from '../src/lib/api';
import { sameMeta } from '../src/lib/jobs';

const meta: GenerateMeta = { productName: 'b', channel: 'itket', slug: 'b', rev: '20261130', publicRoot: 'https://example.com/data/detail', date: '2026-11-30' };
const cfg = { host: 'h', port: 21, user: 'u', pass: 'p', root: '/data/detail', publicBase: 'https://example.com/data/detail' };

describe('테스트용 작업은 슬러그(게시판은 연도) 위 _test 폴더', () => {
  const cases: [string, GenerateMeta, string][] = [
    ['상품 상세', { ...meta, test: true }, 'https://example.com/data/detail/itket/_test/b'],
    ['게시판 (연도 폴더 없이)', { ...meta, target: 'board', board: 'event', test: true }, 'https://example.com/data/post/itket/event/_test/b'],
    ['오픈마켓', { ...meta, channel: 'openmarket', market: 'coupang', test: true }, 'https://example.com/data/detail/openmarket/coupang/_test/b'],
  ];
  for (const [name, m, want] of cases) {
    it(`${name}: 화면 주소 = 업로드 주소`, () => {
      expect(imageBaseUrl(m)).toBe(want);
      const t = uploadTargetFor(m);
      expect(checkTarget(cfg, t)).toBeNull();
      expect(publicUrlOf(cfg, t, 's00_bg1.jpg')).toBe(`${want}/s00_bg1.jpg`);
    });
  }
  it('테스트가 아니면 지금 경로 그대로', () => {
    expect(imageBaseUrl(meta)).toBe('https://example.com/data/detail/itket/b');
    expect(imageBaseUrl({ ...meta, target: 'board', board: 'event' })).toBe('https://example.com/data/post/itket/event/2026/b');
    expect(uploadTargetFor(meta).test).toBeUndefined();
  });
  it('테스트 표시를 바꾸면 결과와 다른 설정 (다시 계산 안내)', () => {
    expect(sameMeta(meta, { ...meta, test: true })).toBe(false);
    expect(sameMeta({ ...meta, test: true }, { ...meta, test: true })).toBe(true);
  });
  it('업로드 요청의 test 값은 참·거짓만', () => {
    expect(checkTarget(cfg, { ...uploadTargetFor(meta), test: '1' as never })).toMatch(/테스트/);
  });
});
