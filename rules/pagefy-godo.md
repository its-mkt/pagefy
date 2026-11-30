<!-- Pagefy 마크업 변환 규칙 — 고도몰 [상세]·[게시판] 전용 (2026-11-30 pagefy.md 에서 나눔). 공통 규칙 pagefy.md 7절의 끼울 자리에 이 파일이 들어간다. 절 번호(7-2 · 7-2-1 · 7-2-2 · 7-6)는 나누기 전과 같다 -->

### 7-2. 아이티켓 · 온코어 폴더 → 고도몰용 ([상세]·[게시판] 공통 원리)

이 절은 고도몰 두 방식이 함께 쓰는 **마크업 원리**(접두사 class·cqw 배율·글자 뺀 배경 + 흐름 배치)다.
붙여넣는 모양은 방식마다 다르다 — **[상세] = 아래 그대로 `<style>` + class (7-2-1)**, **[게시판] = 같은 마크업을 인라인 style 로 옮김 (7-2-2)**.
아래 `<style>`·`@supports`·`@import` 이야기는 [상세] 기준이다.

- [상세] 복사 구간 맨 앞에 `<style>` 하나를 두고, 모든 선택자를 고유 접두사로 시작한다 (`.dp-zgx …`).
  태그 선택자만 단독으로 쓰지 않는다 (`h2 {}` 금지, `.dp-zgx h2 {}` 허용) → 고도몰 스킨 CSS와 충돌 방지
- 웹폰트는 `<style>` 안 `@import` 로 불러온다
- 상세 영역이 디자인 폭보다 좁으면 전체가 비율대로 줄어들게 한다 (이미지처럼 비율 축소만, 레이아웃 반응형 금지 ― **7-5**). 기준은 **화면 폭(vw)이 아니라 상세 영역 폭(cqw)** 이다
  (고도몰 상세 영역이 화면보다 좁거나 스크롤바가 있으면 vw 기준은 배경과 글자가 어긋남 ― 첫 변환에서 확인)
  ```css
  .dp-zgx { --u: min(1px, calc(100vw / 860)); container-type: inline-size; } /* vw 는 구형 브라우저용 대체값 */
  @supports (width:1cqw) { .dp-zgx > * { --u: calc(100cqw / 860); } }        /* 860 = PSD 폭 */
  .dp-zgx h2 { font-size: calc(40 * var(--u)); }                             /* 40 = PSD px 값 */
  ```
  PSD 폭이 860px 보다 넓으면 크기 숫자는 PSD px 그대로 두고 최대 폭과 대체값만 860 에 맞춘다 (예: PSD 1000px):
  ```css
  .dp-x { max-width: 860px; --u: min(0.86px, calc(100vw / 1000)); container-type: inline-size; } /* 0.86 = 860 / PSD 폭 */
  @supports (width:1cqw) { .dp-x > * { --u: calc(100cqw / 1000); } }                            /* 1000 = PSD 폭 */
  ```
- 스킨 CSS 방어: 최상위 `.dp-…` 에 letter-spacing·text-transform·font-weight·font-size·padding 을 직접 고정하고,
  `.dp-… *` 에 `margin:0;padding:0;font:inherit;color:inherit;letter-spacing:inherit` 를 건다
  (최상위 div 자체가 스킨의 `div{…}` 를 받으면 안쪽 전체로 번진다 ― 첫 변환에서 확인)
- 구성(첫 변환 기준): 섹션마다 **글자를 뺀 PSD 합성 이미지를 배경**(`min-height:calc(h * var(--u))` + `background-size:100% calc(h * var(--u))` ― 세로값을 min-height 와 같은 식으로. `100% auto` 는 반올림 차이로 이음매에 흰 줄, `100% 100%` 는 글자가 넘치면 배경이 늘어남, 2026-11-27)으로 깔고,
  글자는 흐름 배치 행(flex) 안에 PSD 기준선 위치로 놓는다. 섹션 경계는 글자가 걸치지 않는 세로 위치에서 자른다.
  글자와 겹치지 않는 제품 사진은 배경에 넣지 말고 `<img>` 로 둔다 (8-2 7항)
