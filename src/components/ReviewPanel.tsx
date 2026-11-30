// 변환 뒤 「마크업 재검증」 상자 (2026-11-27 사용자 지시) — 만든 마크업만 다시 읽어 검토한다 (src/lib/review.ts).
//  1~3단계 코드 검토(규칙·플랫폼 / SEO·GEO·AEO·alt·마크업 / PSD 레이어 대응) — 태그·속성·포함 여부처럼 셀 수 있는 것, 브라우저에서 몇 초, 비용 없음
//  4단계 Claude 정밀 검토 — 판단이 필요한 것(제목 의미·이미지로 남긴 글자가 맞는지·alt 문구·핵심 사실·읽기 순서), 서버 /review 1회.
//   늘 자동으로 부른다 (2026-11-27 사용자 지시). 같은 마크업 결과는 이 PC 에 기억해 다시 부르지 않는다
//   검토만 하지 않고, 구조 계획으로 고칠 수 있는 것은 Claude 가 수정 요청(planFix)으로 내고 → onPlanFix 로 바로 자동 수정한다 (2026-11-30 사용자 지시)
import { useEffect, useRef, useState } from 'react';
import { CircleCheck, CircleX, Info, RotateCw, ShieldCheck, Sparkles, TriangleAlert } from 'lucide-react';
import type { Loaded, Result } from '../App';
import { keepMap } from '../lib/codegen';
import { copySection } from '../lib/output';
import { editorIdOf, editorOf, simulate } from '../lib/editorSim';
import { collect } from '../lib/api';
import {
  REVIEW_STEPS,
  buildReviewRequest,
  parseReviewOutput,
  passCounts,
  reviewKey,
  reviewStep,
  type ClaudeFinding,
  type ClaudeReview,
  LEVEL_LABEL,
  type ReviewInput,
  type ReviewKey,
  type ReviewLevel,
  type ReviewPass,
} from '../lib/review';
import type { ReviewRequest, UsageInfo } from '../../shared/types';
import { readLocal, writeLocal } from '../lib/util';
import { pairShots, renderHtml, shotRanges } from '../lib/renderShot';
import { localizeHtml } from '../lib/images';
import { PRETENDARD_CSS_URL } from '../lib/fontLock';
import { godoMaxWidth } from '../../shared/width';
import { marketWidth } from '../../shared/markets';
import { Button } from './Button';
import { Fold } from './ui';
import Elapsed from './Elapsed';

/** 단계마다 안내 문구를 읽을 수 있게 잠깐 머문다 (ms) — 코드 검토는 순식간이라 멈춤 없이는 안내가 깜빡이고 만다 */
const STEP_MS = 450;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ICON: Record<ReviewLevel, typeof CircleCheck> = { error: CircleX, warn: TriangleAlert, info: Info, ok: CircleCheck };

/** Claude 검토 결과를 이 PC 에 기억 (같은 마크업이면 다시 부르지 않음) — 최근 것만 */
// v2: planFix(수정 요청)를 받기 시작함 (2026-11-30) — 그 전에 기억한 결과에는 없어서 새로 부른다
const CACHE = 'pagefy.review2.';
const CACHE_MAX = 40;
type Cached = { at: number; review: ClaudeReview; usage?: UsageInfo; model?: string };
const readCache = (key: string) => readLocal<Cached | null>(CACHE + key, null);
function writeCache(key: string, v: Cached) {
  writeLocal(CACHE + key, v);
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(CACHE));
    if (keys.length > CACHE_MAX) keys.map((k) => [k, readCache(k.slice(CACHE.length))?.at ?? 0] as const).sort((a, b) => a[1] - b[1]).slice(0, keys.length - CACHE_MAX).forEach(([k]) => localStorage.removeItem(k));
  } catch {
    // 저장소를 못 쓰면 오래된 것만 못 지운다
  }
}

function reviewInput(result: Result, loaded: Loaded, html: string): ReviewInput {
  const plan = result.bundle.plan;
  const openmarket = result.meta.channel === 'openmarket';
  const kept = plan.engine === 'code' ? keepMap(loaded.summary, plan, openmarket, result.meta.target === 'board') : new Map((plan.bakedTexts ?? []).map((b) => [b.layerId, b.reason]));
  return { html, summary: loaded.summary, plan, meta: result.meta, baseUrl: result.baseUrl, kept, layout: result.layout };
}

