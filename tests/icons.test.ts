// 아이콘 따로 뽑기 (2026-11-30) — 스마트 오브젝트 아이콘·기호 글자를 배경에 굽지 않고 ico 이미지(alt)로 — yarn test
import { describe, expect, it } from 'vitest';
import { iconAlt, iconCandidates, symbolAlt } from '../src/lib/psd/icons';
import { generateMarkup } from '../src/lib/codegen';
import type { GenerateMeta, IconInfo, LayerInfo, Plan, PsdSummary, TextInfo } from '../shared/types';

const text = (id: number, s: string, b: [number, number, number, number], size: number, extra: Partial<TextInfo> = {}): TextInfo =>
  ({ id, path: `t${id}`, text: s, lines: s.split('\n'), b, font: 'Pretendard-Regular', size, lineHeight: size * 1.3, weight: 400, color: '000000', ls: 0, align: 'left', shape: 'point', baseline: b[3], lineTop: b[1], anchorX: b[0], ...extra }) as TextInfo;
const layer = (id: number, name: string, kind: LayerInfo['kind'], b: [number, number, number, number], extra: Partial<LayerInfo> = {}): LayerInfo => ({ id, name, path: '', kind, b, ...extra });

describe('아이콘 이름·기호 → alt', () => {
  it('이름에서 뜻을 읽는다', () => {
    expect(iconAlt('free-icon-telephone-7996344')).toBe('전화');
    expect(iconAlt('free-icon-envelope-482948 (1)')).toBe('메일');
    expect(iconAlt('★아이티스정보통신_로고 가로형')).toBe('아이티스정보통신 로고');
    expect(iconAlt('asus 로고')).toBe('asus 로고');
    expect(iconAlt('free-icon-check-10486745')).toBe('');
    expect(iconAlt('벡터 스마트 오브젝트')).toBe('');
  });
  it('기호 글자', () => {
    expect(symbolAlt('📞')).toBe('전화');
    expect(symbolAlt('✉')).toBe('메일');
    expect(symbolAlt('✨')).toBe('');
    expect(symbolAlt('×')).toBe('');
  });
});

describe('아이콘 후보', () => {
  const texts = [text(1, '02-785-1511', [1280, 1222, 1420, 1248], 24)];
  it('작은 스마트 오브젝트는 후보, 글자와 겹치거나 큰 것·도형은 아님', () => {
    const c = iconCandidates(
      [
        layer(10, 'free-icon-telephone', 'smartObject', [1240, 1220, 1269, 1249]),
        layer(11, '사진', 'smartObject', [0, 0, 600, 600]),
        layer(12, '배지 바탕', 'smartObject', [1270, 1215, 1430, 1255]),
        layer(13, '사각형 4', 'shape', [100, 100, 140, 140]),
        layer(14, '레이어 1', 'pixel', [200, 100, 230, 130]),
        layer(15, 'icon-mail', 'pixel', [300, 100, 330, 130]),
      ],
      texts,
      2193,
      1350,
    );
    expect(c.map((x) => x.ids)).toEqual([[10], [15]]);
    expect(c[0].alt).toBe('전화');
    expect(c[0].b).toEqual([1237, 1217, 1272, 1252]); // 상자 + 여유 3px
  });
  it('닿는 아이콘 조각은 하나로 묶는다', () => {
    const c = iconCandidates([layer(1, 'a', 'smartObject', [10, 10, 30, 30]), layer(2, 'microsoft-outlook', 'smartObject', [31, 12, 50, 30])], [], 400, 400);
    expect(c).toHaveLength(1);
    expect(c[0].ids.sort()).toEqual([1, 2]);
    expect(c[0].alt).toBe('Outlook');
  });
  it('여유를 넣은 자리가 글자에 닿으면 배경에 둔다', () => {
    expect(iconCandidates([layer(1, 'icon', 'smartObject', [10, 10, 30, 30])], [text(2, '가', [32, 10, 50, 30], 16)], 400, 400)).toEqual([]);
  });
});