- 고도몰 상세설명 에디터가 `<style>` 을 지우는 것으로 확인되면 7-3(인라인) 방식으로 바꾸고 이 절에 적는다
  (2026-11-20 확인: 지우지 않음 → 아래 7-2-1 의 1항)
- **단, 고도몰 게시판 글은 저장할 때 서버가 `<style>` 을 지운다** (2026-11-30 확인) → 게시판 글은 이 절의 class·공통 CSS 를 요소마다 인라인 style 로 옮긴다 (7-2-2 「게시판용으로 만들 때」)

#### 7-2-1. [상세] 고도몰 상품 상세 마크업 기준 (실측 근거, 2026-11-20)

**확인한 사실** (실제 상품 페이지·스킨 CSS·ZGX 실제 등록본에서 확인. 고도몰 공식 FAQ 에는 "에디터 HTML 모드로 태그·스타일 사용 가능"까지만 있음)

| 항목 | 아이티켓 (itket.com) | 온코어 (on-core.co.kr) |
|---|---|---|
| 상세 영역 | `.item_goods_sec .detail_explain_box .txt-manual` | `.oc-gv-desc` |
| 스킨 | 반응형 하나 (`designbook_air_RES`, 휴대폰도 같은 HTML) | 반응형 (휴대폰도 같은 상세 영역) |
| 상세 영역 폭 | PC 860px / 360px 폰 → 323px | PC 860px / 360px 폰 → 332px |
| 페이지 제목 구조 | 상품명 `<h1>`, 탭 제목 `<h3>`(상세정보·배송안내…) | 상품명 `<h1>` |
| 상세 영역에 거는 스킨 CSS | `.item_goods_sec h3{display:none}`, `.item_goods_sec .detail_explain_box h3{display:none}`, 모바일 `.detail_explain_box .txt-manual img{width:100%;display:block}` | `.oc-gv-desc{text-align:center}`, `.oc-gv-desc p{color:진회색}`, `.oc-gv-desc img{display:block;max-width:100%;height:auto;margin:0 auto}` |

- 에디터(HTML 모드)로 저장해도 `<style>`·class·`<section>`·`aria-*`·`role`·`loading`·`fetchpriority`·인라인 `calc()/var()/min()` 이 **그대로 남는다**
  (ZGX 등록본과 원본 비교 ― 담당자가 손으로 고친 곳 외에는 같음)
- 담당자가 등록 전에 손으로 고친 것: ① `<h3>`·`<h4>` → `<p role="heading" aria-level>` ② 오탈자 2곳 ③ 음수 `padding-top` → 0
  → ①③은 아래 규칙으로 빌드가 처음부터 그렇게 만든다. ②는 PSD 가 원본이므로 완료 보고 "오탈자"에 적어 디자이너가 PSD 를 고치게 한다

**고도몰 복사 구간 규칙**

1. **실제 제목 태그는 `<h2>` 만 쓴다.**
   - `<h1>` 금지 (스킨의 상품명이 h1)
   - `<h3>`~`<h6>` 금지 → 소제목은 `<p role="heading" aria-level="3">`, 그 아래는 `aria-level="4"`
     (아이티켓 스킨이 상세 영역의 h3 를 모두 숨김 ― ZGX 소제목 6개가 화면에서 사라지는 것 확인.
     온코어는 숨기지 않지만 같은 규칙으로 통일한다)
   - 8-2 의 "소제목 h3" 는 고도몰 채널에서는 이 방식으로 읽는다
2. **스킨보다 강한 선택자로 방어한다** (스킨 CSS 는 `.상세영역 p` 처럼 클래스+태그 = 특이도 0,1,1)
   - 초기화는 `.dp-x.dp-x *{…}` (0,2,0), 글자 태그는 `.dp-x.dp-x p, .dp-x.dp-x h2{color:inherit;font-size:inherit;font-weight:inherit}` (0,2,1)
   - `.dp-x *` (0,1,0) 만으로는 진다 → 온코어에서 기본색 글자가 진회색이 되어 검은 배경에서 안 보이는 것 확인
   - 고칠 때는 `!important` 대신 클래스를 겹쳐 특이도를 올린다
