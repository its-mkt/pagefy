/// <reference lib="webworker" />
// PSD 읽기·합성·이미지 자르기는 무거워서(100MB 이상) 화면이 멈추지 않게 워커에서 한다
import { initializeCanvas, readPsd, type Layer, type Psd } from 'ag-psd';
import type { Tile } from '../../../shared/types';
import { extractSummary, isUsable } from './extract';
import { isBlank, pixelsToCanvas, renderDocument } from './composite';
import { alphaMask, dilate, eraseIcons, guardHint, hybridBackground, patchRects, type GuardObject } from './hybrid';
import { iconCandidates, iconPad, inlineIconCandidates } from './icons';
import { encodeJpegUnder } from './jpeg444';
import type { CutResult, WorkerIn, WorkerOut } from './protocol';

// 워커에는 DOM 캔버스가 없으므로 OffscreenCanvas 로 대신한다 (패턴·썸네일 등 일부 데이터가 캔버스를 씀)
initializeCanvas(
  (w, h) => new OffscreenCanvas(Math.max(1, w), Math.max(1, h)) as unknown as HTMLCanvasElement,
  (w, h) => new ImageData(Math.max(1, w), Math.max(1, h)),
);

let psd: Psd | null = null;
/** 자르기용 원본 (워커에 둔다) */
let compositeCanvas: OffscreenCanvas | null = null;
let notextCanvas: OffscreenCanvas | null = null;

/** 타일 한 장 최대 크기 (Claude 이미지 긴 변 1568px 이하 → 축소 없이 읽힘) */
const TILE_MAX_W = 1000;
const TILE_MAX_H = 1560;

