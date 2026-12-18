# Worktable 設計書

Worktable 全体の構造（用語、テーブル、API、画面、外とのつながり）を YAML で、作り（方式設計）を HTML の文章で持ち、設計書ごとの HTML にして見る。

## フォルダ

| 場所 | 中身 |
|---|---|
| `data/glossary.yaml` | 用語一覧 |
| `data/tables.yaml` | テーブル定義（ER図はここから自動で描く） |
| `data/apis.yaml` | API一覧 |
| `data/screens.yaml` | 画面一覧 |
| `data/interfaces.yaml` | IF一覧（外とのつながり）と、外部サービスの鍵ではない環境変数 |
| `pages/architecture.html` | 方式設計（HTML の文章。ページの中身だけを書いた断片） |
| `source/` | 本番 DB の構造（列、制約、インデックスの JSON 3つ）と、取り直すための SQL。DB 構造の正 |
| `dist/` | 生成した HTML（7つ）。コミットしない |

## コマンド

```powershell
npm run design:check
```

YAML の形と方式設計の断片の形、次のずれを確かめる。ずれがあれば一覧が出て、終了コード1になる（`npm test` でも同じことを確かめる）。

- テーブル定義と `source/` の DB 構造
- API一覧と、コードの API（`app/api/**/route.ts` のパスと、`export` した GET・POST・PUT・PATCH・DELETE）
- IF一覧（つながりの `env` と `other_env`）と、コード（`app/` と `lib/` の `.ts`・`.tsx`）の `process.env.名前`（`NODE_ENV` は除く）

予定（`status: planned`、`planned_env`）のものは比べない。ただし、予定のものがもう DB やコードにあれば「予定のままになっている」として落ちる。

```powershell
npm run design:check -- --done <slug>
```

上に加えて、その要件定義書（`docs/requirements/<slug>.md`）の予定と変更予定が1つでも残っていたら落ち、残っている場所が一覧で出る。実装の最後に、印の外し忘れがないかを確かめるために流す。

```powershell
npm run design:build
```

`dist/` に7つの HTML を作る。Chrome で `dist/index.html`（入口）を開いて見る。

- `index.html`: 入口。各設計書へのリンク
- `glossary.html`: 用語一覧。「テーブル」の欄からデータ設計のそのテーブルのタブに飛べる
- `data.html`: データ設計。ER図のタブと、テーブルごとのタブ。`data.html#messages` のようにテーブル名をつけて開くと、そのテーブルのタブが開く
- `apis.html`: API一覧。呼ぶ画面、読み書きするデータ（テーブルか IF）、外部へリンクする
- `screens.html`: 画面一覧。画面ごとに、その画面が呼ぶ API へリンクする
- `interfaces.html`: IF一覧。つながりごとに、それを使う API へリンクする。最後に、外部サービスの鍵ではない環境変数の表
- `architecture.html`: 方式設計。上に目次があり、構成図（Graphviz）とシーケンス図2本（Mermaid）が入る。テーブル、IF、画面、API にはそれぞれのページへリンクする

廃止予定のものは「廃止予定」の印と理由つきで出る。

シーケンス図はネットから Mermaid を読み込んで描く。Graphviz と Mermaid は別々に読むので、片方が読めなくても、もう片方の図と文章は出る。

ER図と構成図はネットから Viz.js（Graphviz）を読み込んで描く。箱の中は「論理名（物理名）｜型｜キー」。読み込めないときは、ER図の場所に元の文字（DOT）が出る。スクリプトが動かないときは、タブをやめて全部を縦に並べて出す（表はそのまま読める）。

## YAML の書き方の決まり

- 構造（型、空を許すか、初期値、制約、インデックス）は `source/` の JSON と完全に一致させる。値を言い換えない（`timestamp with time zone`、`''::text` などはそのまま）。
- 意味（`description`、`meaning` など）は、コードと `docs/requirements/` から読み取れたことだけを書く。分からないことは推測で埋めず、`要確認: <何が分からないか>` で始める。HTML では黄色の印で出る。
- `要確認: ` のように「: 」を含む文は、YAML では引用符で囲む（`"要確認: …"`）。囲まないと別のキーとして読まれ、`design:check` がエラーにする。
- 知らないキー（書き間違い）、必須のキーの抜け、値の種類の違いは、ファイル名と場所つきのエラーになる。
- テーブルの `label` は、用語一覧の `term` とそろえる（`npm test` が確かめる）。