describe('codegen 이 아이콘을 ico 이미지로 낸다', () => {
  const tel = text(1, '02-785-1511', [100, 100, 260, 124], 24);
  const spark = text(2, '✨', [400, 300, 430, 330], 30, { bakeHint: '이미지로 굽는 폰트' });
  const icons: IconInfo[] = [
    { ids: [10], name: 'free-icon-telephone', b: [60, 98, 92, 128], alt: '전화' },
    { ids: [11], name: 'cross', b: [60, 380, 92, 420], alt: '' }, // 섹션 경계(400)에 걸침
  ];
  const summary = { fileName: 'i.psd', width: 860, height: 800, dpi: 72, layers: [], texts: [tel, spark], hiddenCount: 0, fonts: [], warnings: [], icons } as unknown as PsdSummary;
  const plan = { prefix: 'dp-ic', sections: [{ id: 's00', name: '연락처', y0: 0, y1: 400 }, { id: 's01', name: '끝', y0: 400, y1: 800 }], images: [], engine: 'code', photos: [], keepInImage: [], headings: {} } as unknown as Plan;
  const meta: GenerateMeta = { productName: 'i', channel: 'itket' as GenerateMeta['channel'], slug: 'i', rev: '20261130', publicRoot: 'https://example.com/data/detail', date: '2026-11-30' };
  const out = generateMarkup(meta, summary, plan);
  const imgs = out.bundle.plan.images;

  it('전화 아이콘 → <img alt="전화"> (ico 파일)', () => {
    const ico = imgs.find((im) => im.kind === 'ico' && im.alt === '전화')!;
    expect(ico.file).toMatch(/^s00_ico\d+-jeonhwa\.png$/);
    expect(out.sections[0].html).toContain(`/${ico.file}" alt="전화"`);
  });
  it('장식 기호 글자(✨) → alt="" ico 이미지', () => {
    const ico = imgs.find((im) => im.kind === 'ico' && im.file.includes('deco'))!;
    expect(ico).toBeTruthy();
    expect(out.sections[0].html).toContain(`/${ico.file}" alt=""`);
  });
  it('블록 경계에 걸친 아이콘은 배경에 되살린다 (빠지지 않게)', () => {
    const bgs = imgs.filter((im) => im.kind === 'bg');
    expect(bgs[0].patches).toContainEqual([60, 380, 92, 400]);
    expect(bgs[1].patches).toContainEqual([60, 400, 92, 420]);
  });
});

describe('로고 alt 다듬기', () => {
  it('파일 번호·확장자·색 표시를 뺀다', () => {
    expect(iconAlt('nvidia_logo_icon_169902')).toBe('nvidia 로고');
    expect(iconAlt('HP_logo_2025.svg')).toBe('HP 로고');
    expect(iconAlt('★아이티스정보통신_로고 가로형_w')).toBe('아이티스정보통신 로고');
    expect(iconAlt('로고(2024)')).toBe('로고');
  });
});

describe('아이콘 바탕 도형', () => {
  it('아이콘을 감싸는 작은 원은 한 묶음, 큰 도형·글자 밑 도형은 아님', () => {
    const c = iconCandidates(
      [layer(1, '타원 1', 'shape', [100, 100, 190, 190]), layer(2, '벡터 스마트 오브젝트', 'smartObject', [120, 120, 170, 170]), layer(3, '사각형 큰 판', 'shape', [0, 0, 600, 400])],
      [],
      800,
      600,
    );
    expect(c).toHaveLength(1);
    expect(c[0].ids.sort()).toEqual([1, 2]);
    expect(c[0].b).toEqual([97, 97, 193, 193]);
  });
});

describe('저장 형식은 포토샵 원본 파일 형식을 따른다', () => {
  it('원본 파일 이름 → jpg·png', async () => {
    const { extOfSrc } = await import('../src/lib/psd/icons');
    expect(extOfSrc('GettyImages-a14629519.jpg')).toBe('jpg');
    expect(extOfSrc('photo.JPEG')).toBe('jpg');
    expect(extOfSrc('free-icon-check-10486745.png')).toBe('png');
    expect(extOfSrc('logo.svg')).toBe('png');
    expect(extOfSrc('벡터 고급 개체.ai')).toBe('png');
    expect(extOfSrc('레이어 18.psb')).toBeNull();
    expect(extOfSrc(undefined)).toBeNull();
  });
  it('아이콘: jpg 원본만 묶이면 jpg, png·벡터가 섞이거나 모르면 png', () => {
    const one = (src: string) => iconCandidates([layer(1, 'a', 'smartObject', [10, 10, 30, 30], { src })], [], 400, 400)[0].ext;
    expect(one('microsoft-outlook-2025.jpg')).toBe('jpg');
    expect(one('check.png')).toBe('png');
    expect(one('레이어 33.psb')).toBe('png');
    const mixed = iconCandidates([layer(1, 'a', 'smartObject', [10, 10, 30, 30], { src: 'a.jpg' }), layer(2, 'b', 'smartObject', [31, 10, 50, 30], { src: 'b.svg' })], [], 400, 400);
    expect(mixed[0].ext).toBe('png');
  });
  it('사진 띠: 띠를 주로 채우는 레이어의 원본 형식, 모르면 jpg', async () => {
    const { photoExt } = await import('../src/lib/codegen');
    expect(photoExt([layer(1, 'p', 'smartObject', [0, 0, 860, 500], { src: 'CD BOX.png' })], 0, 500, 860)).toBe('png');
    expect(photoExt([layer(1, 'p', 'smartObject', [0, 0, 860, 500], { src: 'GettyImages-1.jpg' })], 0, 500, 860)).toBe('jpg');
    expect(photoExt([layer(1, 'p', 'smartObject', [0, 0, 100, 100], { src: 'small.png' })], 0, 500, 860)).toBe('jpg'); // 띠의 30% 미만
    expect(photoExt([layer(1, 'p', 'pixel', [0, 0, 860, 500])], 0, 500, 860)).toBe('jpg');
  });
});
