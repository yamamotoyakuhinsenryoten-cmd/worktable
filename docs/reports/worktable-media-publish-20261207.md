# 実装報告: Worktable に写真・動画を入れて、そのまま記事にする（第1段）

## 1. 対象
- ブランチ: `feature/worktable-media-publish`（main との差分、HEAD = 6c3c3d9）
- 要件定義書: `docs/requirements/worktable-media-publish.md`（ステータス: 確定、決定日 2026-12-06）
- STケース: `docs/systemtest/worktable-media-publish-st.xlsx`（結果欄は全件未記入）
- 範囲: 第1段（R-01〜R-03、R-05〜R-09、R-12〜R-19、R-41、R-44、NF-01〜NF-11。NF-09 の「登録の失敗」は第2段）
- 判定はコードを読んで行った。行番号は HEAD 時点。

## 2. 要件ごとの判定

| 要件ID | 判定 | 根拠 |
|---|---|---|
| R-01 | 実装済み | `app/page.tsx:1516-1537`（`accept="image/*,video/*"`・`multiple`・`capture` なしの入力と「＋」ボタン）。iPhone の選択画面は実機未確認 |
| R-02 | 実装済み | `app/page.tsx:439-473`（選ぶたびに積み足し、×で外す）、`app/components/media.tsx:45-76`。PC Chrome では HEIC や再生できない動画のサムネイルが「写真」「動画」の文字表示になる（`app/components/media.tsx:36-39`） |
| R-03 | 実装済み | `lib/media-store.ts:222-258`（同じ送信IDで投稿を1件だけ作り、本文も保存）、`migrations/007_add_message_media.sql:5-9`、`app/page.tsx:551-570`、`app/page.tsx:1538-1549`（本文なしでも添付があれば送信可） |
| R-04 | 欠番（非機能へ移動） | NF-01 へ移動 |
| R-05 | 実装済み | `lib/media-store.ts:226-230`（作業がなければ `log_type='work'`、slug 空で作成）、`app/page.tsx:504-508` |
| R-06 | 実装済み | `app/page.tsx:1528-1537`（「＋」に幅による非表示なし） |
| R-07 | 実装済み | `app/page.tsx:687`、`app/page.tsx:1542-1544`（「話す」では添付中は送信不可）、`app/page.tsx:1488-1490` |
| R-08 | 実装済み | `app/page.tsx:27-31`、`app/page.tsx:744`、`app/page.tsx:857`、`app/page.tsx:160-166`、`app/page.tsx:1427`（本文なしは TODO ボタンなし）、`app/api/chat/route.ts:448`、`app/api/log/route.ts:52`、`app/api/todos/draft/route.ts:21-22` |
| R-09 | 実装済み | `lib/image-convert.ts:4-5`、`lib/image-convert.ts:12-32`（HEIC 判定、2400px 以内・拡大なし・品質85）、`lib/media-store.ts:156-179`（元画像は非公開の仮置きに置き、変換後に削除） |
| R-10 | 欠番（非機能へ移動） | NF-03 へ移動 |
| R-11 | 欠番（非機能へ移動） | NF-02 へ移動 |
| R-12 | 実装済み | `lib/media-store.ts:226-230`、`lib/media-store.ts:133-135`（slug を使わない保存先名） |
| R-13 | 実装済み | `app/page.tsx:512-547`、`app/page.tsx:1483-1487`（「送信中：n／全体」） |
| R-14 | 実装済み | `app/page.tsx:551-585`（一部成功で本文を消し失敗分を残す、全部失敗で本文と添付を残す、再送は同じ投稿へ）、`app/components/media.tsx:66-73`、`lib/media-store.ts:224-243` |
| R-15 | 実装済み | `app/page.tsx:512-547`（1個ずつ保存、再開処理なし）、`lib/media-store.ts:79-101`（途中のものは後で削除） |
| R-16 | 実装済み | `app/page.tsx:450`（添付ごとに新しいID）、`app/page.tsx:1523-1525` |
| R-17 | 実装済み | `app/components/media.tsx:78-138`、`app/page.tsx:263`、`app/page.tsx:1347-1356`、`app/page.tsx:1426`、`app/page.tsx:1712-1727`、`app/api/sessions/[id]/messages/route.ts:31-41` |
| R-18 | 一部 | 確認つきの1個ずつの削除と保存先の削除は `app/page.tsx:587-615`、`lib/media-store.ts:281-313`。「下書きの選択から外れる」は下書きの選択（第2段）がまだないため未実装 |
| R-19 | 実装済み | `lib/media-store.ts:295-307`、`app/page.tsx:600-606` |
| R-41 | 実装済み | `lib/media-store.ts:286-293`（保存先の削除失敗で 502、一覧に残す）、`lib/r2.ts:90-93`（ないファイルの削除も成功）、`app/components/media.tsx:129` |
| R-44 | 実装済み | `migrations/007_add_message_media.sql:8-9`、`migrations/007_add_message_media.sql:15`、`lib/media-store.ts:121-129`、`lib/media-store.ts:223-243`、`app/page.tsx:553`（全部失敗時は同じ送信IDで再送） |
| R-37 | 欠番（非機能へ移動） | NF-04 へ移動 |
| R-20〜R-36、R-38〜R-40、R-42、R-43 | 第2段（範囲外） | 判定しない |
| NF-01 | 実装済み | `lib/media-limits.ts:3-5`、`lib/media-limits.ts:25-47`、`app/page.tsx:439-442`、`lib/media-store.ts:114-118`（サーバー側でも大きさを確認）、`lib/r2.ts:61-68`（署名に大きさを含める） |
| NF-02 | 実装済み | `lib/media-store.ts:132-135`（UUID、サムネイルは別の UUID） |
| NF-03 | 実装済み | 写真: `lib/image-convert.ts:26-39`（メタデータなしで書き出し）。動画: `lib/media-upload-client.ts:74-83`、`lib/media-upload-client.ts:109`、`lib/mp4-location.ts:220-252`、サーバーで再確認し不合格は削除して 422 `lib/media-store.ts:181-199` |
| NF-04 | 確認できず | コードに認証の仕組みはなく Vercel の設定に依存し、公開版での確認が未実施 |
| NF-05 | 実装済み | `lib/media-store.ts:47-63`（ログから鍵・URLを伏せる）、`lib/r2.ts:18-35`（鍵は環境変数、サーバーのみ）、各 API は固定の文言だけ返す。署名付きURLにはアクセスキーIDが含まれる（6章の注記） |
| NF-06 | 実装済み | `lib/media-store.ts:134`・`lib/media-store.ts:175-178`（写真の元は非公開の仮置き、変換後に削除）、`lib/media-upload-client.ts:109`（動画は位置情報を消してから送る）、`lib/media-store.ts:79-101`、`app/api/media/uploads/route.ts:23-24`、`app/api/cron/cleanup-media/route.ts:1-16`、`vercel.json:7-10` |
| NF-07 | 確認できず | 実機での確認そのものが要件で、未実施 |
| NF-08 | 実装済み | `app/components/media.tsx:85`（一覧はサムネイル）、`app/components/media.tsx:119-134`（本体は開いたときだけ）、`lib/image-convert.ts:34-39`、`lib/media-upload-client.ts:31-62`、`lib/media-store.ts:289`（サムネイルも削除） |
| NF-09 | 実装済み | 保存: 決まった文言で断る失敗も予期しない失敗も操作と理由つきで記録（`app/api/media/uploads/route.ts:36-43`、`app/api/media/uploads/[id]/complete/route.ts:36-43`、`lib/media-store.ts:170`）。ブラウザ側の失敗（位置情報の削除、R2 への PUT）は決まった値だけを送って記録（`lib/media-upload-client.ts:65-72`、`lib/media-upload-client.ts:80`、`lib/media-upload-client.ts:92-104`、`app/api/media/failures/route.ts:5-17`）。削除: `lib/media-store.ts:291`、`app/api/media/[id]/route.ts:18`。伏せ字は `lib/media-store.ts:47-63`。登録の失敗は第2段。残る小さな穴は6章 |
| NF-10 | 実装済み | `migrations/007_add_message_media.sql:1-36`（追加だけ）、`app/api/messages/route.ts` は変更なし |
| NF-11 | 実装済み | `package.json:6`、`package.json:8`（`-H 127.0.0.1`） |

