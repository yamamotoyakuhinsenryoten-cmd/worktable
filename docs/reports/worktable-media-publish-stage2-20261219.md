# 実装報告: Worktable の第2段（下書き、slug、GitHub への登録）

## 1. 対象
- ブランチ: `feature/worktable-media-publish-stage2`（`origin/main` = 40a4997（PR #16 のマージ）との差分、HEAD = 9e4f61f。コミット16件）
- 要件定義書: `docs/requirements/worktable-media-publish-stage2.md`（ステータス: 確定、決定日 2026-12-18）
- STケース: `docs/systemtest/worktable-media-publish-stage2-st.xlsx`（54件。結果は画面テストの3回目で書き戻し済み）
- 推測のメモ: `docs/reports/worktable-media-publish-stage2-assumptions.md`
- アプリのコードの最後の変更は 174ad78（2周目の直し）。行番号は HEAD 時点。

## 2. 要件の照合表

判定の意味: 実装済み＝コードがあり、AC を ST か単体テストで確かめた。一部＝コードはあるが、AC の一部が未確認（人の ST が残る、ST の結果が空欄）。未実装＝コードがない。確認できず＝この PC では判定できない。
「確認」は要件定義書の確認方法による（自動＝単体テスト、手動＝画面・コマンド・GitHub や Vercel の画面）。