const post = (msg: WorkerOut, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(msg, transfer);

function findLayer(children: Layer[] | undefined, id: number): Layer | undefined {
  for (const l of children || []) {
    if (l.id === id) return l;
    const r = findLayer(l.children, id);
    if (r) return r;
  }
}

async function blobToBase64(b: Blob) {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

async function makeTiles(src: OffscreenCanvas, from = 0, to = src.height): Promise<Tile[]> {
  const scale = Math.min(1, TILE_MAX_W / src.width);
  const srcH = Math.floor(TILE_MAX_H / scale);
  const tiles: Tile[] = [];
  for (let y = from; y < to; y += srcH) {
    const h = Math.min(srcH, to - y);
    // 높이가 0 으로 반올림되면 convertToBlob 이 IndexSizeError (아주 얇은 마지막 조각)
    const c = new OffscreenCanvas(Math.max(1, Math.round(src.width * scale)), Math.max(1, Math.round(h * scale)));
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, y, src.width, h, 0, 0, c.width, c.height);
    tiles.push({ y0: y, y1: y + h, data: await blobToBase64(await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 })) });
  }
  return tiles;
}

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  const msg = e.data;
  try {
    if (msg.type === 'open') {
      psd = null;
      compositeCanvas = notextCanvas = null;
      post({ type: 'progress', message: `PSD 읽는 중… (${(msg.file.size / 1024 / 1024).toFixed(0)}MB)` });
      const buf = await msg.file.arrayBuffer();
      // 큰 PSD 도 레이어 픽셀을 모두 읽도록 디코딩 메모리 한도를 기본(2GB)보다 넉넉히 준다
      psd = readPsd(buf, { useImageData: true, skipThumbnail: true, skipLinkedFilesData: true, totalMemoryLimit: 6 * 1024 ** 3 });

      post({ type: 'progress', message: '레이어 정보 정리 중…' });
      const summary = extractSummary(psd, msg.file.name);

      // 픽셀을 못 읽은 레이어 (메모리 한도·미지원 형식) → 배경에서 빠지므로 알린다
      const missing: string[] = [];
      const scan = (children: Layer[] | undefined) => {
        for (const l of children || []) {
          if (!isUsable(l, psd!)) continue;
          if (l.children) scan(l.children);
          else if (!l.text && !l.adjustment && !l.imageData && (l.right ?? 0) > (l.left ?? 0)) missing.push(`${l.name}(#${l.id})`);
        }
      };
      scan(psd.children);
      if (missing.length) summary.warnings.unshift(`픽셀을 읽지 못한 레이어 ${missing.length}개가 "글자 뺀 배경"에서 빠졌습니다: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? ' …' : ''}. 그 영역은 원본 합성(composite)으로 쓰게 지시하세요.`);

      // PSD 안 합성 이미지(최대 호환성)는 바로 쓸 수 있다 → 먼저 보내 화면(PSD 확인·미리보기)을 띄운다
      if (!isBlank(psd.imageData)) {
        compositeCanvas = pixelsToCanvas(psd.imageData!)!;
        const early = await createImageBitmap(compositeCanvas);
        post({ type: 'preview', summary, composite: early }, [early]);
      }

      post({ type: 'progress', message: '글자 뺀 배경 합성 중…' });
      notextCanvas = renderDocument(psd, { skipText: true });

      if (!compositeCanvas) {
        summary.warnings.unshift('PSD 안에 합성 이미지가 없어(최대 호환성 꺼짐) 레이어를 직접 합성했습니다. 효과·조정 레이어가 빠질 수 있으니, 가능하면 Photoshop에서 "최대 호환성"을 켜고 다시 저장한 PSD를 쓰세요.');
        compositeCanvas = renderDocument(psd, { skipText: false });
      } else {
        // 원본 합성이 있으면 글자 뺀 배경도 원본을 기본으로 하고, 텍스트 자리만 브라우저 합성으로 덮는다 (hybrid.ts, 2026-11-27)
        // 글자 픽셀(Photoshop 이 그린 텍스트 레이어 래스터)을 주면 글자 모양만 덮는다 — 같은 상자 안 아이콘·효과는 원본 색 유지 (2026-11-30)
        const p0 = psd;
        // 지킬 그림 = 아이콘·사진 (픽셀·스마트 오브젝트·도형·칠 레이어). 문서 폭을 거의 다 덮는 바탕 판은 빼고 아래 경계 경고로 알린다
        // — 바탕 판까지 지키면 그 위 글자가 모두 이미지가 되어 검색·AI 가 못 읽는다 (마크업 목적 SEO·GEO·AEO)
        const W0 = summary.width;
        const objects: GuardObject[] = summary.layers
          .filter((l) => ['pixel', 'smartObject', 'shape', 'fill'].includes(l.kind) && l.b[2] > l.b[0] && l.b[3] > l.b[1] && l.b[2] - l.b[0] < W0 * 0.9)
          .map((l) => ({ id: l.id, name: l.name, b: l.b }));
        const hy = hybridBackground(
          compositeCanvas,
          notextCanvas,
          summary.texts,
          (t) => {
            const l = findLayer(p0.children, t.id);
            const canvas = l?.imageData ? pixelsToCanvas(l.imageData) : null;
            return canvas && l ? { canvas, left: l.left ?? 0, top: l.top ?? 0 } : null;
          },
          objects,
        );
        notextCanvas = hy.canvas;
        // 덮으면 아이콘·사진이 망가지는 글자 → 원본 그대로 두었으니 그 글자는 이미지로 남긴다 (codegen autoKeep 이 bakeHint 를 읽음)
        for (const g of hy.guarded) {
          const t = summary.texts.find((x) => x.id === g.id);
          if (t && !t.bakeHint) t.bakeHint = guardHint(g.objects);
        }
        if (hy.guarded.length)
          summary.warnings.push(
            `아이콘·사진 ${new Set(hy.guarded.flatMap((g) => g.objects.map((o) => o.id))).size}개가 글자를 지우면 원본과 다르게 그려져(효과·혼합 모드 등), 겹친 글자 ${hy.guarded.length}개를 원본 그대로 이미지로 남겼습니다: ${hy.guarded
              .slice(0, 4)
              .map((g) => `"${(summary.texts.find((x) => x.id === g.id)?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 12)}"(${g.objects[0].name})`)
              .join(', ')}${hy.guarded.length > 4 ? ' …' : ''}`,
          );
        // 아이콘 따로 뽑기 (icons.ts): 후보를 빼고 그린 브라우저 합성으로 배경에서 지운다 → codegen 이 ico 이미지로 낸다
        const cand = iconCandidates(summary.layers, summary.texts, summary.width, summary.height);
        // 글자 상자 안 공백 자리 아이콘 (icons.ts inlineIconCandidates) — 레이어 아이콘은 같이 지우고, 기호 글자(📞)는 원래 배경에 없다
        const inline = inlineIconCandidates(summary.layers, summary.texts);
        const inlineLayers = inline.filter((ic) => ic.ids?.length);
        if (inline.length) summary.inlineIcons = inline.filter((ic) => !ic.ids?.length);
        if (cand.length || inlineLayers.length) {
          const noIcon = renderDocument(p0, { skipText: true, skipIds: new Set([...cand.flatMap((c) => c.ids), ...inlineLayers.flatMap((c) => c.ids!)]) });
          // 아이콘 레이어 픽셀(+효과 여유) — 상자 안에서 이 밖은 원본과 같아야 지울 수 있다
          const iconMask = (ic: { ids?: number[] }, e: [number, number, number, number], w: number, h: number) => {
            const g = new OffscreenCanvas(w, h).getContext('2d')!;
            let any = false;
            let pad = 1;
            for (const id of ic.ids ?? []) {
              const l = findLayer(p0.children, id);
              const c = l?.imageData ? pixelsToCanvas(l.imageData) : null;
              if (!c || !l) return null; // 픽셀을 모르면 안쪽 검사는 건너뛴다
              g.drawImage(c, (l.left ?? 0) - e[0], (l.top ?? 0) - e[1]);
              any = true;
              const info = summary.layers.find((x) => x.id === id);
              if (info) pad = Math.max(pad, iconPad(info) - 2);
            }
            return any ? dilate(alphaMask(g.getImageData(0, 0, w, h).data, w, h, 0), w, h, pad) : null;
          };
          const tRects = patchRects(summary.texts, summary.width, summary.height);
          const er = eraseIcons(notextCanvas, compositeCanvas, noIcon, cand, tRects, iconMask);
          summary.icons = er.kept;
          if (inlineLayers.length) {
            // 지울 자리 = 아이콘 + 효과 여유, 자를 자리(b) = 아이콘 + 획 폭 정도 (옆 글자 「|」 까지 자르지 않게)
            const fxOf = (ic: (typeof inline)[number]) => Math.max(0, ...(ic.ids ?? []).map((id) => iconPad(summary.layers.find((x) => x.id === id) ?? {}) - 3));
            const ei = eraseIcons(
              notextCanvas,
              compositeCanvas,
              noIcon,
              inlineLayers.map((ic) => {
                const p = 3 + fxOf(ic);
                return { ...ic, b: [ic.b[0] - p, ic.b[1] - p, ic.b[2] + p, ic.b[3] + p] as [number, number, number, number] };
              }),
              tRects,
              iconMask,
            );
            const cut = ei.kept.map((ic) => {
              const orig = inlineLayers.find((x) => x.ids === ic.ids)!;
              const p = Math.min(3, 1 + fxOf(orig));
              return { ...orig, b: [orig.b[0] - p, orig.b[1] - p, orig.b[2] + p, orig.b[3] + p] as [number, number, number, number] };
            });
            summary.inlineIcons = [...(summary.inlineIcons ?? []), ...cut];
          }
        }
        // 조정 레이어·표준 외 혼합 모드·못 그리는 효과는 이제 글자 둘레에서만 문제가 된다 → 그 경우는 아래 경계 경고가 잡으므로 일반 경고는 뺀다
        summary.warnings = summary.warnings.filter((w) => !/^조정 레이어 \d+개|^표준 외 혼합모드|^"글자 뺀 배경"에 못 그리는 효과/.test(w));
        if (hy.seams.length)
          summary.warnings.push(
            `글자 ${hy.seams.length}개 둘레는 배경을 브라우저가 다시 그린 색이 원본과 달라 네모 경계가 보일 수 있습니다: ${hy.seams.slice(0, 5).map((s) => `"${s.text}"`).join(', ')}${hy.seams.length > 5 ? ' …' : ''}. 결과 미리보기에서 확인하고, 보이면 그 글자를 이미지로 남기도록 수정 요청하세요.`,
          );
      }
      psd.imageData = undefined;
      // 큰 PSD 는 레이어 픽셀만 수 GB 라 PC 가 느려진다. 합성이 끝났으니 나중에 "layer" 소스로 자를 수 있는
      // 텍스트 레이어·작은 레이어(아이콘 등, 100만 px 이하)만 남기고 놓아준다
      const release = (children: Layer[] | undefined) => {
        for (const l of children || []) {
          if (l.mask) l.mask.imageData = undefined;
          if (l.realMask) l.realMask.imageData = undefined;
          if (l.imageData && !l.text && l.imageData.width * l.imageData.height > 1_000_000) l.imageData = undefined;
          release(l.children);
        }
      };
      release(psd.children);
      // 화면 표시용 복사본 (원본 캔버스는 자르기용으로 워커에 남긴다)
      const composite = await createImageBitmap(compositeCanvas);
      const notext = await createImageBitmap(notextCanvas);
      post({ type: 'opened', summary, composite, notext }, [composite, notext]);
      return;
    }

    if (msg.type === 'layer') {
      const layer = psd && findLayer(psd.children, msg.id);
      if (!layer || !layer.imageData) {
        post({ type: 'layer', reqId: msg.reqId, id: msg.id, bitmap: null, left: 0, top: 0 });
        return;
      }
      const bitmap = pixelsToCanvas(layer.imageData)!.transferToImageBitmap();
      post({ type: 'layer', reqId: msg.reqId, id: msg.id, bitmap, left: layer.left ?? 0, top: layer.top ?? 0 }, [bitmap]);
      return;
    }

    if (msg.type === 'tiles') {
      if (!compositeCanvas) throw new Error('PSD 가 열려 있지 않습니다.');
      const from = Math.max(0, Math.floor(msg.y0 ?? 0));
      const to = Math.min(compositeCanvas.height, Math.ceil(msg.y1 ?? compositeCanvas.height));
      post({ type: 'tiles', reqId: msg.reqId, tiles: await makeTiles(compositeCanvas, from, to) });
      return;
    }

    if (msg.type === 'cut') {
      // plan.images 대로 자른다
      const results: CutResult[] = [];
      const errors: string[] = [];
      for (const im of msg.images) {
        try {
          const w = Math.round(im.x1 - im.x0);
          const h = Math.round(im.y1 - im.y0);
          if (w <= 0 || h <= 0) throw new Error('영역이 비어 있음');
          const c = new OffscreenCanvas(w, h);
          const isJpg = /\.jpe?g$/i.test(im.file);
          // JPG 는 픽셀을 한 번 읽어 인코딩한다 → CPU 캔버스로 두어 GPU 왕복을 피한다
          const ctx = c.getContext('2d', { willReadFrequently: isJpg })!;
          if (isJpg) {
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, w, h);
          }
          if (im.source === 'layer') {
            const layer = psd && im.layerId != null ? findLayer(psd.children, im.layerId) : undefined;
            if (!layer?.imageData) throw new Error(`레이어 #${im.layerId} 픽셀 없음 (텍스트·작은 레이어만 "layer" 소스로 자를 수 있음 → composite 로 바꿔 수정 요청)`);
            ctx.drawImage(pixelsToCanvas(layer.imageData)!, im.x0 - (layer.left ?? 0), im.y0 - (layer.top ?? 0), w, h, 0, 0, w, h);
          } else {
            const src = im.source === 'composite' ? compositeCanvas : notextCanvas;
            if (!src) throw new Error('PSD 가 열려 있지 않습니다.');
            ctx.drawImage(src, im.x0, im.y0, w, h, 0, 0, w, h);
            // 이미지에 남기는 글자(keepInImage) 영역은 글자 포함 원본 합성으로 덧그린다 (자르기 영역 밖은 잘라 냄)
            if (im.source === 'notext' && im.patches?.length && compositeCanvas) {
              for (const [px0, py0, px1, py1] of im.patches) {
                const x0 = Math.max(Math.round(px0), Math.round(im.x0));
                const y0 = Math.max(Math.round(py0), Math.round(im.y0));
                const x1 = Math.min(Math.round(px1), Math.round(im.x0) + w, compositeCanvas.width);
                const y1 = Math.min(Math.round(py1), Math.round(im.y0) + h, compositeCanvas.height);
                if (x1 <= x0 || y1 <= y0) continue;
                ctx.drawImage(compositeCanvas, x0, y0, x1 - x0, y1 - y0, x0 - Math.round(im.x0), y0 - Math.round(im.y0), x1 - x0, y1 - y0);
              }
            }
          }
          // JPG 는 브라우저 인코더(늘 4:2:0) 대신 4:4:4 인코더로 — 이유·품질 순서는 jpeg444.ts
          const blob = isJpg ? new Blob([encodeJpegUnder(ctx.getImageData(0, 0, w, h))], { type: 'image/jpeg' }) : await c.convertToBlob({ type: 'image/png' });
          results.push({ file: im.file, blob, width: w, height: h });
        } catch (err) {
          errors.push(`${im.file}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      post({ type: 'cut', reqId: msg.reqId, results, errors });
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err), reqId: 'reqId' in msg ? msg.reqId : undefined });
  }
};