## 3. 機械チェックの結果（HEAD = 6c3c3d9 時点）

| コマンド | 結果 |
|---|---|
| npx tsc --noEmit | 成功 |
| npm run lint | 成功 |
| npm test（node --test） | 70件すべて成功 |
| npm run build | 成功 |
| git diff --check | 問題なし |

いずれも成功したため、変更の退避による切り分けはしていない。

## 4. 未確定事項の結果
要件定義書の8章は「なし」。追加で決めた項目は次のとおり（実装報告で決める項目）。
- ST-20 の失敗のさせ方: 位置情報の目印を mdat の中に meta の箱の外で含む動画（`tests/mp4-location.test.mjs:138` の合成ファイルと同じ形）を送ると、ブラウザで「動画の位置情報を消せませんでした」となり保存されない。サーバー側は、位置情報を消していない動画を署名付きURLへ直接置いて complete を呼ぶと 422 になる。
- ST-69 のアップロードの入口: `POST /api/media/uploads`（JSON）。続く保存は `POST /api/media/uploads/{id}/complete`、削除は `DELETE /api/media/{id}`。
- ST-90 の「後で消す方式」: 送信途中で止まった分は DB に pending として残り、1時間を過ぎたものを次のアップロード開始時と毎日 18:30 UTC の cron（`/api/cron/cleanup-media`）で保存先のファイルごと消す。写真の元ファイルは公開しない仮置きバケットに置き、変換後すぐ消し、残ってもライフサイクルで1日後に消える。
- 改行: リポジトリの index は LF、作業ツリーは `core.autocrlf=true` により CRLF のファイルがある。差分は実際の変更行だけ。

