# 実装報告: Worktable に写真・動画を入れて、そのまま記事にする（第1段）

## 1. 対象
- ブランチ: `feature/worktable-media-publish`（main との差分、HEAD = afc9b53）
- 要件定義書: `docs/requirements/worktable-media-publish.md`（ステータス: 確定、決定日 2026-12-06）
- STケース: `docs/systemtest/worktable-media-publish-st.xlsx`（結果欄は全件未記入）
- 範囲: 第1段（R-01〜R-03、R-05〜R-09、R-12〜R-19、R-41、R-44、NF-01〜NF-11。NF-09 の「登録の失敗」は第2段）
- 判定はコードを読んで行った。行番号は HEAD 時点。

## 2. 要件ごとの判定

| 要件ID | 判定 | 根拠 |
|---|---|---|
| R-01 | 実装済み | `app/page.tsx:1587-1608`（`accept="image/*,video/*"`・`multiple`・`capture` なしの入力と「＋」ボタン）。iPhone の選択画面は実機未確認 |
| R-02 | 実装済み | `app/page.tsx:465-499`（選ぶたびに積み足し、×で外す）、`app/components/media.tsx:55-86`。PC Chrome では HEIC や再生できない動画のサムネイルが「写真」「動画」の文字表示になる（`app/components/media.tsx:36-39`） |
| R-03 | 実装済み | `lib/media-store.ts:280-316`（同じ送信IDで投稿を1件だけ作り、本文も保存）、`migrations/007_add_message_media.sql:5-9`、`app/page.tsx:604-623`、`app/page.tsx:1609-1620`（本文なしでも添付があれば送信可） |
| R-04 | 欠番（非機能へ移動） | NF-01 へ移動 |
| R-05 | 実装済み | `lib/media-store.ts:284-288`（作業がなければ `log_type='work'`、slug 空で作成）、`app/page.tsx:539-543` |
| R-06 | 実装済み | `app/page.tsx:1599-1608`（「＋」に幅による非表示なし） |
| R-07 | 実装済み | `app/page.tsx:758`、`app/page.tsx:1613-1615`（「話す」では添付中は送信不可）、`app/page.tsx:1559-1561` |
| R-08 | 実装済み | `app/page.tsx:44-48`、`app/page.tsx:815`、`app/page.tsx:928`、`app/page.tsx:177-183`、`app/page.tsx:1498`（本文なしは TODO ボタンなし）、`app/api/chat/route.ts:448`、`app/api/log/route.ts:52`、`app/api/todos/draft/route.ts:21-22` |
| R-09 | 実装済み | `lib/image-convert.ts:4-5`、`lib/image-convert.ts:21-51`（HEIC 判定、2400px 以内・拡大なし・品質85）、`lib/media-store.ts:203-226`（元画像は非公開の仮置きに置き、変換後に削除） |
| R-10 | 欠番（非機能へ移動） | NF-03 へ移動 |
| R-11 | 欠番（非機能へ移動） | NF-02 へ移動 |
| R-12 | 実装済み | `lib/media-store.ts:284-288`、`lib/media-store.ts:180-182`（slug を使わない保存先名） |
| R-13 | 実装済み | `app/page.tsx:556-591`、`app/page.tsx:1554-1558`（「送信中：n／全体」） |
| R-14 | 実装済み | `app/page.tsx:604-646`（一部成功で本文を消し失敗分を残す、全部失敗で本文と添付を残す、再送は同じ投稿へ）、`app/components/media.tsx:76-83`、`lib/media-store.ts:282-301` |
| R-15 | 実装済み | `app/page.tsx:556-591`（1個ずつ保存、再開処理なし）、`lib/media-store.ts:115-137`（途中のものは後で削除） |
| R-16 | 実装済み | `app/page.tsx:476`（添付ごとに新しいID）、`app/page.tsx:1594-1596` |
| R-17 | 実装済み | `app/components/media.tsx:97-175`、`app/page.tsx:280`、`app/page.tsx:1418-1427`、`app/page.tsx:1497`、`app/page.tsx:1783-1798`、`app/api/sessions/[id]/messages/route.ts:31-41` |
| R-18 | 一部 | 確認つきの1個ずつの削除と保存先の削除は `app/page.tsx:658-686`、`lib/media-store.ts:358-390`。「下書きの選択から外れる」は下書きの選択（第2段）がまだないため未実装 |
| R-19 | 実装済み | `lib/media-store.ts:372-384`、`app/page.tsx:671-677` |
| R-41 | 実装済み | `lib/media-store.ts:363-370`（保存先の削除失敗で 502、一覧に残す）、`lib/r2.ts:117-127`（ないファイルの削除も成功）、`app/components/media.tsx:166` |
| R-44 | 実装済み | `migrations/007_add_message_media.sql:8-9`、`migrations/007_add_message_media.sql:15`、`lib/media-store.ts:168-176`、`lib/media-store.ts:281-301`、`app/page.tsx:606`（全部失敗時は同じ送信IDで再送） |
| R-37 | 欠番（非機能へ移動） | NF-04 へ移動 |
| R-20〜R-36、R-38〜R-40、R-42、R-43 | 第2段（範囲外） | 判定しない |
| NF-01 | 実装済み | `lib/media-limits.ts:3-5`、`lib/media-limits.ts:52-84`、`app/page.tsx:465-468`、`lib/media-store.ts:161-165`（サーバー側でも大きさを確認）、`lib/r2.ts:70-77`（署名に大きさを含める） |
| NF-02 | 実装済み | `lib/media-store.ts:179-182`（UUID、サムネイルは別の UUID） |
| NF-03 | 実装済み | 写真: `lib/image-convert.ts:45-67`（メタデータなしで書き出し）。動画: `lib/media-upload-client.ts:84-93`、`lib/media-upload-client.ts:129`、`lib/mp4-location.ts:241-273`、サーバーで再確認し不合格は削除して 422 `lib/media-store.ts:228-246` |
| NF-04 | 確認できず | コードに認証の仕組みはなく Vercel の設定に依存し、公開版での確認が未実施 |
| NF-05 | 実装済み | `lib/media-store.ts:56-89`（ログから鍵・URLを伏せる）、`lib/r2.ts:18-35`（鍵は環境変数、サーバーのみ）、各 API は固定の文言だけ返す。署名付きURLにはアクセスキーIDが含まれる（6章の注記） |
| NF-06 | 実装済み | `lib/media-store.ts:181`・`lib/media-store.ts:222-225`（写真の元は非公開の仮置き、変換後に削除）、`lib/media-upload-client.ts:129`（動画は位置情報を消してから送る）、`lib/media-store.ts:115-137`、`app/api/media/uploads/route.ts:33-34`、`app/api/cron/cleanup-media/route.ts:1-25`、`vercel.json:7-10` |
| NF-07 | 確認できず | 実機での確認そのものが要件で、未実施 |
| NF-08 | 実装済み | `app/components/media.tsx:104`（一覧はサムネイル）、`app/components/media.tsx:156-171`（本体は開いたときだけ）、`lib/image-convert.ts:62-67`、`lib/media-upload-client.ts:41-72`、`lib/media-store.ts:366`（サムネイルも削除） |
| NF-09 | 実装済み | 保存: 決まった文言で断る失敗も予期しない失敗も操作と理由つきで記録（`app/api/media/uploads/route.ts:46-53`、`app/api/media/uploads/[id]/complete/route.ts:46-53`、`lib/media-store.ts:217`）。ブラウザ側の失敗（位置情報の削除、R2 への PUT）は決まった値だけを送って記録（`lib/media-upload-client.ts:75-82`、`lib/media-upload-client.ts:89`、`lib/media-upload-client.ts:102-114`、`app/api/media/failures/route.ts:5-26`）。削除: `lib/media-store.ts:368`、`app/api/media/[id]/route.ts:27`。伏せ字は `lib/media-store.ts:56-89`。登録の失敗は第2段。残る小さな穴は6章 |
| NF-10 | 実装済み | `migrations/007_add_message_media.sql:1-36`（追加だけ）、`app/api/messages/route.ts` は変更なし |
| NF-11 | 実装済み | `package.json:6`、`package.json:8`（`-H 127.0.0.1`） |

