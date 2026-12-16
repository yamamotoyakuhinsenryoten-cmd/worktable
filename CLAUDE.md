@AGENTS.md

## 設計書（docs/design/）

- Worktable の構造（用語、テーブル、つながり）を聞かれたら、まず `docs/design/data/glossary.yaml` と `docs/design/data/tables.yaml` を読んで答える。生成した HTML（`docs/design/dist/`）は読まない。
- 会話、要件定義、報告では、用語一覧の `term` の言葉を使う。コードや DB の名前を出すときは、用語と並べて書く（例: セッション（`sessions`））。
- API、画面、外とのつながり（外部サービスと環境変数）を聞かれたら、`docs/design/data/apis.yaml`、`screens.yaml`、`interfaces.yaml` を読んで答える。
- 作り（構成、本番とローカルの違い、データの置き場所、画像・動画のアップロードやサイトへの登録の流れ、認証、失敗のときの動き）を聞かれたら、`docs/design/pages/architecture.html` を読んで答える。未決事項は `open-01` のような番号で指す。
- 用語一覧にない言葉が要るときは、用語一覧への追加を提案する。
- 設計書と食い違うコードを見つけたら、そのことを伝える。
- テーブルを変える改修では、設計書（`docs/design/data/tables.yaml` と `docs/design/source/` の JSON）も一緒に直し、`npm run design:check` を通す。書き方は `docs/design/README.md`。
- API や環境変数を足したり消したりする改修では、`docs/design/data/apis.yaml` と `interfaces.yaml` も一緒に直す（直さないと `npm run design:check` と `npm test` が落ちる）。画面を足したり消したりしたら `screens.yaml` も直す。
- 作り（構成、環境、アップロードや登録の流れ、認証、失敗のときの動き）を変える改修では、方式設計（`docs/design/pages/architecture.html`）も一緒に直し、`npm run design:check` を通す。
