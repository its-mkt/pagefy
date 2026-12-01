// 이 PC 에 PSD 원본이 없는 작업을 결과 화면(ResultPanel)으로 열 때만 쓰는 것 (2026-11-30 — 따로 있던 「저장된 결과」 화면을 결과 화면으로 합침)
//  - 머리 줄: 제품명 · 저장 시각 · 공유 폴더 PSD · ⋯(HTML 파일 받기 · PSD 열기/선택) · 닫기
//  - 이미지 서버 확인: HTML 이 쓰는 이미지가 서버에 다 있는지 (없으면 복사를 막는다 — 이 PC 에서는 이미지를 다시 만들 수 없음)
// 다시 만들기·수정 요청·이미지 다시 올리기·zip·위치 대조·재검증은 PSD 가 있어야 하므로 「PSD 열기/선택」로 작업 화면에서 연다
import { useEffect, useRef, useState } from 'react';
import { CircleCheck, Download, Ellipsis, FileUp, FolderOpen, FolderSearch, X } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { Button, Spinner, StatusBadge } from '@its-mkt/its-ui';
import { Tip } from './ui';
import type { Job } from '../lib/jobs';
import { download } from '../lib/util';
import { when } from '../lib/time';
import { filesInHtml } from '../lib/imageDelete';
import { imageBaseUrl } from '../../shared/types';
import { uploadCheck, uploadTargetFor } from '../lib/api';
import { findSharedPsd } from '../lib/sharedFolder';

/** 결과 화면이 PSD 없이 열렸을 때 App 이 넘기는 것 */
export interface NoPsdInfo {
  job: Job;
  /** 이미지 서버 연결이 설정돼 있음 (health.upload) — 있으면 이미지 확인을 폴더 목록 한 번으로 */
  imageServer?: boolean;
  onClose: () => void;
  /** 같은 PSD 를 골라 작업 화면에서 열기 (다시 만들기·수정 요청·이미지 다시 올리기) */
  onPickPsd: (file: File) => void;
}

export type ImgCheck = { state: 'checking'; done: number; total: number } | { state: 'ok'; total: number } | { state: 'missing'; total: number; missing: string[] } | { state: 'unknown' };

/**
 * 이미지 서버에 없는 파일 — 이미지 서버 연결이 설정돼 있으면 제품 폴더 목록을 한 번 받아 대조하고(「이미지 서버에서 지우기」와 같은 기준, 그림을 내려받지 않음),
 * 연결이 없거나 예전 주소(날짜 폴더) 결과면 공개 주소를 브라우저에서 열어 본다
 */
async function findMissing(job: Job, base: string, files: string[], server: boolean, onProgress: (done: number) => void, signal: AbortSignal): Promise<string[]> {
  if (server && job.meta && imageBaseUrl(job.meta) === base) {
    try {
      const { files: listed } = await uploadCheck(uploadTargetFor(job.meta), signal); // 오픈마켓 플랫폼·게시판 폴더까지 (shared/types imageFolder 와 같은 규칙)
      const have = new Set(listed.map((f) => f.file));
      return files.filter((f) => !have.has(f));
    } catch (e) {
      if (signal.aborted) throw e;
      console.warn('[nopsd] 이미지 서버 목록을 받지 못해 브라우저로 확인합니다', e);
    }
  }
  return probeImages(base, files, onProgress, signal);
}

/** 공개 주소의 그림을 실제로 열어 본다 (브라우저 캐시를 피하려고 주소 뒤에 확인용 값을 붙임). 6장씩 동시에 */
async function probeImages(base: string, files: string[], onProgress: (done: number) => void, signal: AbortSignal): Promise<string[]> {
  const stamp = Date.now();
  const missing: string[] = [];
  let done = 0;
  const one = (file: string) =>
    new Promise<void>((res) => {
      const img = new Image();
      const timer = window.setTimeout(() => finish(false), 15_000);
      const finish = (ok: boolean) => {
        window.clearTimeout(timer);
        img.onload = img.onerror = null;
        if (!ok) missing.push(file);
        onProgress(++done);
        res();
      };
      img.onload = () => finish(img.naturalWidth > 0);
      img.onerror = () => finish(false);
      img.src = `${base}/${file}?chk=${stamp}`;
    });
  for (let i = 0; i < files.length && !signal.aborted; i += 6) await Promise.all(files.slice(i, i + 6).map(one));
  return files.filter((f) => missing.includes(f));
}

/** HTML 이 쓰는 이미지가 서버에 다 있는지. job 이 없으면(PSD 를 연 결과) 확인하지 않는다 */
export function useServerImages(job: Job | null, html: string, base: string, imageServer: boolean) {
  const [img, setImg] = useState<ImgCheck>({ state: 'unknown' });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const files = job && base ? filesInHtml(html, base) : [];
    if (!files.length) return setImg({ state: 'unknown' });
    const ac = new AbortController();
    setImg({ state: 'checking', done: 0, total: files.length });
    findMissing(job!, base, files, imageServer, (done) => !ac.signal.aborted && setImg({ state: 'checking', done, total: files.length }), ac.signal).then(
      (missing) => {
        if (ac.signal.aborted) return;
        setImg(missing.length ? { state: 'missing', total: files.length, missing } : { state: 'ok', total: files.length });
      },
      () => {},
    );
    return () => ac.abort();
  }, [job?.id, html, base, round, imageServer]); // eslint-disable-line react-hooks/exhaustive-deps
  return { img, recheck: () => setRound((n) => n + 1) };
}