| 要件ID | AC | 確認 | 判定 | 根拠 |
|---|---|---|---|---|
| R-20 | AC-20 | 手動 | 実装済み | `lib/media-store.ts:364-369`（登録履歴（`log_registrations`）の `media_ids`・`pending_media_ids` にあれば 409）。ST-01、ST-02 合格 |
| R-21 | AC-21 | 手動 | 実装済み | `lib/log-store.ts:163-180`（下書き（`log_drafts`）を「登録」のときだけ保存）、`app/page.tsx:1165-1176`。ST-03 合格 |
| R-22 | AC-22 | 手動 | 実装済み | `app/page.tsx:1098-1110`（下書きを開く）、`app/page.tsx:1113-1134`（AIで作り直す。slug と選択を残す）。ST-04、ST-05 合格 |
| R-23 | AC-23 | 手動 | 実装済み | `app/api/log/route.ts:75`、`:110-114`（焙煎は baisen）、`lib/log-prompts.ts`（`seriesRule`）。ST-06、ST-07 合格。AI が提案を入れないことがある（約4〜5%）のは既知の課題（本人の決定。8章） |
| R-24 | AC-24 | 自動 | 実装済み | `lib/log-series.ts:67-73`。`tests/log-series.test.mjs:31`「AC-24: next number is max+1 across all log types, even with gaps」ほか2件、`e2e/unit/stage2-series.test.mjs`。ST-08 合格 |
| R-25 | AC-25 | 手動 | 実装済み | `lib/log-series.ts:85-114`、`app/components/log-draft.tsx:25-150`。`tests/log-series.test.mjs:46`、`:53`。ST-09、ST-10 合格 |
| R-26 | AC-26 | 自動または手動 | 実装済み | `app/api/log/route.ts:28-35`、`:113`（登録先ブランチを読めなければ提案なし）。ST-11 合格（`/api/log` だけを GitHub のトークンが無効なサーバー（3104）に送り、未選択の一覧から選んで登録） |
| R-27 | AC-27 | 手動 | 実装済み | `lib/log-store.ts:183-189`、`app/api/sessions/[id]/route.ts:44`、`lib/log-registration.ts:104-106`、`app/page.tsx:1009`。`tests/log-registration.test.mjs:101`。ST-12 合格 |
| R-28 | AC-28 | 手動 | 実装済み | `lib/log-draft-ui.ts:12-14`、`app/components/log-draft.tsx:152-`。`tests/log-draft-ui.test.mjs:5`。ST-13 合格 |
| R-29 | AC-29 | 手動 | 実装済み | `tests/log-article.test.mjs:31`「R-29: an article without media has an empty media array」。ST-14 合格 |
| R-30 | AC-30 | 手動 | 一部 | `lib/log-registration.ts:100`、`lib/log-article.ts:30`、`:43`。`tests/log-article.test.mjs:17`。ST-15 は手順1・2だけ確認（空欄）。手順3（サイトのプレビューで表示）は人 |
| R-31 | AC-31 | 手動 | 実装済み | `app/api/add-log-media/route.ts`、`lib/log-media/*` を削除。ST-16 合格 |
| R-32 | AC-32 | 手動 | 実装済み | `lib/log-article.ts:177`（上書きの確認）。ST-17 合格 |
| R-33 | AC-33 | 手動 | 実装済み | `lib/log-article.ts:178`。`tests/log-article.test.mjs:67`、`:72`、`:77`、`tests/log-registration.test.mjs:176`。ST-18、ST-19 合格（手直しは GitHub の画面ではなく API のコミットで代用） |
| R-34 | AC-34 | 手動 | 実装済み | `lib/log-article.ts:179-188`。`tests/log-article.test.mjs:82`、`:87`、`:93`、`:99`。ST-20、ST-21 合格 |
| R-35 | AC-35 | 手動 | 一部 | `app/page.tsx:1582`、`:1598`（`md:block`）。ローカル版の ST-22、ST-23 合格。本番の作り（ST-24）と iPhone 16（ST-25）は人 |
| R-36 | AC-36 | 手動 | 実装済み | `app/page.tsx:1165-1176`（登録の前に保存）。ST-26 合格 |
| R-37 | - | - | 欠番 | 元の要件で非機能要件へ移した（この要件定義の対象外） |
| R-38 | AC-45 | 手動 | 実装済み | `app/page.tsx:1137-1147`、`lib/log-draft-ui.ts:17-33`。`tests/log-draft-ui.test.mjs:14`、`:32`。ST-27、ST-28 合格（ST-28 の手順3は R-38 に合わせて直した） |
| R-39 | AC-46 | 手動＋コマンド | 実装済み | `app/api/log/route.ts:71-73`（AI を呼ばずに空の下書き）。ST-29 合格（OpenAI の鍵が無効なサーバー（3103）でも 200 で空の下書きが返る） |
| R-40 | AC-47 | 手動 | 実装済み | `app/page.tsx:1166-1172`（保存に失敗したら登録しない）。ST-30 合格 |
| R-41 | - | - | 欠番 | 第1段で実装済み |
| R-42 | AC-51 | 手動＋コマンド | 実装済み | `lib/log-registration.ts:112-125`（仕上げ）、`:154-166`。`tests/log-registration.test.mjs:249`「ST-32/AC-51: a failure saving the planned media shows a message, leaves branch and registration as before, and a later press registers」、`:267`「ST-33/AC-51: while the registration is pending after a finish failure, the slug and log type cannot change」、`:107`、`:123`、`:188`、`:217`。`e2e/specs-stage2/f-db.spec.mjs:31`（途中の登録で削除・PATCH・PUT が 409）。ST-31、ST-32、ST-33 合格 |
| R-43 | AC-52 | 手動＋自動 | 実装済み | `lib/log-registration.ts:107-108`、`lib/log-store.ts:52-55`、`migrations/008_create_log_drafts_and_registrations.sql:27`。`tests/log-registration.test.mjs:84`、`:93`。ST-34、ST-35、ST-36 合格 |
| R-44〜R-47 | - | - | 欠番 | 第1段で実装済み |
| R-48 | AC-61 | 手動＋コマンド | 一部 | `lib/site-repo.ts:127-154`。`tests/log-registration.test.mjs:63`、`tests/site-repo.test.mjs:52`。ローカル版の ST-39 合格。本番の作り（ST-40）は人 |
| R-49 | AC-62 | 自動 | 実装済み | `lib/log-registration.ts:136-153`、`lib/site-repo.ts:149`。`tests/log-registration.test.mjs:141`、`:154`、`:166`、`e2e/unit/stage2-registration.test.mjs`。ST-41、ST-42、ST-43 合格 |
| R-50 | AC-50 | 手動 | 実装済み | `lib/log-registration.ts:127-129`、`app/page.tsx:1187-1191`。`tests/log-registration.test.mjs:75`。ST-38 合格 |
| NF-12 | AC-63 | コマンドと手動 | 一部 | `lib/site-repo.ts:8-19`、`:94-99`（エラー文にトークンを入れない）。`tests/site-repo.test.mjs:72`。ST-44 は手順1・2だけ確認（空欄）。トークンの権限（GitHub の画面）は人 |
| NF-13 | AC-64 | 手動＋コマンド（本番） | 確認できず | コードに認証はなく Vercel の保護に頼る。本番に対する確認（ST-45）は人 |
| NF-14 | AC-65 | 手動 | 一部 | `app/api/register-log/route.ts:44-50`（`githubStatus`、`dbCode` を足した）、`app/api/sessions/[id]/draft/route.ts:63`、`app/api/log-series/route.ts:38`、`lib/log-registration.ts:65-68`。`tests/log-registration.test.mjs:235`。ST-46 は3つ（下書きの保存、slug の候補、コミット）だけ確認（空欄）。登録履歴の保存の失敗のログは画面から起こせず未確認 |
| NF-15 | AC-66 | 手動 | 実装済み | `lib/log-article.ts:173-188`（登録履歴がなければ上書きの確認だけ）。`tests/log-article.test.mjs:67`。ST-47 合格 |
| NF-16 | AC-67 | 手動（本番） | 確認できず | migration 008 は表の追加と権限だけ（`migrations/008_create_log_drafts_and_registrations.sql:5-31`）。本番を古い版のままにした確認（ST-48）は人 |
| NF-17 | AC-68 | 手動＋コマンド | 一部 | `lib/site-repo.ts:48-56`（空なら main を使わずエラー）。`tests/site-repo.test.mjs:21`。ST-49 は手順1・2だけ確認（空欄）。Vercel の本番の値（手順3）は人 |
| NF-18 | AC-69 | - | 欠番 | R-43 に移した |
| 制約 | AC-42 | コマンド | 実装済み | `lib/log-registration.ts:179-190`。`tests/log-registration.test.mjs:63`。ST-37 合格 |
| 制約 | AC-71 | 自動 | 一部 | Instagram投稿の画像の選び方は変えていない。`tests/instagram.test.mjs:51`、`e2e/unit/stage2-instagram.test.mjs`。ST-52 は空欄（画像0枚で断る文言は実際の投稿の API を呼ばないため未確認） |
| 制約 | AC-72 | 手動 | 実装済み | `app/page.tsx:1520`（`lg:flex`）。ST-53、ST-54 合格 |
| 非対象 | AC-70 | 手動 | 一部 | ST-50（PC）合格。iPhone 16 の実機（ST-51）は人 |