## 5. 推測で足した処理と、その扱い

| 処理 | 場所 | 扱い |
|---|---|---|
| 本文20,000文字の上限、作業名200文字・空なら「新しい作業」 | `app/api/media/uploads/[id]/complete/route.ts:23-32` | 入力の防御として残す。本文だけの送信（`app/api/messages/route.ts`）には同じ上限がなく、扱いがそろっていない |
| 分割形式（moof）、moov 64MB 超、上位の udta/meta 16MB 超の動画は保存しない | `lib/mp4-location.ts:119-125`、`lib/mp4-location.ts:229-231` | 位置情報を確実に消せない形を失敗にする（NF-03 の「消せなければ保存しない」から導いた） |
| 位置情報の写しが再生に使う部分にある動画は消さずに失敗にする | `lib/mp4-location.ts:243-246` | 再生を壊さないため（NF-03 と制約「動画は変換しない」から導いた） |
| 動画のサムネイルが作れない・置けない場合も本体は保存する | `lib/media-upload-client.ts:126-127`、`lib/media-store.ts:197` | 一覧では「動画」の文字表示になる。要件にない妥協なので、困れば見直す |
| 削除済み・見つからない ID の削除を成功として返す | `lib/media-store.ts:282-284` | 再試行で二重に失敗しないため。残す |
| 添付の順番（0〜19）とサムネイルの大きさ（5,000,000バイト以下）の確認 | `lib/media-store.ts:116-118`、`app/api/media/uploads/route.ts:19` | 入力の防御として残す |
| HEIC の判定をファイル名から中身（ftyp の銘柄）に変更（送信の経路） | `lib/image-convert.ts:9-16` | iPhone から拡張子が変わって届く場合に備える。Drive の経路は従来どおりファイル名で判定（`lib/log-media/downloadLogMedia.ts:103-107`） |
| 送信で新しく作った作業は開いた直後に読み直さない | `app/page.tsx:268-272` | 画面の内容が最新のため。残す |
| ブラウザで起きた保存の失敗をログに送るエンドポイント `POST /api/media/failures` | `app/api/media/failures/route.ts:1-17`、`lib/media-upload-client.ts:65-72` | NF-09 を満たす手段として足した（要件に入口の追加はない）。受け取る値は stage・reason・kind の決まった値だけで本文・URL・ファイル名は受けない。認証は他の API と同じく Vercel のログイン頼みで、ログを書くだけなので残す |
| 古いアップロードの片づけ（開始時と cron） | `lib/media-store.ts:79-101`、`vercel.json:7-10` | NF-06 で「実装で決める」とされた方式。4章に記載 |