### tables.yaml

トップは `tables:` の配列。

| キー | 中身 |
|---|---|
| `name` | テーブル名 |
| `label` | 日本語名（用語一覧の言葉） |
| `status` | `current`（本番に入っている）か `planned`（予定） |
| `description` | 目的 |
| `created_by` | 作った migration のファイル（current のとき必須） |
| `columns` | 列の配列（current のとき必須。planned では、決まっていれば書く） |
| `constraints` | 制約の配列。`NOT NULL` は書かない（列の `nullable` で表す） |
| `indexes` | インデックスの配列 |
| `notes` | 気づいたこと（文字列の配列） |

- 列: `name`、`label`（論理名。短い日本語の名詞で、用語一覧の言葉を使う。例: `session_id` → セッションの番号）、`type`、`nullable`（true / false）、`default`（文字列か null）、`description` が必須。`values`（取れる値の配列）は任意。
- 制約とインデックス: `name`、`definition`（DB の定義そのまま）が必須。`description` は任意。
- `planned` のテーブルは `name`、`label`、`status`、`description`、`planned_for` が必須。列、制約、インデックスは、決まっていれば書く。
- 列、制約、インデックスにも `status: planned` と `planned_change`、`planned_for` を書ける（今あるテーブルに列を足す改修のため）。書き方は「予定と変更予定の書き方」。

### glossary.yaml

トップは `terms:` の配列。

| キー | 中身 |
|---|---|
| `term` | 言葉（必須） |
| `meaning` | 意味（必須） |
| `ui` | 画面に実際に出る言葉（文字列の配列） |
| `docs` | 会話・文書での呼び方（文字列か配列） |
| `code` | コード・DB での名前（文字列か配列） |
| `table` | 対応するテーブル名（tables.yaml にあるもの） |
| `confusable` | 紛らわしい言葉との違い（`term` と `difference` の組の配列） |

### apis.yaml

トップは `apis:` の配列。1件 = 1つのパスの1つのメソッド。今ある API はすべて載せる。これから増える API は `status: planned` で載せる（「予定と変更予定の書き方」）。

| キー | 中身 |
|---|---|
| `path` | パス（例 `/api/sessions/[id]`。必須） |
| `method` | `GET`、`POST`、`PUT`、`PATCH`、`DELETE`（必須） |
| `label` | 何をするか、短く（必須） |
| `description` | 説明（必須） |
| `callers` | 呼ぶ画面の `id` か、受け側のつながり（`direction: inbound`）の `id` の配列（必須） |
| `environment` | `both`（本番とローカル）か `local`（ローカルだけ）（必須） |
| `reads`、`writes` | 読む・書くデータ。テーブル名か、IF の `id`（R2、サイトの記事ファイルなど）の配列 |
| `interfaces` | 呼び出す外部（`direction: outbound` の IF の `id`）の配列 |
| `status` | `current`、`deprecated`、`planned` のどれか（必須） |
| `deprecated_reason` | なくす理由（`deprecated` のとき必須） |
| `notes` | 気づいたこと（文字列の配列） |

- 同じ `path` と `method` の組は1つだけ。存在しない画面・テーブル・IF の名前はエラーになる。

### screens.yaml

トップは `screens:` の配列。1画面は、見て「画面」と感じる単位。メイン画面の上に重ねて開くもの（下書きなど）も1画面に数え、`opens_from` に開く元の画面を書く（複数あれば全部）。画面の一部を開け閉めするだけのもの（セッションの一覧など）は、その画面の説明に含める。コードとの自動の突き合わせはしない。

