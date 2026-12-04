# 「書く」デフォルト化・表示順変更 照合報告書

## 1. 対象と要件定義書

- 対象: `feature/worktable-default-write-mode` ブランチの `git diff main...HEAD -- app/`（変更は `app/page.tsx` のみ、16行）
- 要件定義書: `docs/requirements/worktable-default-write-mode.md`
- STケース: `docs/systemtest/worktable-default-write-mode-st.xlsx`（ST-01〜22、すべて手動、未実施）
- 判定はコードと差分のみで行った。画面・実機での動作は確認していない。
- 判定語: 「実装済み」「一部」「未実装」「確認できず」

## 2. 要件ごとの判定

### 機能要件

| ID | 判定 | 根拠 |
|---|---|---|
| R-01 | 実装済み | `inputMode` の初期値を `"write"` に変更。`app/page.tsx:108`。ページを開く・再読み込みするとコンポーネントが新しく作られ、この初期値になる。 |
| R-02 | 実装済み | コード変更なしで既存の動きにより満たす。`inputMode` は `Home` の画面状態だけで持つ（`app/page.tsx:108`）。TODO一覧は別ルート（`app/page.tsx:876,1287` の `/todos` リンク、`app/todos/todos.tsx:113` の「← チャット」）で、`next.config.ts:4-9` に `cacheComponents` がないため、移動時に `Home` は破棄され、戻ると初期値 `"write"` で作り直される（Activity による状態保持は `cacheComponents` 有効時のみ。`node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/cacheComponents.md:44-48`）。 |
| R-03 | 実装済み | 左のボタンを「書く」（`setInputMode("write")`）、右を「話す」（`setInputMode("talk")`）に入れ替え。`app/page.tsx:1059-1075`。 |
| R-04 | 実装済み | コード変更なしで既存の動きにより満たす。作業の切り替え（`app/page.tsx:931-934,1354-1358`）と新規作成（`app/page.tsx:336-345`、ボタンは `883-886,1302-1310`）は `setInputMode` を呼ばない。`setInputMode` の呼び出しは切り替えボタンの2か所だけ（`app/page.tsx:1061,1069`）。 |
| R-05 | 実装済み | `inputMode` を保存する処理（localStorage 等）はなく、`app/page.tsx` に `localStorage`／`sessionStorage` の参照もない。再読み込みで初期値 `"write"`（`app/page.tsx:108`）に戻る。 |
| R-06 | 実装済み | 初期値と並びに幅による分岐はない（`app/page.tsx:108,1057-1075`）。切り替えの外側の `div` に `hidden`／`md:` 指定はなく、全幅で表示される（`app/page.tsx:1057`）。 |
| R-07 | 実装済み | コード変更なしで既存の動きにより満たす。再読み込みされなければ React の状態が残り選択中のモードのまま、再読み込みされれば初期値 `"write"`（`app/page.tsx:108`）になる。再読み込みの有無は iOS 側の挙動で、実機確認（AC-12）は未実施。 |

### 制約（5章）

| 項目 | 判定 | 根拠 |
|---|---|---|
| 見た目・位置・サイズを変えない | 実装済み | 各ボタンの `className` は差分前と同じ文字列で、対応するモードと一緒に入れ替えただけ。外側の `div` は変更なし。`app/page.tsx:1057-1075` |
| 送信ボタンの動きを変えない | 実装済み | 差分なし。`app/page.tsx:1262` |
| Enterキーの動きを変えない | 実装済み | 差分なし。768px未満は return、以上は `talk` で AI、それ以外で保存。`app/page.tsx:1240-1253` |
| 入力欄の文言を変えない | 実装済み | 差分なし。`app/page.tsx:1255` |

## 3. 受け入れ条件

### 自動テスト

なし（AC-01〜13 はすべて手動確認。`tests/` に本件のテストはない）。

### 手動確認

| ID | 対応要件 | 確認方法 | 状況 |
|---|---|---|---|
| AC-01 | R-01, R-06 | Chrome 767px・768px | 未実施 |
| AC-02 | R-03, R-06 | Chrome 767px・768px | 未実施 |
| AC-03 | R-01, R-05, R-06 | Chrome 767px・768px | 未実施 |
| AC-04 | R-02, R-06 | Chrome 767px・768px | 未実施 |
| AC-05 | R-04, R-06 | Chrome 767px・768px | 未実施 |
| AC-06 | R-04, R-06 | Chrome 767px・768px | 未実施 |
| AC-07 | R-03（制約） | Chrome 767px・768px、修正前スクリーンショットと比較 | 未実施 |
| AC-08 | 制約 | Chrome 767px・768px | 未実施 |
| AC-09 | R-01（制約） | Chrome 768px | 未実施 |
| AC-10 | 制約 | Chrome 767px | 未実施 |
| AC-11 | R-01, R-03, R-05, R-06 | 実機（iPhone 16、ホーム画面アプリ） | 未実施 |
| AC-12 | R-07 | 実機 | 未実施 |
| AC-13 | R-02, R-06 | 実機 | 未実施 |

## 4. 機械チェックの結果

main...HEAD、2026-12-05 実行。提示された結果を転記した（本報告書の作成時には再実行していない）。

| チェック | 結果 |
|---|---|
| `npx tsc --noEmit` | 成功（exit 0、エラーなし） |
| `npm run lint`（eslint） | 成功（exit 0） |
| `npm test`（node --test） | 成功（50件中50件成功、失敗0。`MODULE_TYPELESS_PACKAGE_JSON` の警告あり。既存のもの） |
| `npm run build` | 成功（exit 0） |
| `git diff --check main...HEAD` | 成功（指摘なし） |

全件成功したため、変更を退避して比べる切り分けは行っていない。

## 5. 未確定事項の結果

要件定義書7章は「なし」。新たに確定が必要になった事項もない。

## 6. 推測で足した処理と、その扱い

なし。差分は初期値の変更（`app/page.tsx:108`）、ボタンの入れ替え（`app/page.tsx:1059-1075`）、コメントの文言を「話す／書く」から「書く／話す」に直したもの（`app/page.tsx:1056`）だけである。

## 7. 未実装・残課題

- 未実装の要件はない。
- 手動確認（AC-01〜13、ST-01〜22）はすべて未実施。特に R-02（TODO一覧からの復帰）と R-07（ホーム画面アプリの復帰）はコード上の推論による判定のため、AC-04・AC-12・AC-13 で確認が必要。
- 将来 `next.config.ts` で `cacheComponents` を有効にすると、TODO一覧から戻ったときに状態が保持され、R-02 を満たさなくなる可能性がある。
- 保存失敗時の画面通知は対象外（要件定義書の残課題のまま）。