3. **최상위 `.dp-x` 에 `text-align:left` 를 고정한다** (온코어 상세 영역이 가운데 정렬)
4. **`<img>` 는 폭 100% 띠로만 쓴다.** 스킨이 상세 영역 img 에 `width:100%`(아이티켓 모바일)·`max-width:100%;margin:0 auto`(온코어)를
   걸기 때문에 작은 아이콘·배지를 `<img>` 로 두면 늘어나거나 가운데로 간다 → 작은 그림은 배경(셀 배경 포함)으로 둔다
5. **음수 `padding` 금지** (무효 CSS 라 무시됨). 위로 당겨야 하면 첫 줄 `margin-top` 음수로 (빌드가 자동 처리)
6. 모바일 기준 폭은 **화면 폭이 아니라 실제 상세 영역 폭**이다: 360px 폰에서 323~332px → 배율 `--u` 를 상세 영역 폭(cqw)으로 계산 (7-5)
7. 7-1 공통 금지(`<script>`·`<iframe>`·`<form>`·`position:absolute`·단축 URL)는 그대로
8. **새 스킨·스킨 개편 후 점검**: 실제 상품 페이지를 브라우저로 열고 상세 영역 안을 복사 구간으로 바꿔 넣어(내 브라우저에서만, 쇼핑몰 변경 없음)
   PC(1400px)·휴대폰(360·320px, 모바일 UA)에서 측정한다 → 숨겨진 글자 0, 기본색이 바뀐 글자 0, 상세 높이 = 17455 × 영역폭/860 처럼 정확히 비율, 가로 스크롤 없음.
   새 스킨 CSS 에서 상세 영역 선택자(`.txt-manual`·`.oc-gv-desc` 등)가 들어간 규칙을 찾아 위 표를 갱신한다
9. **등록본 대조**: 담당자 등록 후 상품 페이지 소스에서 `.dp-x` 블록을 뽑아 원본 HTML 과 비교한다. 다르면 누가 왜 고쳤는지 확인하고 규칙에 반영한다
10. **붙여넣은 뒤 HTML 모드에서 바로 저장한다** — 에디터를 디자인(Editor) 모드로 바꾸면 `<style>`·`<script>` 가 빠질 수 있다 (스마트에디터2 동작, 2026-11-23 조사)

#### 7-2-2. [게시판] 고도몰 게시판 글 (이벤트·프로모션) 기준 — 최대 980px, **`<style>` 없이 인라인 style 만** (실측 2026-11-27·11-30, Pagefy 설정 「올릴 곳: 게시판」)

**게시판 글은 이미지 띠 방식이 기본이다 (사용자 결정 2026-11-30).** 게시판은 `<style>` 이 지워지고 글꼴을 쇼핑몰 스킨의 Pretendard 에 기대야 해서, 글자 방식은 글꼴·글자 폭 차이로 글자와 아이콘이 어긋나기 쉽다 (HUAWEI 문의처 사례). 그래서 오픈마켓처럼 낸다
- 섹션을 **내용 덩어리마다** 띠 이미지로 자른다 (2026-11-30 사용자 요청) — 제목(h2·h3) 앞뒤와, 글자 묶음 사이 빈 곳이 **두 글자 중 작은 행간의 0.9배(최소 20px)** 를 넘는 곳마다. 숫자와 그 아래 설명(「496GB」–「CPU Memory」)·이어지는 본문 줄처럼 줄 간격만큼 붙은 글자는 한 덩어리로 남는다. 띠 alt 가 **120자**를 넘으면 그 띠 안 가장 넓은 빈 줄에서 한 번 더 나눈다 (글자 레이어 하나가 긴 문단이거나 나란한 칸이면 더 못 나눔). 나란한 칸을 가로지르는 줄에서는 자르지 않고, 40px 보다 얇은 띠는 만들지 않는다. alt 는 글자 잉크 가운데가 든 띠에 넣는다
- 띠마다 `alt` = 그 띠의 글자 전부 (읽는 순서대로, 기호뿐인 글자 ×·✨ 는 뺌) + 띠 안 로고·아이콘의 뜻(○○ 로고·전화·메일). 제목 글자만 든 띠는 `<h2>`·`<h3>` 로 감싼다
- 띠 이미지는 PSD 원본 합성에서 자른다 (화면은 PSD 그대로). 문구를 고치려면 PSD 를 고쳐 다시 만든다
- 예전 글자 방식(아래 인라인 style 규칙)은 작업 설정 `boardMode: "text"` 일 때만 쓴다