| キー | 中身 |
|---|---|
| `id` | 英小文字・数字とハイフン（必須） |
| `label` | 画面名（必須） |
| `description` | 何をする画面か（必須） |
| `mobile` | スマホ幅（768px 未満）でできること。使えないときは「使えない」（必須） |
| `desktop` | PC 幅（768px 以上）でできること（必須） |
| `opens_from` | どの画面から開くか。画面の `id` の配列で、開く元が1つでも配列で書く（例 `[main]`、`[main, session-media]`）。どれも実在する画面でなければならない |
| `status`、`deprecated_reason`、`notes` | API と同じ（`status` は省略すると `current`） |

### interfaces.yaml

トップは `interfaces:` と `other_env:` の2つ。

| キー（`interfaces`） | 中身 |
|---|---|
| `id` | 英小文字・数字とハイフン（必須） |
| `label` | 相手の名前（必須） |
| `direction` | `outbound`（こちらから呼ぶ）か `inbound`（向こうから呼ばれる）（必須） |
| `method` | 方式（例「HTTPS の API」「ファイルの直接書き込み」。必須） |
| `exchanges` | やりとりする中身（必須） |
| `auth` | 認証の仕方（必須） |
| `env` | 使う環境変数の名前の配列。値は書かない |
| `down_impact` | 止まったら何ができなくなるか（必須） |
| `status`、`deprecated_reason`、`notes` | API と同じ（`status` は省略すると `current`） |

- `other_env`: 外部サービスの鍵ではない環境変数（DB の接続先、暗号化の鍵など）。`name` と `purpose`（用途）が必須。
- 同じ環境変数を2つのつながりに書いてもよい（複数の外部で同じ鍵を使うことがあるため）。

## 予定と変更予定の書き方

改修は「要件定義 → 設計書を予定の印つきで直す → 本人が確認 → 実装 → 予定の印を外す → レビュー → 本人がマージ」の順で進める。設計書の予定は、次のように書く。

| 書き方 | 意味 | 書けるもの |
|---|---|---|
| `status: planned` | まだ作っていないもの | テーブル、列、制約、インデックス、API、画面、IF、`other_env` の環境変数 |
| `planned_change: "何がどう変わるか"` | 今あるものが変わる予定（`status` は今のまま） | 上と同じ（予定のものには書けない） |
| `planned_env: [名前, …]` | IF がまだ使っていない環境変数（`env` は今使っているものだけ） | IF |
| `planned_for: slug` | どの改修の予定か。要件定義書（`docs/requirements/slug.md`）の名前 | 上の3つを書いたものに必須。それ以外には書けない |

- ページでは「予定（slug）」「変更予定（slug）」の印が出る。入口のページに、slug ごとの残りの数が出る。
- DB やコードとの突き合わせでは、予定のものは比べない。ただし、予定のものがもう DB やコードにあると「予定のままになっている」として落ちる（印の外し忘れ）。
- 実装が済んだら、`status: planned` を `current` にし（API は `current`、列などは `status` を消してもよい）、`planned_change` は中身に反映して消し、`planned_for` を消す。最後に `npm run design:check -- --done slug` を流し、その slug の予定が残っていないことを確かめる。
- 方式設計では、予定の文や図を `<ins class="planned" data-planned-for="slug">…</ins>`（行や段落の中）か `<div class="planned" data-planned-for="slug">…</div>`（まとまり）で囲む。`class` は `planned` だけにし、ほかのタグに `planned` や `data-planned-for` を付けない。

## 方式設計（pages/architecture.html）の書き方

ページの中身だけを書く。`<html>`、`<head>`、ページの見出し、上のリンク、目次は `design:build` が付ける。`design:check` が次の決まりを確かめる。

- 決まった節: トップに `<section id="...">` を次の順で8つ置き、各節は `<h2>` で始める。節の外には何も書かない（HTML のコメントはよい）。節の中に `<section>` は置かない（小見出しは `<h3>`）。

  | id | 節 |
  |---|---|
  | `system` | 構成図 |
  | `environments` | 本番とローカルの違い |
  | `data-stores` | データの置き場所 |
  | `upload` | 画像・動画のアップロード |
  | `registration` | サイトへの登録 |
  | `auth` | 認証 |
  | `failures` | 失敗と後片付け |
  | `open-issues` | 未決事項 |