## 3. 機械チェックの結果（アプリのコミット 174ad78 の時点）
| チェック | 結果 |
|---|---|
| `npm run design:check`（`--done worktable-media-publish-stage2` を含む） | 一致。予定の印は残っていない |
| `npm run design:build` | 通った |
| `npx tsc --noEmit` | 通った |
| `npm run lint` | エラー0。警告はテストのファイル（`e2e/specs-stage2`・`e2e/unit`）だけ |
| `npm test` | 271件すべて成功 |
| `npm run build` | 通った |
| `git diff --check` | 問題なし |
| DB | migration 008 は本人が Neon で所有者として当てた。`worktable_app` の権限は SELECT/INSERT/UPDATE/DELETE だけで CREATE なし。`npm run design:schema` で取り直し、`tables.yaml` を合わせた（1周目） |
| データの確かめ | 登録先ブランチの記事167件に、数字で始まる slug も、ハイフンを除くと同じになる組もない（#7、N-3 のため） |

## 4. 未確定事項の結果
- 要件定義書の未確定事項は「なし」。U-01〜U-03 は 2026-12-18 にすべて推奨で決まり、実装もそのとおり（U-01: `lib/log-registration.ts:139-143`、U-03: `lib/log-series.ts:111-114`、U-02: ST はローカル版とプレビューのデプロイで行う形。プレビューは未実施＝8章）。
- 方式設計の未決事項: open-12（本番から GitHub にコミット）と open-04（登録履歴の slug の一意の制約）は決定として書いた。open-09 に `SITE_GITHUB_TOKEN` も対象になることを足した。open-01、open-11 は対象外のまま残る。
- 実装と ST から出た判断事項は、2周目で本人が決めた（6章、7章）。残りは N-3 の扱い（本人の確認待ち）と ST-04 の確かめ方。

## 5. 推測で決めたこと

