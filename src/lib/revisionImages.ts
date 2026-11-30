// 수정 요청에 붙이는 사진 (결과 미리보기·쇼핑몰 화면 캡처 등, 2026-11-30)
// 긴 변을 REVISION_IMAGE_MAX_PX 이하로 줄여 JPEG base64 로 보낸다 — Claude 가 그보다 큰 이미지는 어차피 줄여 보고, 요청 크기·비용만 늘어난다
import { REVISION_IMAGE_MAX, REVISION_IMAGE_MAX_B64, REVISION_IMAGE_MAX_PX } from '../../shared/types';

export interface Shot {
  id: string;
  /** 미리보기용 주소 (다 쓰면 revokeObjectURL) */
  url: string;
  /** 줄인 JPEG base64 (data: 머리 없이) */
  data: string;
  name: string;
}

/** 줄일 크기 — 긴 변이 max 보다 크면 비율대로 줄이고, 작으면 그대로 */
export function fitSize(w: number, h: number, max = REVISION_IMAGE_MAX_PX): { w: number; h: number } {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

const toBase64 = async (b: Blob) => {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** 이미지 파일 → 줄인 JPEG (투명한 곳은 흰 바탕) */
export async function shrinkImage(file: Blob, name: string): Promise<Shot> {
  const bmp = await createImageBitmap(file);
  const { w, h } = fitSize(bmp.width, bmp.height);
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  return { id: crypto.randomUUID(), url: URL.createObjectURL(blob), data: await toBase64(blob), name };
}

/**
 * 붙인 파일 중 이미지만 줄여서 지금 목록 뒤에 더한다. 장수·크기 한도를 넘는 것은 빼고 안내 문구를 돌려준다
 */
export async function addShots(current: Shot[], files: File[]): Promise<{ shots: Shot[]; note: string }> {
  const imgs = files.filter((f) => f.type.startsWith('image/'));
  if (!imgs.length) return { shots: current, note: files.length ? '이미지 파일만 붙일 수 있습니다.' : '' };
  const room = REVISION_IMAGE_MAX - current.length;
  if (room <= 0) return { shots: current, note: `사진은 ${REVISION_IMAGE_MAX}장까지 붙일 수 있습니다.` };
  const out = [...current];
  let note = imgs.length > room ? `사진은 ${REVISION_IMAGE_MAX}장까지라 ${imgs.length - room}장은 뺐습니다.` : '';
  for (const f of imgs.slice(0, room)) {
    try {
      const s = await shrinkImage(f, f.name || '붙여넣은 이미지');
      if (out.reduce((n, x) => n + x.data.length, 0) + s.data.length > REVISION_IMAGE_MAX_B64) {
        URL.revokeObjectURL(s.url);
        note = '사진 용량 한도를 넘어 일부는 뺐습니다. 필요한 부분만 잘라서 붙여 주세요.';
        break;
      }
      out.push(s);
    } catch {
      note = `「${f.name}」을 읽지 못했습니다.`;
    }
  }
  return { shots: out, note };
}
