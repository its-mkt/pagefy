// 배지(알약 도형 위 한 줄 글자): 글자 가운데 기준 + 도형 폭 상자 + flex 가운데 — 화면 글꼴이 넓어도 한쪽으로만 넘치지 않게 (규칙 4-1, 2026-11-30) — yarn test
import { describe, expect, it } from 'vitest';
import { badgeMap, generateMarkup } from '../src/lib/codegen';
import type { GenerateMeta, LayerInfo, Plan, PsdSummary, TextInfo } from '../shared/types';

const text = (id: number, b: [number, number, number, number], extra: Partial<TextInfo> = {}): TextInfo =>
  ({ id, path: `t${id}`, text: `배지 ${id}`, lines: [`배지 ${id}`], b, font: 'Pretendard-Bold', size: 20, lineHeight: 24, weight: 700, color: 'ffffff', ls: 0, align: 'left', shape: 'point', baseline: b[3] - 2, lineTop: b[1] - 2, anchorX: b[0], ...extra }) as TextInfo;
const shape = (id: number, b: [number, number, number, number]): LayerInfo => ({ id, name: `사각형 ${id}`, path: '', kind: 'shape', b });
const summary = (texts: TextInfo[], layers: LayerInfo[]) => ({ fileName: 'b.psd', width: 975, height: 400, dpi: 72, layers, texts, hiddenCount: 0, fonts: [], warnings: [] }) as unknown as PsdSummary;
const plan = { prefix: 'dp-b', sections: [{ id: 's00', name: '본문', y0: 0, y1: 400 }], images: [], engine: 'code', photos: [], keepInImage: [], headings: {} } as unknown as Plan;
const meta = { productName: 'b', channel: 'itket', slug: 'b', rev: '20261130', publicRoot: 'https://example.com/d', date: '2026-11-30' } as GenerateMeta;

describe('배지 찾기', () => {
  it('글자를 딱 감싸고 좌우 여백이 비슷한 도형 = 배지 (HUAWEI 「HPE Starter / Standard」 실측 값)', () => {
    const s = summary([text(1, [71, 1751 - 1700, 284, 1769 - 1700])], [shape(10, [50, 1742 - 1700, 303, 1775 - 1700])]);
    expect(badgeMap(s).get(1)).toEqual({ x0: 50, x1: 303 });
  });
  it('한쪽에 치우친 글자·넓은 띠·여러 줄은 배지가 아님', () => {
    const s = summary(
      [text(1, [60, 100, 200, 120]), text(2, [100, 200, 300, 220]), text(3, [100, 300, 300, 340], { lines: ['한 줄', '두 줄'] })],
      [shape(10, [50, 92, 400, 128]), shape(11, [0, 190, 975, 230]), shape(12, [80, 290, 320, 350])],
    );
    expect([...badgeMap(s).keys()]).toEqual([]);
  });
});

describe('배지·가운데 정렬 출력', () => {
  it('배지 글자는 도형 폭 상자에 flex 가운데, 일반 왼쪽 글자는 그대로', () => {
    const s = summary([text(1, [71, 51, 284, 69]), text(2, [100, 200, 300, 220])], [shape(10, [50, 42, 303, 75])]);
    const html = generateMarkup(meta, s, plan).sections[0].html;
    const p1 = html.split('\n').find((l) => l.includes('배지 1'))!;
    const p2 = html.split('\n').find((l) => l.includes('배지 2'))!;
    expect(p1).toMatch(/text-align:center/);
    expect(p1).toMatch(/display:flex;justify-content:center/);
    expect(p1).toMatch(/width:calc\(253 \* var\(--u\)\)/); // 도형 폭 303-50
    expect(p2).not.toMatch(/display:flex/);
  });
  it('자식 요소(줄바꿈·굵기 섞임)가 있는 가운데 글자는 내용을 한 겹 감싼다 (flex 에서 칸이 흩어지지 않게)', () => {
    const t = text(1, [300, 100, 600, 160], { align: 'center', anchorX: 450, text: '첫 줄\r둘째 줄', lines: ['첫 줄', '둘째 줄'] });
    const html = generateMarkup(meta, summary([t], []), plan).sections[0].html;
    expect(html).toMatch(/justify-content:center[^"]*"><span>첫 줄<br>둘째 줄<\/span>/);
  });
  it('가운데·오른쪽 정렬 글자도 넘칠 때 기준을 지키도록 flex 정렬', () => {
    const s = summary([text(1, [400, 100, 560, 120], { align: 'center', anchorX: 480 }), text(2, [400, 200, 560, 220], { align: 'right', anchorX: 560 })], []);
    const html = generateMarkup(meta, s, plan).sections[0].html;
    expect(html.split('\n').find((l) => l.includes('배지 1'))).toMatch(/justify-content:center/);
    expect(html.split('\n').find((l) => l.includes('배지 2'))).toMatch(/justify-content:flex-end/);
  });
});