### 5.1 自己申告（assumptions.md の A-01〜A-20）
| # | 決めたこと（要点） | 確かめる ST | レビュー・2周目での扱い |
|---|---|---|---|
| A-01 | 「ログを生成」ではセッション（`sessions`）の slug とログ種別を保存せず、「登録」のときだけ保存する | ST-28 | 中4 の原因に関係（7c0d8ad で直した） |
| A-02 | 登録先ブランチ（`SITE_GITHUB_BRANCH`）が空なら main を使わずエラー | ST-49 | 指摘なし |
| A-03 | 系統の候補は同じカテゴリを先に、その中は系統名の昇順。系統のカテゴリは番号の最も大きい記事のもの | ST-09 | 指摘なし |
| A-04 | 新しい系統として入れた名前が別のログ種別にあれば、既存の系統として次の番号 | ST-10 | 指摘なし |
| A-05 | 記事の media の src は `/media/<UUID>.<拡張子>`（ドメインなし） | ST-37 | 指摘なし |
| A-06 | media の置き換え・空にする確認は、今の media が空でないときだけ | ST-20、ST-21 | 指摘なし |
| A-07 | 登録の前の確認は1つの確認の画面にまとめる | ST-17〜ST-21 | 指摘なし |
| A-08 | 押し直しで仕上げたとき、`commit_sha` はそのときの登録先ブランチの先頭 | ST-33 | 指摘なし |
| A-09 | 中身が同じでも登録し直すとコミットを作る | なし | 指摘なし |
| A-10 | 系統の提案は記事の下書きと同じ AI の呼び出し（JSON の `series`） | ST-06 | 提案が入らないことがある。本人が既知の課題と決めた |
| A-11 | `POST /api/log` は既存の系統名のために登録先ブランチを読み、読めなければ提案なし | ST-06、ST-11 | 指摘なし |
| A-12 | テキストがないときの空の下書きのカテゴリは、ログ種別の最初のカテゴリ | ST-29 | 指摘なし |
| A-13 | 下書き画面の「閉じる」をなくし、閉じるのは「キャンセル」だけ | ST-27 | 指摘なし |
| A-14 | 「ログを生成」「下書きを開く」は下書きの有無を読み終えるまで押せない | ST-04 | 軽8 の原因。2周目で「もう一度読む」を足した（下記） |
| A-15 | 「AIで作り直す」は下書き画面で今選んでいるログ種別で作る | ST-05 | 指摘なし |
| A-16 | 登録先ブランチの記事ファイルは GraphQL で1回で読む。文字でないファイルは数えない | ST-08 | 大きなファイルの扱いは確認できず |
| A-17 | `INSTAGRAM_ACCESS_TOKEN` を設計書のアプリの環境変数から外す | なし | 指摘なし |
| A-18 | 下書きの保存では、選んだ画像・動画がそのセッションの ready のものかを確かめる | ST-03 | ready でないものが一覧に出るかは確認できず |
| A-19 | 画像・動画の削除の制限は、登録とロックを取り合わない | なし | 指摘なし |
| A-20 | `lib/log-registration.ts` の `.ts` 付きの import に `@ts-expect-error`（型を確かめられない） | なし | 指摘なし |

### 5.2 2周目で足した挙動（推測ではなく、本人が決めた直し。174ad78）
| 挙動 | 場所 | 自己申告との関係 |
|---|---|---|
| 系統名と slug は英小文字で始める（記事の export 名が数字で始まらないため。#7） | `lib/log-series.ts:49-51`、`lib/log-schema.ts:86`。`tests/log-series.test.mjs:60`、`:85` | 当たる項目なし（要件の R-24「系統名-3桁の番号」を狭めた）。用語一覧の「系統」に書いた |
| 下書きの有無を読めないとき「下書きを読めませんでした」と「もう一度読む」を出す（PC 幅だけ。#8） | `app/page.tsx:156`、`:987-1000`、`:1585-1592` | A-14 の副作用への対処。画面一覧のメイン画面に書いた |
| 「登録」の二重押しを `useRef` でも止める（#5） | `app/page.tsx:144`、`:1151-1157`、`:1206` | 当たる項目なし。A-19 と同じく同時の操作の扱い。別のタブからの同時の登録（サーバー側）は既知の課題のまま |
| サーバーのログに GitHub の HTTP 状態（`githubStatus`）と DB のエラーの番号（`dbCode`、SQLSTATE）を足す（#9） | `lib/log-registration.ts:40-68`、`app/api/register-log/route.ts:44-50`、`app/api/sessions/[id]/draft/route.ts:32`、`:63` | 当たる項目なし（NF-14 の「理由」を満たす直し） |
| 記事ファイルの media を探すとき、ブロックコメントを飛ばす（N-2） | `lib/log-article.ts:82-84`。`tests/log-article.test.mjs:121` | 当たる項目なし（中1 の直しの続き） |

### 5.3 要件に書かれていない挙動で、自己申告に漏れていたもの
レビューが見つけたもの（すべて ★漏れ）:

| 挙動 | 場所 |
|---|---|
| ★漏れ 画面の確認のやり取りは3回まで（越えると「確認が続いたため、登録を止めました」） | `app/page.tsx:1180`、`:1200` |
| ★漏れ コミットの文は「logs: <slug> を登録（Worktable）」 | `lib/log-registration.ts:170-172` |
| ★漏れ GitHub API は1回30秒で時間切れ | `lib/site-repo.ts:84` |
| ★漏れ サイトのリポジトリの持ち主と名前はコードに固定（環境変数にしない） | `lib/site-repo.ts:2` |
| ★漏れ 仕上げの判定は「途中の行があり、ブランチの記事が書く予定の中身と同じ」 | `lib/log-registration.ts:114` |
| ★漏れ 系統の候補の読み込みに失敗したとき、前に読んだ候補を表示したまま選べる | `app/components/log-draft.tsx` |
| ★漏れ 画面上部で手入力した slug の「既存の系統」の表示は、候補の系統名で始まるかだけで決める | `app/components/log-draft.tsx:108` |
| ★漏れ GraphQL のエラーは「HTTP 502」と出す。`index.ts` がなければ登録も候補も失敗 | `lib/site-repo.ts:115`、`:122` |
| ★漏れ slug とログ種別の固定は途中（pending）でもかかる | `lib/log-store.ts:183-189`（R-42 の「変えられないまま」と合うが、明記はない） |
| ★漏れ 「AIで作り直す」は slug が空のときだけ提案を新しくする | `app/page.tsx:1128` |
| ★漏れ 第2段より前の記事を別のログ種別で登録したときの重複（work/aroha-003 があるのに experience/aroha-003）は見つけない | `lib/log-registration.ts:107-108`（登録履歴だけを見る。NF-15 の範囲） |
| ★漏れ（7c0d8ad で足した）ブランチを進める呼び出しの応答が分からないときは、登録履歴を途中のまま残す | `lib/log-registration.ts:155-158`、`lib/site-repo.ts:88`、`:151` |
| ★漏れ（7c0d8ad で足した）仕上げた後、今回の下書きが違えば続けて普通の登録に進む（「前回の登録を仕上げました」は画面に出ない） | `lib/log-registration.ts:121-125` |

報告書の作成で見つけたもの:

| 挙動 | 場所 |
|---|---|
| ★漏れ AI の系統の提案は、系統名の形（2周目からは英小文字で始まることも）に合わなければ捨てる。登録先ブランチを読めなかったときも、AI が返した提案を捨てる | `app/api/log/route.ts:113` |

## 6. コードレビューの指摘と扱い
1回目（差分 origin/main...0f83c1f）: 重大0、中4、軽6。2回目（7c0d8ad だけ）: 中4件とも直っている、軽2（N-1、N-2）。3回目（174ad78 だけ）: 軽5件とも直っている、新しい不具合なし、軽2（N-3、N-4）。

