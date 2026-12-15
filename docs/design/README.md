# Worktable 設計書

Worktable 全体の構造（用語、テーブル、つながり）を YAML で持ち、設計書ごとの HTML にして見る。

## フォルダ

| 場所 | 中身 |
|---|---|
| `data/glossary.yaml` | 用語一覧 |
| `data/tables.yaml` | テーブル定義（ER図はここから自動で描く） |
| `source/` | 本番 DB の構造（列、制約、インデックスの JSON 3つ）と、取り直すための SQL。DB 構造の正 |
| `dist/` | 生成した HTML（`index.html`、`glossary.html`、`data.html`）。コミットしない |

API一覧、画面一覧、IF一覧、方式設計は2回目以降で足す。

## コマンド

```powershell
npm run design:check
```

YAML の形と、YAML と `source/` の DB 構造のずれを確かめる。ずれがあれば一覧が出て、終了コード1になる（`npm test` でも同じことを確かめる）。

```powershell
npm run design:build
```

`dist/` に3つの HTML を作る。Chrome で `dist/index.html`（入口）を開いて見る。

- `index.html`: 入口。各設計書へのリンク
- `glossary.html`: 用語一覧。「テーブル」の欄からデータ設計のそのテーブルのタブに飛べる
- `data.html`: データ設計。ER図のタブと、テーブルごとのタブ。`data.html#messages` のようにテーブル名をつけて開くと、そのテーブルのタブが開く

ER図はネットから Viz.js（Graphviz）を読み込んで描く。箱の中は「論理名（物理名）｜型｜キー」。読み込めないときは、ER図の場所に元の文字（DOT）が出る。スクリプトが動かないときは、タブをやめて全部を縦に並べて出す（表はそのまま読める）。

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
| `columns` | 列の配列（current のとき必須。planned では書かない） |
| `constraints` | 制約の配列。`NOT NULL` は書かない（列の `nullable` で表す） |
| `indexes` | インデックスの配列 |
| `notes` | 気づいたこと（文字列の配列） |

- 列: `name`、`label`（論理名。短い日本語の名詞で、用語一覧の言葉を使う。例: `session_id` → セッションの番号）、`type`、`nullable`（true / false）、`default`（文字列か null）、`description` が必須。`values`（取れる値の配列）は任意。
- 制約とインデックス: `name`、`definition`（DB の定義そのまま）が必須。`description` は任意。
- `planned` は `name`、`label`、`status`、`description` だけ。列は要件定義の後で決める。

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

## DB 構造の取り直し

1. `source/schema-queries.sql` の3本を Neon の SQL Editor で実行する（構造だけで、データは読まない）。
2. 結果を JSON で保存し、`db-columns.json`、`db-constraints.json`、`db-indexes.json` を置き換える。
3. `npm run design:check` を流し、出た違いに合わせて `data/tables.yaml` を直す。

## 改修でテーブルを変えたら

migration と一緒に、`data/tables.yaml` と `source/` の JSON を直す（JSON は取り直す）。`npm run design:check` が通ることを確かめてからコミットする。