## 6. 未実装・残課題

### 要件の残り
- R-18: 下書きで選んだ写真の削除と選択からの除外は、第2段で下書きの選択を作るときに合わせて実装・確認する。
- NF-09: 6c3c3d9 で対応済み。残る小さな穴は、API の入口で弾く不正な入力（不正なID・大きさ、本文20,000文字超、`app/api/media/uploads/route.ts:13-21`、`app/api/media/uploads/[id]/complete/route.ts:17-26`）がログに残らないことと、自分の API に届かない通信断の失敗はブラウザからも報告できないこと（報告は届かなくても送信の結果を変えない作り）。通常の画面操作では起きにくいので判定には影響させていない。
- NF-05／AC-39: 署名付きURLの `X-Amz-Credential` に R2 のアクセスキーID（秘密鍵ではない）が含まれ、アップロード準備の応答でブラウザに渡る（ST-73 の再現後も変わらない）。直接アップロードでは避けられないため、AC-39 の「鍵」に含めるかを判定時に決める。
- HEIC の大きい写真: 48MP の HEIC は変換時のメモリが Vercel の上限（標準2GB）に近づく可能性がある。ST-78 で確認する。Vercel での変換時間は未計測（ローカルの数倍でも maxDuration 300秒に収まる見込み）。
- R2 の CORS: ブラウザから署名付きURLへの PUT に必要な公開版・ローカル版の両方の許可は、画面からの送信が未実施のため未確認（制約6章）。
- `tests/IMG_1847.HEIC` が未追跡のまま作業ツリーにある。位置情報を含む可能性があるので、コミットしない。

### 第1段の受け入れ条件