이벤트·프로모션 글은 상품 상세와 **에디터는 같고, 글이 놓이는 페이지·스킨이 다르다**.
근거: 아이티켓 이벤트 게시판 `board/view.php?bdId=event&sno=52` 를 내 브라우저에서만 측정 (쇼핑몰 변경 없음).
에디터: 고도몰 공식 도움말 「[23.12.06] 에디터 보안패치 이슈 케이스」가 「상품상세 설명」·「게시글 등록/수정」·「기획전 이벤트 내용」을 같은 관리자 에디터 목록에 둔다 → 7-2-1 의 10항(HTML 모드에서 바로 저장)은 게시판에도 적용

| 항목 | 상품 상세 (7-2-1) | 게시판 글 |
|---|---|---|
| 본문 영역 | `.txt-manual` | `.board_view_content .seem_cont` (에디터 내용이 `<div style="margin:10px 0">` 로 한 번 더 감싸져 나옴) |
| 영역 폭 | 860px 고정 / 360px 폰 323px | PC 는 창에 따라 변함: 영역의 70% − 좌우 15px → 1024창 691px · 1400창 975px · **1440창 이상 980px(최대)** / 360px 폰 331px |
| 페이지 제목 구조 | 상품명 `<h1>`, 탭 제목 `<h3>`(숨김) | **`<h1>` 없음**, 게시판 이름 `<h2>`(「프로모션」), 글 제목 `<h3>` |
| h3 숨김 | 걸림 | 걸리지 않음 (숨김 선택자 `.item_goods_sec` 밖) |
| 본문에 거는 스킨 CSS | 7-2-1 표 | `.seem_cont{line-height:1.8;font-size:16px}`, `.seem_cont>div>div{text-align:left}`, `.seem_cont img{max-width:100% !important}`, 모바일 `.seem_cont img{width:100%;display:block}` |

- 7-2 방식 시험 마크업(`<style>` + `.dp-x.dp-x *` 초기화 + cqw 배율)을 본문에 끼워 계산값을 보니 그대로 동작한다:
  40px 제목 → 1400창 45.4px(= 40 × 975/860), 360px 폰 15.4px. `<h3>`·`<p role="heading">` 숨김 없음, 기본색 바뀐 글자 없음
- 위 결과는 화면에서 계산만 해 본 것이고, **실제로 저장하면 `<style>` 이 지워진다** (아래 저장 시험)
- 기존 이벤트 글 방식(참고): 960px PNG 띠를 `<a href>` 로 감싸 쌓기만 함 (5장 중 3장이 기획전·목록 링크). 글자·`alt`·`width`·`height` 없음

**저장 시험 결과 (2026-11-30, 아이티켓 관리자에서 비밀글·test 게시판(회원등급 「영업사원」 전용)에 등록해 화면 소스와 원본 비교)**

| 넣은 것 | 저장 뒤 |
|---|---|
| `<style>…</style>` | **태그가 지워지고 안의 CSS 가 본문 글자로 보인다**. 그 글자 속 URL(`@import url(…)`·`@font-face src`)에는 자동 링크 `<a href>` 까지 걸린다 → class 로 건 모양이 전부 풀려 마크업이 다 깨진다 |
| `class`·`id`·`role`·`aria-*`·`<h2>`·`<section>`·`loading` | 남는다 |
| 요소의 `style="…"` | **남는다**: `--u` 같은 사용자 속성, `calc(N * var(--u))`, `100cqw`, `container-type`, `url('…')`, `!important`, `background-clip:text`, `text-shadow`, `transform` 모두 그대로. 자동 링크도 안 걸림 |
| 태그 사이 들여쓰기(연속 공백) | 화면에 보여 줄 때 「`&nbsp;` + 공백」으로 바뀌어 실제 글자가 된다 → flex 줄에서는 빈칸이 칸 하나가 되어 글자가 28px씩 밀리고, 블록 사이엔 한 줄(19px)씩 벌어진다 |