## 3. 機械チェックの結果（HEAD = afc9b53 時点）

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
| 本文20,000文字の上限、作業名200文字・空なら「新しい作業」 | `app/api/media/uploads/[id]/complete/route.ts:33-42` | 入力の防御として残す。本文だけの送信（`app/api/messages/route.ts`）には同じ上限がなく、扱いがそろっていない |
| 分割形式（moof）、moov 64MB 超、上位の udta/meta 16MB 超の動画は保存しない | `lib/mp4-location.ts:119-125`、`lib/mp4-location.ts:250-252` | 位置情報を確実に消せない形を失敗にする（NF-03 の「消せなければ保存しない」から導いた） |
| 位置情報の写しが再生に使う部分にある動画は消さずに失敗にする | `lib/mp4-location.ts:264-267` | 再生を壊さないため（NF-03 と制約「動画は変換しない」から導いた） |
| 動画のサムネイルが作れない・置けない場合も本体は保存する | `lib/media-upload-client.ts:146-147`、`lib/media-store.ts:244` | 一覧では「動画」の文字表示になる。要件にない妥協なので、困れば見直す |
| 削除済み・見つからない ID の削除を成功として返す | `lib/media-store.ts:359-361` | 再試行で二重に失敗しないため。残す |
| 添付の順番（0〜19）とサムネイルの大きさ（5,000,000バイト以下）の確認 | `lib/media-store.ts:163-165`、`app/api/media/uploads/route.ts:29` | 入力の防御として残す |
| HEIC の判定をファイル名から中身（ftyp の銘柄）に変更（送信の経路） | `lib/image-convert.ts:9-25` | iPhone から拡張子が変わって届く場合に備える。Drive の経路は従来どおりファイル名で判定（`lib/log-media/downloadLogMedia.ts:103-107`） |
| 送信で新しく作った作業は開いた直後に読み直さない | `app/page.tsx:285-289` | 画面の内容が最新のため。残す |
| ブラウザで起きた保存の失敗をログに送るエンドポイント `POST /api/media/failures` | `app/api/media/failures/route.ts:1-26`、`lib/media-upload-client.ts:75-82` | NF-09 を満たす手段として足した（要件に入口の追加はない）。受け取る値は stage・reason・kind の決まった値だけで本文・URL・ファイル名は受けない。認証は他の API と同じく Vercel のログイン頼みで、ログを書くだけなので残す |
| 古いアップロードの片づけ（開始時と cron） | `lib/media-store.ts:115-137`、`vercel.json:7-10` | NF-06 で「実装で決める」とされた方式。4章に記載 |

