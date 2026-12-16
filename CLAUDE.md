@AGENTS.md

## 設計書（docs/design/）

- Worktable の構造（用語、テーブル、つながり）を聞かれたら、まず `docs/design/data/glossary.yaml` と `docs/design/data/tables.yaml` を読んで答える。生成した HTML（`docs/design/dist/`）は読まない。
- 会話、要件定義、報告では、用語一覧の `term` の言葉を使う。コードや DB の名前を出すときは、用語と並べて書く（例: セッション（`sessions`））。
- API、画面、外とのつながり（外部サービスと環境変数）を聞かれたら、`docs/design/data/apis.yaml`、`screens.yaml`、`interfaces.yaml` を読んで答える。
- 作り（構成、本番とローカルの違い、データの置き場所、画像・動画のアップロードやサイトへの登録の流れ、認証、失敗のときの動き）を聞かれたら、`docs/design/pages/architecture.html` を読んで答える。未決事項は `open-01` のような番号で指す。
- 用語一覧にない言葉が要るときは、用語一覧への追加を提案する。
- 設計書と食い違うコードを見つけたら、そのことを伝える。
- 改修は「要件定義 → 設計書を予定の印つきで直す → 本人が確認 → 実装 → 予定の印を外す → レビュー → 本人がマージ」の順で進める。
  - 実装の前に、変わる設計書（テーブル、API、画面、IF、環境変数、方式設計）を、予定の印（`status: planned`、`planned_change`、`planned_env`、方式設計の `<ins class="planned">`・`<div class="planned">`）と `planned_for: <要件定義書の slug>` をつけて直し、本人に見せて確認をもらう。書き方は `docs/design/README.md` の「予定と変更予定の書き方」。
  - マイグレーションを当てたら `npm run design:schema` を流して `docs/design/source/` の JSON を取り直し、`docs/design/data/tables.yaml` を合わせる。
  - 実装が終わったら予定の印を外し（中身を今の作りに直す）、`npm run design:check -- --done <slug>` を流して、その slug の予定が残っていないことを確かめる。
- テーブル、API、環境変数を変える改修で設計書を直さないと、`npm run design:check` と `npm test` が落ちる。予定の印のまま実装すると「予定のままになっている」として落ちる。画面と方式設計は自動では突き合わせないので、変えたら必ず一緒に直す。