- 図の置き方: `system` に `<pre class="graphviz">`（DOT）を1つ以上。`upload` と `registration` に `<pre class="mermaid">`（シーケンス図）をちょうど1つずつ。ほかの節には図を置かない。図の元の文字の `<`、`>`、`&` は `&lt;`、`&gt;`、`&amp;` と書く（Mermaid の矢印 `->>` はそのままでよい）。
- 使えないもの: `<script>`、`<style>`、`<link>`、`<iframe>`、`onclick=` のようなイベント属性、`javascript:` の URL。
- リンクの決まり: 設計書の7ページへのリンクだけを置ける。外のサイトへのリンクは置かない。`#` の行き先は実在しなければならない。

  | 書き方 | 行き先 |
  |---|---|
  | `data.html#テーブル名`、`data.html#er` | テーブル定義のタブ、ER図 |
  | `interfaces.html#IF の id` | IF一覧 |
  | `screens.html#画面の id` | 画面一覧 |
  | `apis.html#メソッド-パス` | API一覧。パスの `/`、`[`、`]` を `-` にする（例 `PATCH /api/sessions/[id]` → `apis.html#PATCH--api-sessions--id-`） |
  | `glossary.html#言葉` | 用語一覧。空白は `_` にする |
  | `#id` | このページの中の `id` |

- 未決事項: `open-issues` の中に `<ol>` を1つ置き、各 `<li>` に `id="open-NN"`（2桁の数字）を付ける。番号は重ねない。要件定義や会話からは `open-03` のように番号で指す。解決したものは消さずに、解決したことを書き足す（番号を詰めない）。
- 言葉は用語一覧にそろえる。今の作りを書き、これから変わることは予定の印（「予定と変更予定の書き方」）で書く。確かめていないことは「要確認: 」で始まる文にする。

## DB 構造の取り直し

```powershell
npm run design:schema
```

`.env.local` の `DATABASE_URL` につなぎ、`source/schema-queries.sql` の3本（列、制約、インデックス。`public` だけ）を流して、`source/` の JSON 3つを書き直す。

- 読むのは構造だけで、テーブルの中のデータは読まない。接続先の文字列や鍵は、画面にもログにも出さない。
- 今の JSON にある行は並びを保ち、新しい行は同じテーブルの最後に足す。DB が変わっていなければ差分は出ない（「変わっていません」と出る）。
- 今の接続ユーザーで列が読めないテーブルがあると、書き直さずに止まり、どのテーブルかが出る。
- 書き直したら `npm run design:check` を流し、出た違いに合わせて `data/tables.yaml` を直す。マイグレーションを当てたら、このコマンドを流す。

つながらないときは、手で取り直す。

1. `source/schema-queries.sql` の3本を Neon の SQL Editor で実行する。
2. 結果を JSON で保存し、`db-columns.json`、`db-constraints.json`、`db-indexes.json` を置き換える。
3. `npm run design:check` を流し、出た違いに合わせて `data/tables.yaml` を直す。

## 改修でテーブルを変えたら

migration と一緒に、`data/tables.yaml` と `source/` の JSON を直す（JSON は `npm run design:schema` で取り直す）。`npm run design:check` が通ることを確かめてからコミットする。

## 改修で API や環境変数を足したり消したりしたら

`data/apis.yaml`（API）や `data/interfaces.yaml`（環境変数）も一緒に直す。直さないと `npm run design:check` と `npm test` が落ち、何が足りないかが出る。画面を足したり消したりしたら、`data/screens.yaml` も直す（こちらは自動では確かめない）。

## 改修で作りを変えたら

構成、環境、アップロードや登録の流れ、認証、失敗のときの動きが変わる改修では、`pages/architecture.html` も一緒に直す。テーブルや IF の id を変えたり消したりしたときは、方式設計に残ったリンクを `npm run design:check` が見つける。
