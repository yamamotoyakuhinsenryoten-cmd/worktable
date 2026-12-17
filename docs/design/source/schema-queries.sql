-- DB 構造を取り直すための SQL（3本）。npm run design:schema がこの3本をそのまま流す（並びを変えない）。
-- つながらないときは、Neon の SQL Editor で1本ずつ実行し、結果を JSON で保存して、このフォルダの3ファイルを置き換える。
--   1本目 → db-columns.json
--   2本目 → db-constraints.json
--   3本目 → db-indexes.json
-- 構造だけでデータは読まない。
-- 置き換えたら npm run design:check を流し、出た違いに合わせて docs/design/data/tables.yaml を直す。

-- 1. 列
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position;

-- 2. 制約
SELECT c.relname AS table_name, con.conname, pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
ORDER BY c.relname, con.conname;

-- 3. インデックス
SELECT tablename, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;