| AC | 区分 | 状態 | 備考 |
|---|---|---|---|
| AC-01 | 手動確認（実機） | 未了 | |
| AC-02 | 手動確認（実機・PC） | 未了 | |
| AC-03 | 手動確認 | 未了 | API の通しで、投稿1件・本文保存・2個目が同じ投稿に入ることは確認済み |
| AC-04 | 自動テスト | 済み | `tests/media-limits.test.mjs:8-31`（50MB・200MB ちょうど、20個） |
| AC-04 | 手動確認（PC） | 未了 | API で 50MB 超が 400 になることは確認済み |
| AC-05 | 手動確認（実機） | 未了 | API で作業なしの送信で作業と投稿が1つずつできることは確認済み |
| AC-06 | 手動確認（767px／768px） | 未了 | |
| AC-07 | 手動確認 | 未了 | |
| AC-08 | 手動確認（通信内容） | 未了 | 自動テストなし |
| AC-09 | 自動テスト | 済み | `tests/image-convert.test.mjs:13-51`（2400px、拡大なし、位置情報なし、HEIC 判定） |
| AC-09 | 手動確認（コマンド） | 済み | GPS つき 3600px JPEG と 800px PNG は API で確認済み。iPhone の HEIC 実ファイル（2.3MB、GPS あり）も HEIC と判定され、1800×2400 の JPEG・位置情報なし、サムネイル 360×480・位置情報なし。変換は約2.4〜2.5秒、メモリは1回で約230〜340MB 増（ローカル）。Vercel での時間と 48MP の HEIC は ST-78 で確認 |
| AC-10 | 自動テスト | 済み | `tests/mp4-location.test.mjs:40-142` |
| AC-10 | 手動確認（コマンド） | 一部済み | iPhone 16 の実動画で目印が残らず再生できることは確認済み。ffprobe・exiftool での確認と、ブラウザでの失敗表示（ST-20）は未了。サーバー側の 422 は確認済み |
| AC-11 | 手動確認（コマンド） | 済み | 本体とサムネイルが別の UUID であることを API の通しで確認 |
| AC-12 | 手動確認（実機） | 未了 | |
| AC-13 | 手動確認（実機） | 未了 | |
| AC-14 | 手動確認（開発者ツール） | 未了 | |
| AC-15 | 手動確認（PC・実機） | 未了 | |
| AC-16 | 手動確認 | 未了 | |
| AC-17 | 手動確認（実機・PC） | 未了 | |
| AC-18 | 手動確認＋コマンド | 一部済み | 削除で本体とサムネイルが保存先から消えることは API で確認済み。確認ダイアログとキャンセルは未了。下書きの部分は第2段 |
| AC-19 | 手動確認 | 一部済み | API で確認済み。画面は未了 |
| AC-37 | 手動確認＋コマンド（公開版） | 未了 | |
| AC-38 | 手動確認（767／768／1023px） | 未了 | |
| AC-39 | 手動確認＋コマンド | 一部済み | R2 の秘密鍵を誤った値にした再現で、PUT は 403、complete は 500、画面は「写真・動画の保存に失敗しました」。ログは operation/stage/reason のみで、誤った鍵・本物の鍵・アクセスキーID・署名付きURL・本文は出なかった。アップロード準備の応答に含まれるアクセスキーIDの扱いが未決のため合否は未了 |
| AC-40 | 手動確認（コマンド） | 未了 | 大きさが同じで再生できることは確認済み。ffprobe での形式・コーデック・解像度の比較は未了 |
| AC-43 | 手動確認（実機） | 未了 | |
| AC-44 | 手動確認＋コマンド（公開版・ローカル版） | 未了 | |
| AC-48 | 手動確認＋コマンド | 未了 | |
| AC-49 | 手動確認（コマンド） | 一部済み | 位置情報つき動画が 422 で保存先に残らないことは確認済み。送信中断後の片づけは未了 |
| AC-53 | 手動確認（失敗の再現） | 一部済み | 同じIDの再送で二重にならないことは API で確認済み。画面で応答だけを失わせる確認は未了 |
| AC-54 | 手動確認＋コマンド | 一部済み | サムネイル 480px・位置情報なし・削除で消えることは確認済み。通信内容（本体を読まないこと）は未了 |
| AC-55 | 手動確認（失敗の再現） | 一部済み | 本番ビルドで、ブラウザの失敗の報告、位置情報が残る動画の 422、50MB 超の 400 が操作と理由つきでログに残り、秘密鍵・アクセスキーID・DATABASE_URL・署名付きURL（X-Amz）・本文は出なかった。削除の失敗の再現は未了（登録は第2段） |
| AC-56 | 手動確認（公開版） | 一部済み | 本文が空の発言を OpenAI に送って失敗しないことは確認済み。公開版での確認は未了 |
| AC-57 | 手動確認（PC と実機） | 未了 | |

テストで入れたデータは削除済み（message_media 0行）。上記のほか、マイグレーション 007 は共用の Neon に適用済みで、worktable_app から message_media を読み書きできること、仮置きバケットへの書き込み・削除と、署名付きURLが大きさ・種類の違いで 403 になることは確認済み。