## 6. 未実装・残課題

### 要件の残り
- R-18: 下書きで選んだ写真の削除と選択からの除外は、第2段で下書きの選択を作るときに合わせて実装・確認する。
- NF-09: 6c3c3d9 で対応済み。残る小さな穴は、API の入口で弾く不正な入力（不正なID・大きさ、本文20,000文字超、`app/api/media/uploads/route.ts:23-31`、`app/api/media/uploads/[id]/complete/route.ts:27-36`）がログに残らないことと、自分の API に届かない通信断の失敗はブラウザからも報告できないこと（報告は届かなくても送信の結果を変えない作り）。通常の画面操作では起きにくいので判定には影響させていない。
- NF-05／AC-39: 署名付きURLの `X-Amz-Credential` に R2 のアクセスキーID（秘密鍵ではない）が含まれ、アップロード準備の応答でブラウザに渡る（ST-73 の再現後も変わらない）。ユーザーの判断により、アクセスキーIDは AC-39 の「鍵」に当たらない。シークレットアクセスキーが出ていなければよい。
- HEIC の大きい写真: 48MP の HEIC は変換時のメモリが Vercel の上限（標準2GB）に近づく可能性がある。ST-78 で確認する。Vercel での変換時間は未計測（ローカルの数倍でも maxDuration 300秒に収まる見込み）。
- R2 の CORS: ブラウザから署名付きURLへの PUT に必要な公開版・ローカル版の両方の許可は、画面からの送信が未実施のため未確認（制約6章）。
- `tests/IMG_1847.HEIC` は作業ツリーになく、コミットもされていない。位置情報を含む可能性があるので、今後もコミットしない。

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
| AC-39 | 手動確認＋コマンド | 済み | R2 の秘密鍵を誤った値にした再現で、PUT は 403、complete は 500、画面は「写真・動画の保存に失敗しました」。ログは operation/stage/reason のみで、誤った鍵・本物の鍵・アクセスキーID・署名付きURL・本文は出なかった。アップロード準備の応答に含まれる署名付きURLのアクセスキーIDは、ユーザーの判断で「鍵」に当たらない（シークレットアクセスキーは含まれない） |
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