/** 코드 검토 3단계 오류·확인 수 (화면 없이 바로) — 자동 수정이 나빠지지 않았는지 비교할 때 쓴다 */
export function codeReviewScore(result: Result, loaded: Loaded): { err: number; warn: number } {
  const input = reviewInput(result, loaded, result.parsed.html);
  input.sim = simulate(copySection(result.parsed.html), editorOf(editorIdOf(result.meta)), { strict: false, designMode: false });
  return REVIEW_STEPS.reduce(
    (n, s) => {
      const c = passCounts(reviewStep(s.key, input));
      return { err: n.err + c.err, warn: n.warn + c.warn };
    },
    { err: 0, warn: 0 },
  );
}

/**
 * 화면 대조 이미지 — 결과 미리보기와 같은 문서를 미리보기와 같은 폭으로 찍어 PSD 원본과 구간마다 나란히 (renderShot.ts).
 * 「수정」에서 고친 복사 구간이면 그 HTML 로 문서를 다시 만든다 (게시판·고도몰은 쇼핑몰 스킨처럼 Pretendard 를 불러 둔다)
 */
async function reviewShots(result: Result, loaded: Loaded, html: string) {
  const W = loaded.summary.width;
  const width = result.meta.channel === 'openmarket' ? marketWidth(result.meta.market, W) : godoMaxWidth(W, result.meta.target);
  const doc =
    html === result.parsed.html
      ? result.previewHtml
      : localizeHtml(
          `<!doctype html><html lang="ko"><head><meta charset="utf-8">${result.meta.channel === 'openmarket' ? '' : `<link rel="stylesheet" href="${PRETENDARD_CSS_URL}">`}</head><body style="margin:0">${copySection(html)}</body></html>`,
          result.baseUrl,
          result.images,
        );
  const render = await renderHtml(doc, width);
  const starts = result.bundle.plan.sections.map((s) => s.y0);
  return pairShots(loaded.composite, W, render, width, shotRanges(loaded.summary.height, starts));
}

type AiState =
  | { s: 'wait' }
  | { s: 'run'; chars: number; startedAt: number }
  | { s: 'done'; review: ClaudeReview; usage?: UsageInfo; model?: string; cached: boolean }
  | { s: 'error'; message: string };

interface Props {
  result: Result;
  loaded: Loaded;
  /** 검토할 HTML — 「수정」에서 저장한 복사 구간이 있으면 그것 */
  html: string;
  /** 검토가 끝날 때마다 (진단 정보 복사에 붙인다) */
  onDone?: (passes: ReviewPass[], claude?: ClaudeReview) => void;
  /** 검토가 아직 진행 중인지 (코드 3단계 또는 Claude 정밀 검토) — 복사 버튼을 보조로 낮추는 데 쓴다 */
  onBusy?: (busy: boolean) => void;
  /** Claude 가 구조 계획으로 고칠 수 있다고 낸 수정 요청 (key = 이 검토 요청의 열쇠, 같은 검토로 두 번 고치지 않게) — 없으면 고치지 않고 보여 주기만 */
  onPlanFix?: (text: string, key: string) => void;
}