| # | 重大度 | 指摘（要点） | 扱い |
|---|---|---|---|
| 中1 | 中 | 記事の文章に「media: [」があると、壊れた記事ファイルをコミットする（`lib/log-article.ts` の `findMediaArray`） | 直した（7c0d8ad）。`tests/log-article.test.mjs:104`、`:115` |
| 中2 | 中 | ブランチを進める呼び出しの時間切れ・接続断・5xx で、コミットされたのに登録履歴を戻す（R-42、R-20、R-43） | 直した（7c0d8ad）。途中のまま残す。`tests/log-registration.test.mjs:188`、`:209` |
| 中3 | 中 | 仕上げに失敗した後に下書きを直して押し直すと、直した分が載らないのに成功と出る（R-42、R-32） | 直した（7c0d8ad）。仕上げの後、違えば続けて登録。`tests/log-registration.test.mjs:217` |
| 中4 | 中 | AI の提案で slug が自動で選ばれると、未変更のキャンセルでも確認が出る（R-38、AC-45） | 直した（7c0d8ad）。`tests/log-draft-ui.test.mjs:32` |
| 軽5 | 軽 | 同じセッションで登録が2つ同時に走ると、戻し処理がもう片方の登録履歴を消しうる | 本人が決めた: 画面の二重押し止めだけ直した（174ad78）。別のタブからの同時の登録（`restore` を絞る方）は既知の課題 |
| 軽6 | 軽 | slug の番号を登録のときに確かめ直さない。Worktable 以外で同じ番号の記事が入ると「上書き」の確認だけが出る | 本人が決めた: 既知の課題 |
| 軽7 | 軽 | 数字で始まる系統名（2024trip）で export 名が不正な TypeScript になる | 本人が決めた: 直した（174ad78。系統名と slug を英小文字で始める） |
| 軽8 | 軽 | 下書きの有無が読めないと「ログを生成」が押せないまま理由も出ない（A-14 の副作用） | 本人が決めた: 直した（174ad78。「もう一度読む」） |
| 軽9 | 軽 | サーバーのログで GitHub の HTTP 状態や DB の SQLSTATE が分からない場合がある（NF-14、AC-65） | 本人が決めた: 直した（174ad78。`githubStatus`、`dbCode`）。`tests/log-registration.test.mjs:235` |
| 軽10 | 軽 | 設計書が「保存済みの下書きから作る」と書いているが、コードは送られた下書きを使う | 直した（設計書の文言。7c0d8ad） |
| N-1 | 軽 | 初めての登録で応答が分からず、実はコミットされていなかった場合、登録履歴が途中で残り、slug とログ種別が固定されたまま（押し直せば登録できる） | 本人が決めた: 既知の課題 |
| N-2 | 軽 | `findMediaArray` は `/* … */` のコメントを飛ばさない | 本人が決めた: 直した（174ad78）。`tests/log-article.test.mjs:121` |
| N-3 | 軽 | 「a-b-001」と「ab-001」のように、ハイフンを除くと同じになる slug を両方登録すると、`index.ts` で export 名が重なりサイトのビルドが落ちる（#7 の残り。今の167件に該当なし） | 案: 既知の課題。本人の確認待ち |
| N-4 | 軽 | ST-33 の単体テストは、画像・動画の削除の断りと画面からの変更の断りを確かめない | 画面テストで解消（`e2e/specs-stage2/f-db.spec.mjs:31`。DELETE・PATCH・PUT が 409） |

レビューが確認できなかったこと: NF-13・AC-64（Vercel の保護）、AC-63 の後半（トークンの権限）、下書きの一覧に ready でない画像・動画が出るか、GraphQL の `Blob.text` の大きなファイルの扱い。

## 7. STの結果の検証の指摘
1回目の指摘（ST-06、ST-11、ST-28、ST-29、ST-31、ST-32、ST-33）は、2周目の直しと3回目の実行ですべて解消した（2回目の検証で確認）。実行の記録と xlsx は一致。174ad78 以降にアプリの変更はない。

2回目の検証の指摘（どれも判定は変えない）:

| ケース | 指摘 | 扱い |
|---|---|---|
| ST-06 | 提案が入らない割合の根拠が e2e の記録にない | 直した（9e4f61f）。備考に前の回数と「26回の呼び出しは e2e の外のスクリプト」を書き足した |
| ST-28 | 手順を直した理由の書き方 | 直した（9e4f61f）。「R-38 に合わせた」にした |
| ST-04 | AI を呼ばないことを、`/api/log` への通信がないことで確かめたまま（下書きを開く操作は `/api/log` を通らないので妥当） | 案: このままでよいか、本人が決める |
| run6 の備考 | 通し（run6）は deaf926 のコミットの前の作業ツリーで流した | 直した（9e4f61f）。「deaf926 の直前の作業ツリー（中身は同じ）」にした |
| ST-33 | 手順3・4のテスト名が備考にない | 直した（9e4f61f） |

## 8. 未実装・残課題と、人がやる ST

### 8.1 未実装・残課題
- 未実装の要件はない。
- 既知の課題（本人が決めた、または案）:
  - #6 slug の番号を登録のときに確かめ直さない
  - N-1 応答が分からず実はコミットされていなかった初回の登録で、slug とログ種別が固定されたまま残る（押し直せば登録できる）
  - N-3 ハイフンを除くと同じ export 名になる slug（案。本人の確認待ち）
  - #5 の残り: 別のタブからの同時の登録（サーバー側）
  - ST-06 AI が系統の提案を入れないことがある（約4〜5%）。そのときは未選択で開き、手で選べば登録できる
  - ST-46 登録履歴の保存の失敗のログは画面から起こせず未確認（`dbCode` を出す作りは単体テスト `tests/log-registration.test.mjs:235` で確認）
- 本人が決めること: N-3 の扱い、ST-04 の確かめ方（7章）。
- 失敗の起こし方（要件定義書の受け入れ条件で実装報告に書くとしたもの）:
  - GitHub のトークンを無効にする: 無効なトークンで動かしたサーバー（3104）に、その操作のリクエストだけを送る（ST-05、ST-11、ST-26、ST-31、ST-44、ST-46）。
  - OpenAI の鍵を無効にする: 鍵が無効なサーバー（3103）に送る（ST-05、ST-29）。
  - 下書きの保存の失敗: DB に接続できないサーバー（3105）に送る（ST-30、ST-46）。
  - 書く予定の画像・動画の保存の失敗、コミットの後の登録履歴の仕上げの失敗: アプリのコードを変えずに画面からは起こせないため、単体テスト（`tests/log-registration.test.mjs:249`、`:267`）の偽の DB で起こす。途中の登録の状態は、テスト用の SQL で登録履歴に `status='pending'` の行を作って確かめる（`e2e/specs-stage2/f-db.spec.mjs:31`）。
- 後片付け: テストで作ったセッション、下書き、登録履歴、画像・動画は台帳と一致するものだけ消し、DB に残っていない。テスト用のブランチ `test/worktable-stage2` は、人の ST（ST-15 の手順3、ST-24、ST-40）が終わるまで残し、終わったら消す。
- `docs/backlog.md`（やりたいことリスト）に、slug の系統名を日本語から英字にすることと、STケースの形式（xlsx をやめ、HTML などにする）を書いた（第2段の範囲外）。

### 8.2 人がやる ST
| ケース | AC | 内容 | 状態 |
|---|---|---|---|
| ST-15 手順3 | AC-30 | テスト用のブランチのサイトのプレビューで画像と動画が表示される | 未実施（手順1・2は自動で確認済み） |
| ST-24 | AC-35 | 本番の作り（Worktable のプレビューのデプロイ）で 767・768・1280px。先に Vercel で登録先ブランチがテスト用であることを確かめる | 未実施 |
| ST-25 | AC-35 | iPhone 16 の実機（縦持ち、393px）、本番で「ログを生成」「下書きを開く」が出ない | 未実施 |
| ST-40 | AC-61 | 本番の作りから登録すると、登録先ブランチにコミットができる | 未実施 |
| ST-44 手順3 | AC-63 | GitHub の画面で、トークンが mountain-book-dyeshop の中身の書き込みだけを許している | 未実施（手順1・2は自動で確認済み） |
| ST-45 | AC-64 | 未ログインのシークレットウィンドウと curl で、本番の画面と下書き・slug の候補・登録の API がログインを求め、コミットされない | 未実施 |
| ST-48 | AC-67 | DB の変更を当て、本番の Worktable が古い版のままで、送信と表示ができる | 未実施（migration 008 は当て済み） |
| ST-49 手順3 | AC-68 | Vercel の画面で、本番の Worktable の登録先ブランチが main | 未実施（手順1・2は自動で確認済み） |
| ST-51 | AC-70 | iPhone 16 の実機・本番で、「＋」から画像1つを添付して送り、拡大表示できる | 未実施 |

自動で一部だけ確かめて空欄のもの: ST-15、ST-44、ST-49（上の人の手順が残る）、ST-46（登録履歴の保存の失敗のログ）、ST-52（画像0枚の投稿を断る文言）。

### 8.3 画面テストの実行の要約（記録はこの PC の `e2e/test-results`、`e2e/.state` にだけある）
| 項目 | 値 |
|---|---|
| STケース（3回目の後） | 54件: 合格43、不合格0、空欄11（一部5: ST-15、44、46、49、52／人6: ST-24、25、40、45、48、51） |
| 通し（run6） | 2026-12-19 17:42（日本時間）開始、約12分。Playwright 47件すべて成功（`e2e/test-results/results-stage2-run6.json`）。テストは deaf926 の直前の作業ツリー（中身は deaf926 と同じ） |
| 流し直し（run7） | 2026-12-19 17:57（日本時間）、ST-28、ST-32、ST-33 の4件すべて成功（`e2e/test-results/results-stage2-run7.json`）。テストのコミット deaf926 |
| アプリのコミット | 174ad78（`next build` を `next start` で動かした）。174ad78 以降にアプリの変更なし |
| 書き戻し | 51d6123（結果）、9e4f61f（備考の直し） |
| ブラウザ | PC の Chrome 159.0.8154.59 |
| 登録先ブランチ | `test/worktable-stage2`。今回37件、累計115件、先頭 b1b1e0c。サイトの main と PC のサイトのリポジトリは 2e5b463 のまま |
| AI の提案の揺れ | 今回の通しでは出なかった |
| 前の実行 | 1回目はトークンに書き込みの権限がなく合格16。2回目（12-19 10:15、アプリ 7c0d8ad、テスト e69d580）は合格40（ST-06 は単独の流し直しで合格） |
| 後始末 | 台帳と一致するものだけ消し、DB にテストのものは残っていない |

## 9. 設計書の変更

### 9.1 変えた設計書（予定の印はすべて外した。`design:check --done` で確認）
| 設計書 | 変えたところ |
|---|---|
| テーブル（`tables.yaml`、`source/db-*.json`） | 下書き（`log_drafts`）と登録履歴（`log_registrations`）を current に。`design:schema` で取り直した索引を足した。セッション（`sessions`）の slug の説明 |
| API（`apis.yaml`） | ログを生成（`/api/log`）、登録（`/api/register-log`）、画像・動画を消す（`DELETE /api/media/[id]`）、セッションを直す（`PATCH /api/sessions/[id]`）を書き直した。下書きの読み書き（`/api/sessions/[id]/draft` の GET・PUT）、系統の候補（`/api/log-series`）を current に。メディアを追加（`/api/add-log-media`）を消した |
| 画面（`screens.yaml`） | メイン画面（`main`）、下書き（`log-draft`）、画像・動画の拡大表示の注記。2周目（174ad78）で、メイン画面に「下書きを読めませんでした」と「もう一度読む」（PC 幅だけ）を足した |
| IF（`interfaces.yaml`） | サイトの記事ファイル（`site-files`）を GitHub へのコミットに。`SITE_GITHUB_TOKEN`、`SITE_GITHUB_BRANCH` を足した。OpenAI に系統の提案。Google Drive（`google-drive`）を消した。Instagram から `INSTAGRAM_ACCESS_TOKEN` を外した |
| 用語一覧（`glossary.yaml`） | 登録、下書き、系統、登録履歴、slug、登録先ブランチ、メディアを追加、記事の media の意味を今の作りに。2周目（174ad78）で、系統に「英小文字で始まり、英小文字・数字・ハイフンだけ」を足した |
| 方式設計（`architecture.html`） | 構成図、本番とローカルの違い、データの置き場所、登録のシーケンス図、認証、登録の失敗、未決事項（open-04、open-12 の決定、open-09 の追記） |
| `docs/design/README.md` | 方式設計の書き方の文（「第2段で変わること」→予定の印で書く） |
| `tests/design-planned.test.mjs` | `--done` のテストを、予定が残っていない時期でも通る形にした |

### 9.2 PR #16 で本人に見せた設計から、実装中に変わったところ
| 設計書 | PR #16 の予定 | 実装後 | 理由 |
|---|---|---|---|
| ログを生成（`/api/log`） | 系統の提案を返す（読むものは OpenAI だけ） | 登録先ブランチの data/logs を読んで既存の系統名を AI に渡す（`reads: site-files`）。呼び出し元に下書き画面（AIで作り直す）を足した | A-11、A-15 |
| セッション（`sessions`）の slug、メイン画面の注記 | 「ログを生成」でセッションに slug・ログ種別を保存（今の作り）、キャンセルで生成前に戻す | 「ログを生成」はログを生成した印だけを保存し、slug とログ種別は「登録」で保存。「ログを生成」「下書きを開く」は下書きの有無を読み終えるまで押せず、読めなければ「もう一度読む」を出す | A-01、A-14、軽8（174ad78） |
| 登録（`/api/register-log`） | reads・writes に `log_drafts` が加わる | `log_drafts` は読み書きしない（画面が先に下書きを保存の API で保存し、同じ下書きを送る）。応答が分からないときは登録履歴を途中のまま残す動きと、仕上げた後に続けて登録する動きを足した | 軽10、中2、中3（7c0d8ad） |
| 方式設計「登録の失敗」 | 仕上げは押し直しで行う | 応答が分からないとき、仕上げた後に続けて登録するときの動きを足した | 中2、中3（7c0d8ad） |
| サイトの記事ファイル（`site-files`） | 登録先ブランチへのコミット | 読みは GraphQL でまとめて、書きは Git の API（tree・commit を作り、強制せずにブランチを進める）。`SITE_GITHUB_BRANCH` が空ならエラー | A-02、A-16 |
| 用語一覧の系統 | 英字の名前 | 英小文字で始まることを足した | 軽7（174ad78） |
| Instagram の IF | `INSTAGRAM_ACCESS_TOKEN` を残す | アプリの環境変数から外した（`scripts/init-instagram-token.ts` だけが読む） | A-17 |
| 下書き画面（`log-draft`） | ボタンは「登録」「キャンセル」「AIで作り直す」 | 上の「閉じる」もなくした | A-13 |
| テーブル | 列と制約の名前は予定 | DB から取り直した名前と索引に合わせ、「予定」の注記を消した | migration 008 を当てた後 |
