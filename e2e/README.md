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

## 後始末

- テストの作業はタイトルが `[E2E-PW]` で始まる。作った作業・投稿・写真・動画の ID と R2 のキーは `e2e/.state/ledger.jsonl` に書く。
- 消すのは台帳にある ID とキーだけ（完全一致）。台帳にないものは `[E2E-PW]` でも消さずに報告する。
- 初回は一覧を出すだけで、`cleanup -- --yes` で了承すると、次からはテストの後に自動で消す。
- 途中で止まっても、`cleanup` で台帳から続きを消せる。前回の台帳が残っていると、次の実行は先に後始末をする。