export default function ReviewPanel({ result, loaded, html, onDone, onBusy, onPlanFix }: Props) {
  /** 지금 검토 중인 코드 단계 (0~2), null = 끝 */
  const [step, setStep] = useState<number | null>(0);
  const [passes, setPasses] = useState<ReviewPass[]>([]);
  const [round, setRound] = useState(0);
  const [ai, setAi] = useState<AiState>({ s: 'wait' });
  /** 화면 대조: run = 렌더 찍는 중 · n = 붙인 장수 · fail = 못 찍어 글자 대조만 */
  const [shot, setShot] = useState<{ s: 'idle' } | { s: 'run' } | { s: 'ok'; n: number } | { s: 'fail'; why: string }>({ s: 'idle' });
  const acRef = useRef<AbortController | null>(null);
  /** 지금 검토하는 요청 (Claude 단추가 쓴다) */
  const reqRef = useRef<{ req: ReviewRequest; key: string } | null>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const fixRef = useRef(onPlanFix);
  fixRef.current = onPlanFix;
  const planFix = (review: ClaudeReview, key: string) => {
    if (review.planFix) fixRef.current?.(review.planFix, key);
  };

  /** Claude 정밀 검토를 새로 부른다 (기억한 결과 확인은 부르는 쪽에서) */
  async function runClaude() {
    const r = reqRef.current;
    if (!r) return;
    acRef.current?.abort();
    const ac = new AbortController();
    acRef.current = ac;
    setAi({ s: 'run', chars: 0, startedAt: Date.now() });
    try {
      const out = await collect('review', r.req, { text: (all) => setAi((a) => (a.s === 'run' ? { ...a, chars: all.length } : a)) }, ac.signal);
      if (ac.signal.aborted) return;
      const review = parseReviewOutput(out.text);
      writeCache(r.key, { at: Date.now(), review, usage: out.usage, model: out.model });
      setAi({ s: 'done', review, usage: out.usage, model: out.model, cached: false });
      doneRef.current?.(passesRef.current, review);
      planFix(review, r.key);
    } catch (e) {
      if (!ac.signal.aborted) setAi({ s: 'error', message: (e as Error).message });
    }
  }
  const passesRef = useRef<ReviewPass[]>([]);

  useEffect(() => {
    let off = false;
    (async () => {
      acRef.current?.abort();
      setPasses([]);
      setAi({ s: 'wait' });
      setShot({ s: 'idle' });
      const input = reviewInput(result, loaded, html);
      const done: ReviewPass[] = [];
      for (let i = 0; i < REVIEW_STEPS.length; i++) {
        if (off) return;
        setStep(i);
        await sleep(STEP_MS);
        if (off) return;
        try {
          // 1단계에만 그 플랫폼 에디터 저장 흉내를 붙인다 (쇼핑몰 미리보기와 같은 표) — 붙여넣는 복사 구간만 (문서 머리 <title>·<meta> 는 붙여넣지 않음)
          if (i === 0) input.sim = simulate(copySection(html), editorOf(editorIdOf(result.meta)), { strict: false, designMode: false });
          done.push(reviewStep(REVIEW_STEPS[i].key, input));
        } catch (e) {
          done.push({ ...REVIEW_STEPS[i], stats: '검토 실패', findings: [{ level: 'warn', message: `이 단계를 검토하지 못했습니다: ${(e as Error).message}` }] });
        }
        setPasses([...done]);
      }
      if (off) return;
      setStep(null);
      passesRef.current = done;
      doneRef.current?.(done);
      // 4단계 Claude 정밀 검토 — 선택이 아니라 늘 자동 (사용자 지시 2026-11-27). 같은 마크업은 이 PC 에 기억한 결과를 써서 비용이 두 번 나가지 않는다
      const req = buildReviewRequest(input, done);
      // 화면 대조 (2026-11-30) — 이미 기억한 「화면 대조 포함」 검토가 있으면 찍지 않는다 (몇 초 걸림). 못 찍으면 글자 대조만
      const shotKey = reviewKey({ ...req, shots: [{ y0: 0, y1: 0, image: '' }] });
      let key = shotKey;
      if (!readCache(shotKey)) {
        setShot({ s: 'run' });
        try {
          const shots = await reviewShots(result, loaded, html);
          if (off) return;
          if (!shots.length) throw new Error('이미지가 너무 커서 붙이지 못함');
          req.shots = shots;
          setShot({ s: 'ok', n: shots.length });
        } catch (e) {
          if (off) return;
          console.warn('[review] 화면 대조 캡처 실패', e);
          setShot({ s: 'fail', why: (e as Error).message });
          key = reviewKey(req);
        }
      } else setShot({ s: 'ok', n: 0 });
      reqRef.current = { req, key };
      const c = readCache(key);
      if (c) {
        setAi({ s: 'done', review: c.review, usage: c.usage, model: c.model, cached: true });
        doneRef.current?.(done, c.review);
        planFix(c.review, key);
      } else runClaude();
    })();
    return () => {
      off = true;
      acRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, loaded, html, round]);

  const codeBusy = step !== null;
  const busyRef = useRef(onBusy);
  busyRef.current = onBusy;
  const pending = codeBusy || ai.s === 'wait' || ai.s === 'run';
  useEffect(() => busyRef.current?.(pending), [pending]);
  const aiBusy = ai.s === 'run';
  const busy = codeBusy || aiBusy;
  const claude = ai.s === 'done' ? ai.review : null;
  const counts = (key: ReviewKey) => {
    const p = passes.find((x) => x.key === key);
    const c = p ? passCounts(p) : { err: 0, warn: 0 };
    const cf = claude?.passes[key] ?? [];
    return { err: c.err + cf.filter((f) => f.level === 'error').length, warn: c.warn + cf.filter((f) => f.level === 'warn').length };
  };
  const total = REVIEW_STEPS.reduce((n, s) => {
    const c = counts(s.key);
    return { err: n.err + c.err, warn: n.warn + c.warn };
  }, { err: 0, warn: 0 });
  const tone = busy ? 'is-busy' : total.err ? 'is-error' : total.warn ? 'is-warn' : 'is-ok';

  return (
    <section className={`review ${tone}`} aria-labelledby="review-title" aria-busy={busy}>
      <div className="review__head">
        <ShieldCheck className="review__ico" aria-hidden="true" />
        <h3 id="review-title" className="review__title">마크업 재검증</h3>
        <span className="review__sum">
          {codeBusy ? `${step! + 1}/4 단계 검토 중` : aiBusy ? '4/4 Claude 정밀 검토 중' : total.err || total.warn ? `오류 ${total.err} · 확인 ${total.warn}` : claude ? '4단계 모두 통과' : '코드 검토 3단계 통과'}
        </span>
        {!busy && (
          <Button size="sm" className="review__again" onClick={() => setRound((r) => r + 1)}>
            <RotateCw className="btn__ico" />
            다시 검토
          </Button>
        )}
      </div>
      {/* 안내 문구 — 화면 읽기 프로그램도 단계가 바뀔 때마다 읽는다 */}
      <p className="review__busy" role="status" aria-live="polite">
        {codeBusy ? (
          <>
            <span className="spinner" aria-hidden="true" />
            변환된 마크업을 재검증하고 있습니다 — {step! + 1}/4 {REVIEW_STEPS[step!].title}
          </>
        ) : shot.s === 'run' ? (
          <>
            <span className="spinner" aria-hidden="true" />
            PSD 원본과 나란히 보려고 만든 HTML 화면을 찍고 있습니다 — 4/4 준비
          </>
        ) : aiBusy ? (
          <>
            <span className="spinner" aria-hidden="true" />
            Claude 가 마크업을 정밀 재검증하고 있습니다 — 4/4 판단 검토 (보통 30초~1분{ai.chars ? ` · 받는 중 ${ai.chars.toLocaleString()}자` : ''})
          </>
        ) : (
          <span className="review__done">
            코드로 규칙·플랫폼 / 검색 최적화·alt·마크업 / PSD 레이어 대응을 세 번 나눠 보고{claude ? ', Claude 가 판단이 필요한 것을 한 번 더 봤습니다' : ''}
          </span>
        )}
      </p>
      <ol className="review__passes">
        {REVIEW_STEPS.map((s, i) => {
          const p = passes[i];
          const c = counts(s.key);
          const st = !p ? (step === i ? 'is-run' : 'is-wait') : c.err ? 'is-error' : c.warn ? 'is-warn' : 'is-ok';
          const shown = p?.findings.filter((x) => x.level !== 'ok') ?? [];
          const cf = claude?.passes[s.key] ?? [];
          return (
            <li key={s.key} className={`review__pass ${st}`}>
              <div className="review__row">
                <span className="review__num" aria-hidden="true">{i + 1}</span>
                <b className="review__name">{s.title}</b>
                <span className="review__state">{!p ? (step === i ? '검토 중…' : '기다리는 중') : c.err || c.warn ? `오류 ${c.err} · 확인 ${c.warn}` : '통과'}</span>
              </div>
              <p className="review__scope">{p ? p.stats : s.scope}</p>
              {p && shown.length + cf.length > 0 && (
                <Fold className="fold review__fold" defaultOpen={c.err > 0} summary={<>검토 내용 {shown.length + cf.length}건{cf.length ? ` (Claude ${cf.length})` : ''}</>}>
                  <ul className="review__list">
                    {shown.map((x, k) => (
                      <Item key={`c${k}`} f={x} />
                    ))}
                    {cf.map((x, k) => (
                      <Item key={`a${k}`} f={x} ai />
                    ))}
                  </ul>
                </Fold>
              )}
            </li>
          );
        })}
        {/* 4단계 — Claude 정밀 검토 */}
        <li className={`review__pass review__ai ${ai.s === 'run' ? 'is-run' : ai.s === 'error' ? 'is-warn' : ai.s === 'done' ? 'is-ok' : 'is-wait'}`}>
          <div className="review__row">
            <span className="review__num" aria-hidden="true">4</span>
            <b className="review__name">
              <Sparkles className="review__spark" aria-hidden="true" />
              Claude 정밀 검토
            </b>
            <span className="review__state">
              {ai.s === 'wait' ? '코드 검토 뒤에' : ai.s === 'run' ? <Elapsed since={ai.startedAt} suffix=' 지남' /> : ai.s === 'error' ? '실패' : `끝${ai.cached ? ' (기억한 결과)' : ''}${ai.usage ? ` · $${ai.usage.costUsd.toFixed(2)}` : ''}`}
            </span>
          </div>
          <p className="review__scope">
            제목이 주제를 나타내는지, 이미지로 남긴 글자가 맞는지, alt 문구, 핵심 사실, 읽기 순서처럼 판단이 필요한 것 + <b>화면 대조</b>(PSD 원본과 만든 화면을 나란히 — 넘침·겹침·빠진 그림·줄바꿈 차이) — 결과는 위 1~3단계에 「Claude」로 붙습니다
            {shot.s === 'ok' && shot.n > 0 && ` · 화면 ${shot.n}장 대조`}
            {shot.s === 'fail' && ` · 화면을 찍지 못해 글자만 대조 (${shot.why})`}
          </p>
          {ai.s === 'error' && (
            <div className="review__ask">
              <span className="review__err" role="alert">{ai.message}</span>
              <Button size="sm" onClick={() => runClaude()}>
                <RotateCw className="btn__ico" />
                다시 시도
              </Button>
            </div>
          )}
          {claude && (
            <div className="review__claude">
              {claude.summary && <p className="review__summary">{claude.summary}</p>}
              {claude.planFix && (
                <Fold className="fold review__fold" defaultOpen summary={<>구조 계획으로 고칠 것 (Claude 수정 요청{onPlanFix ? ' — 자동 수정에 보냄' : ' — 「수정」에서 손본 결과라 자동 수정 안 함'})</>}>
                  <p className="review__planfix">{claude.planFix}</p>
                </Fold>
              )}
              {claude.falsePositives.length > 0 && (
                <Fold className="fold review__fold" summary={<>Claude 가 오탐으로 본 코드 점검 {claude.falsePositives.length}건</>}>
                  <ul className="review__list">
                    {claude.falsePositives.map((x, k) => (
                      <li key={k} className="review__item is-info">
                        <Info className="review__lv" aria-label="참고" />
                        <div>
                          <span>{x.finding}</span>
                          {x.why && <span className="review__samples">{x.why}</span>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </Fold>
              )}
              <Button size="sm" className="review__redo" onClick={() => runClaude()}>
                <RotateCw className="btn__ico" />
                Claude 로 다시 검토
              </Button>
            </div>
          )}
        </li>
      </ol>
    </section>
  );
}

function Item({ f, ai }: { f: ClaudeFinding; ai?: boolean }) {
  const Ico = ICON[f.level];
  return (
    <li className={`review__item is-${f.level}`}>
      <Ico className="review__lv" aria-label={LEVEL_LABEL[f.level]} />
      <div>
        {ai && <span className="review__by">Claude</span>}
        <span>{f.message}</span>
        {f.samples && f.samples.length > 0 && <span className="review__samples">{f.samples.join(' · ')}</span>}
        {f.where && <span className="review__samples">위치: {f.where}</span>}
        {f.fix && <span className="review__fix">고치는 법: {f.fix}</span>}
      </div>
    </li>
  );
}
