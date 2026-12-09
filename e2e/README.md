# e2e（Playwright）

worktable-media-publish の ST のうち、PC の Chrome で確かめられるものを流す。**本番の DB と R2 を使う**。

## 使い方

```
npm --prefix e2e install          # 初回だけ（ffmpeg-static が ffmpeg をダウンロードする）
npm run e2e                       # 確認 → next build → テストデータ生成 → テスト → 後始末
npm --prefix e2e test -- --skip-build --grep "ST-05 "   # 一部だけ（ビルドを省く）
npm --prefix e2e run cleanup      # 後始末の対象を一覧にする（消さない）
npm --prefix e2e run cleanup -- --yes   # 一覧のとおりに消す
npm --prefix e2e run writeback    # 結果を docs/systemtest/worktable-media-publish-st.xlsx に書き戻す
```

- ブラウザはインストール済みの Chrome（`channel: 'chrome'`）を、毎回新しいプロファイルで使う。
- サーバーは `next start -H 127.0.0.1` を 3100（通常）と 3101（R2 のシークレットアクセスキーを間違えた値）で立てる。出力は `e2e/.state/server-<port>.log`。
- R2 の CORS に `http://127.0.0.1:3100` と `http://127.0.0.1:3101` の許可が要る。
- ログイン保護のある環境では、`E2E_HTTP_USERNAME` と `E2E_HTTP_PASSWORD` を環境変数で渡す。
- ST-102 は `npm run start -- -p 3102`（package.json の start のまま）で3つ目のサーバーを立て、127.0.0.1 では開け、LAN の IP アドレスでは開けないことを確かめる。
- ST-69 は公開版の URL（`E2E_PUBLIC_URL`。ルートの .env.local か環境変数）を、認証情報を持たないブラウザで開く。「Vercel のログイン画面への移動」か「401」だけを断られたと数え、404・5xx は結果を空欄にして報告する。

## 後始末

- テストの作業はタイトルが `[E2E-PW]` で始まる。作った作業・投稿・写真・動画の ID と R2 のキーは `e2e/.state/ledger.jsonl` に書く。
- 消すのは台帳にある ID とキーだけ（完全一致）。台帳にないものは `[E2E-PW]` でも消さずに報告する。
- 初回は一覧を出すだけで、`cleanup -- --yes` で了承すると、次からはテストの後に自動で消す。
- 途中で止まっても、`cleanup` で台帳から続きを消せる。前回の台帳が残っていると、次の実行は先に後始末をする。
- ST-12 は作業を開かずに送るため、画面が日時のタイトルの作業を作る。この作業だけは台帳に印（`origin: "auto-title"`）をつけ、台帳の ID とタイトルの完全一致、中の投稿がすべて台帳にあるときだけ消す。初回は別に一覧を出して了承を待つ（`cleanup -- --yes` で了承。記録は `e2e/.state/cleanup-approved-auto-title`）。