- 지우는 곳은 **저장을 받는 서버**다. 에디터(SmartEditor) 단계에서는 `<style>` 이 남아 있고(저장하지 않고 에디터가 넘기는 값만 꺼내 확인), 고도몰 글쓰기 화면 스크립트에도 태그를 지우는 코드가 없다. 같은 에디터를 쓰는 상품 상세(7-2-1)는 `<style>` 이 남는다 → 게시판 저장 경로에만 있는 필터
- 게시판 설정 「허용 태그」는 `iframe`·`embed` 두 개만 고를 수 있어 **설정으로는 못 푼다**
- 아이티켓 게시판 페이지 스킨이 **Pretendard 100~900 을 불러온다**(실측). `user-select:text` 로 되돌리는 규칙은 없다. `.seem_cont img{max-width:100% !important}` 가 있고, 모바일 `img{width:100%;display:block}` 은 `!important` 가 아니다. 다른 쇼핑몰(온코어 등) 게시판 스킨은 미확인

**게시판용으로 만들 때 (확정 2026-11-30 — 인라인 방식)**
0. **`<style>` 을 쓰지 않는다. 모양은 전부 요소의 `style` 속성(인라인)으로** 넣는다. Pagefy 는 7-2 방식(접두사 class + 공통 CSS)으로 만든 뒤, 공통 CSS 를 요소마다 인라인으로 옮겨 낸다 (`src/lib/boardInline.ts`). 구체적으로:
   - 최상위: 글꼴 `'Pretendard',대체 글꼴` · 기본값(줄 간격 1.2 등) · 폭·배율 `--u:min(최대폭/PSD폭 px, calc(100vw / PSD폭));container-type:inline-size;width:100%;max-width:…;margin:0 auto` · 글자 선택 막기(7-6, `user-select:none!important` — 최상위 한 번이면 자식에게 적용)
   - 최상위 바로 아래 자식: `--u:calc(100cqw / PSD폭)` (7-5 비율 축소 — `@supports` 를 못 쓰므로 cqw 를 바로 쓴다)
   - **`var(--u)` 에는 기본값을 붙인다**: `calc(40 * var(--u,0.98px))` (기본값 = 최대폭/PSD폭 px, PC 에서 보이는 크기). 저장 서버가 나중에 사용자 속성(`--u`)만 지우게 바뀌어도 크기가 한꺼번에 무효가 되지 않게 (2026-11-30 안전 장치 — 지금은 `--u` 가 남는 것을 실측함)
   - 알려진 한계: cqw 를 모르는 브라우저(iOS 15·Chrome 104 이하)는 자식의 `--u` 가 무효 값이 되어 크기가 풀린다. `@supports` 를 인라인에 못 써서 막을 수 없다
   - 글자 태그(`p`·`h2`…): `margin:0;padding:0;border:0;font:inherit;color:inherit;letter-spacing:inherit;text-transform:inherit` 뒤에 그 글자의 값 / `div`·`section`: `box-sizing:border-box` / 줄 안 칸: `flex:none;white-space:nowrap`
   - `img`: 스킨의 `max-width:100% !important` 를 이기도록 `max-width:none!important`
   - 원래 인라인 값은 맨 뒤에 둬서 그대로 이긴다. class 는 남겨 둔다(지워지지 않고, 점검이 쓴다)