/** 공유 폴더에서 찾은 PSD 상태 — 작업을 열 때 한 번 확인한다 (권한이 없으면 찾지 못한 것으로 본다) */
type SharedPsd = { state: 'checking' } | { state: 'found'; file: File } | { state: 'none' };

/** 결과 화면 머리 줄 (PSD 없이 연 작업) — 제품명·저장 시각 · 공유 폴더 PSD · ⋯ · 닫기 */
export function NoPsdHead({ info, html, name }: { info: NoPsdInfo; html: string; name: string }) {
  const { job, onClose, onPickPsd } = info;
  const picker = useRef<HTMLInputElement>(null);
  // PSD 원본: 공유 폴더(채널\제품명)에 있는지 연 순간 확인 — 있으면 「PSD 열기」, 없으면 「PSD 선택」
  const [shared, setShared] = useState<SharedPsd>({ state: 'checking' });
  const psdInput = { channel: job.settings.channel, productName: job.settings.productName, fileName: job.fileName };
  useEffect(() => {
    let alive = true;
    setShared({ state: 'checking' });
    findSharedPsd(psdInput).then((f) => alive && setShared(f ? { state: 'found', file: f } : { state: 'none' }));
    return () => {
      alive = false;
    };
  }, [job.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const findOnShare = () => {
    setShared({ state: 'checking' });
    findSharedPsd(psdInput, true).then((f) => setShared(f ? { state: 'found', file: f } : { state: 'none' }));
  };
  const pickPsd = () => (shared.state === 'found' ? onPickPsd(shared.file) : picker.current?.click());

  return (
    <div className="nopsd__head">
      <h2 className="panel__title">
        {name} <small>{when(job.updatedAt)} 저장 · 이 PC에 PSD 없음</small>
      </h2>
      <div className="nopsd__acts">
        {shared.state === 'checking' && <StatusBadge level="neutral" size="sm">공유 폴더 PSD 확인 중</StatusBadge>}
        {shared.state === 'found' && (
          <Tip content={`${shared.file.name} — 열면 다시 만들기·수정 요청·이미지 다시 올리기를 할 수 있습니다`}>
            <Button size="sm" onClick={pickPsd}>
              <FolderOpen className="btn__ico" />
              PSD 열기
            </Button>
          </Tip>
        )}
        {shared.state === 'none' && (
          <Tip content="같은 PSD 를 고르면 다시 만들기·수정 요청·이미지 다시 올리기를 할 수 있습니다">
            <Button size="sm" onClick={pickPsd}>
              <FileUp className="btn__ico" />
              PSD 선택…
            </Button>
          </Tip>
        )}
        <DropdownMenu.Root modal={false}>
          <Tip content="더 보기 — HTML 파일 받기 · 공유 폴더에서 PSD 찾기">
            <DropdownMenu.Trigger asChild>
              <Button iconOnly icon={Ellipsis} aria-label="더 보기" />
            </DropdownMenu.Trigger>
          </Tip>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="its-action-menu-pop jobs__rowmenu" align="end" sideOffset={6} collisionPadding={8}>
              <DropdownMenu.Item className="its-action-menu-item" disabled={!html} onSelect={() => download(new Blob([html], { type: 'text/html' }), `${name}.html`)}>
                <span className="jobs__rowmenu-ico">
                  <Download className="btn__ico" />
                  HTML 파일 받기
                </span>
              </DropdownMenu.Item>
              {shared.state !== 'checking' && (
                <DropdownMenu.Item className="its-action-menu-item" onSelect={findOnShare}>
                  <span className="jobs__rowmenu-ico">
                    <FolderSearch className="btn__ico" />
                    공유 폴더에서 PSD 다시 찾기
                  </span>
                  <small className="jobs__rowmenu-sub">사내망 · 크롬/엣지</small>
                </DropdownMenu.Item>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <Tip content="닫기">
          <Button iconOnly aria-label="결과 닫기" onClick={onClose}>
            <X className="btn__ico" />
          </Button>
        </Tip>
      </div>
      <input
        ref={picker}
        type="file"
        accept=".psd"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onPickPsd(f);
        }}
      />
    </div>
  );
}

/** 이미지 서버 확인 결과 배지 */
export function ImgBadge({ img }: { img: ImgCheck }) {
  if (img.state === 'checking')
    return (
      <StatusBadge level="neutral" size="sm">
        <Spinner size="sm" label={null} /> 이미지 서버 확인 중 {img.done}/{img.total}
      </StatusBadge>
    );
  if (img.state === 'ok')
    return (
      <StatusBadge level="ok" size="sm">
        <CircleCheck className="btn__ico" /> 이미지 {img.total}장 서버 확인
      </StatusBadge>
    );
  if (img.state === 'missing') return <StatusBadge level="error" size="sm">이미지 {img.missing.length}/{img.total}장 없음</StatusBadge>;
  return <StatusBadge level="neutral" size="sm">확인할 서버 이미지 없음</StatusBadge>;
}