1. **태그 사이 공백은 한 칸으로** (줄바꿈·들여쓰기 없이). 한 칸은 바뀌지 않고, 공백만 든 글자 조각이라 화면에 영향이 없다
2. **글꼴은 쇼핑몰이 불러오는 Pretendard 만 쓴다**. 폰트 고정 조각(5절 9항 `@font-face`)·`@import`·`::selection` 은 인라인으로 옮길 수 없어 빠진다. Pretendard 가 아닌 웹폰트(프리젠테이션·강원교육튼튼 등) 글자는 **이미지로 남긴다**(제목이면 `<h2><img alt>`)
3. 7-2 · 7-2-1 규칙을 따르되 **기준 최대 폭은 860 대신 980**. PSD 가 980 보다 좁으면(예: 960) 최대 폭 = PSD 폭
4. 제목 단계는 미정 ― 페이지에 `<h1>` 이 없고 글 제목이 `<h3>` 이다. 페이지 제목 구조는 스킨 문제로 따로 고치고, 그 전까지 본문은 7-2-1 1항(`<h2>` + `<p role="heading">`)을 그대로 쓴다
5. **링크**: 이벤트 글은 띠·버튼마다 링크가 핵심이다 → 섹션·띠 단위 `<a href>`(같은 사이트는 `target="_self"`). Pagefy 에 링크 입력 기능이 생기기 전에는 담당자가 손으로 감싼다
6. 확인 (2026-11-30, HUAWEI 프로모션 PSD): 같은 결과를 `<style>` 판과 인라인 판으로 만들어 PC 975px·폰 360px 에서 글자·이미지 48개 위치·크기가 0px 차이, test 게시판(sno=4)에 실제로 저장한 화면도 높이·위치가 같음. 복사 구간 크기는 25KB → 19KB (폰트 조각이 빠져서)
7. 이미지 폴더는 6-1 규칙대로 `/data/post/<채널>/<게시판>/<연도>/<슬러그>/` (예: `/data/post/itket/event/2026/<슬러그>/`. 기존 `/data/img/뉴스레터/…` 는 쓰지 않는다). Pagefy 「올릴 곳: 게시판」 + 게시판 고르기로 정해진다

### 7-6. 글자 선택 막기 (사용자 지시 2026-11-20) ― [상세]·[게시판]

(고도몰 게시판 글(7-2-2)은 `<style>` 을 못 쓰므로 최상위 요소 인라인 style 에 `user-select:none!important` 등을 넣는다 — 자식에게 그대로 적용된다. `::selection`·`*::before` 는 인라인으로 못 옮겨 빠진다. 2026-11-30)

1. **상세 영역 안 모든 요소의 글자 선택을 막는다 (예외 없음)**:
   ```css
   .dp-x:not(#dp-x1):not(#dp-x2), .dp-x:not(#dp-x1):not(#dp-x2) *,
   .dp-x:not(#dp-x1):not(#dp-x2) *::before, .dp-x:not(#dp-x1):not(#dp-x2) *::after{
     -webkit-user-select:none!important;-moz-user-select:none!important;-ms-user-select:none!important;
     user-select:none!important;-webkit-touch-callout:none!important}
   .dp-x:not(#dp-x1):not(#dp-x2)::selection, .dp-x:not(#dp-x1):not(#dp-x2) *::selection{background:transparent!important}
   .dp-x:not(#dp-x1):not(#dp-x2) img{-webkit-user-drag:none!important}
   ```
   - `<img>` 에는 `draggable="false"` 도 넣는다 (Firefox 는 `-webkit-user-drag` 를 모름)
   - `!important` + `:not(#없는아이디)` 두 번 = ID 두 개 수준 우선순위 → 스킨이 `#아이디 *{user-select:text!important}` 로 덮어도 진다
     (2026-11-20 아이티켓·온코어 실페이지에 그런 규칙을 일부러 넣고 시험 → 선택 가능 요소 0)
   - (처음에 두었던 "모델명·사양만 선택 허용" 예외는 사용자 지시로 폐기)
2. **범위는 상세 영역(`.dp-x`) 안만.** `body`·`*` 처럼 페이지 전체에 걸지 않는다 → 상품 옵션·수량 입력칸, 후기·문의 작성란까지 막혀 쇼핑몰이 고장 남
3. **한계 (보안 기능 아님, CSS 로 못 막음)**: 소스 보기·개발자 도구·읽기 모드·인쇄/PDF·번역·찾기(Ctrl+F)·화면 캡처/OCR(라이브 텍스트·Lens)·
   안드로이드 이미지 길게 눌러 저장. iOS Safari 에서 바깥부터 드래그한 뒤 복사하면 들어갈 수 있다는 보고가 있음(실기기 미검증). 일반 사용자의 드래그·길게 누르기를 막는 정도
4. 검색 최적화 영향 없음: 글자는 HTML 에 그대로 있어 검색엔진·AI 는 똑같이 읽는다 (숨긴 글자 아님)
5. 확인: 실제 쇼핑몰 페이지에서 상세 영역 모든 요소의 계산값이 `none`, 글자 요소마다 드래그·더블클릭 → 선택 0, 전체 선택에 상세 글자 미포함
   (PC Chromium·WebKit, iPhone·Android 엔진)
