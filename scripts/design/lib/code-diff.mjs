// API一覧（apis.yaml）と IF一覧（interfaces.yaml）を、コードの API と環境変数に突き合わせる。
// 予定（status: planned の API・IF・other_env と、IF の planned_env）は比べない。ただし、もうコードにあれば「予定のまま」として返す。

const isPlanned = (item) => item?.status === "planned";
const list = (v) => (Array.isArray(v) ? v : []);

/** @returns {string[]} ずれを日本語の1行ずつで返す。なければ [] */
export function diffCode(design, code) {
  const lines = [];
  const key = (r) => `${r.method} ${r.path}`;
  const apis = design.apis ?? [];
  const yamlApis = new Set(apis.filter((a) => !isPlanned(a)).map(key));
  const plannedApis = new Map(apis.filter(isPlanned).map((a) => [key(a), a]));
  const codeApis = new Set(code.routes.map(key));
  for (const k of codeApis) {
    if (plannedApis.has(k)) lines.push(`API ${k}: 予定の API が、もうコードにある（予定のままになっている。${plannedApis.get(k).planned_for} の印を外す）`);
    else if (!yamlApis.has(k)) lines.push(`API ${k}: コードにあるが apis.yaml にない`);
  }
  for (const k of yamlApis) if (!codeApis.has(k)) lines.push(`API ${k}: apis.yaml にあるがコードにない`);

  const interfaces = design.interfaces ?? [];
  const otherEnv = design.otherEnv ?? [];
  const yamlEnv = new Set([
    ...interfaces.filter((i) => !isPlanned(i)).flatMap((i) => list(i.env)),
    ...otherEnv.filter((e) => !isPlanned(e)).map((e) => e.name),
  ]);
  /** まだ使っていない環境変数の名前と、その予定の slug */
  const plannedEnv = new Map();
  for (const i of interfaces) {
    const names = isPlanned(i) ? [...list(i.env), ...list(i.planned_env)] : list(i.planned_env);
    for (const name of names) plannedEnv.set(name, i.planned_for);
  }
  for (const e of otherEnv.filter(isPlanned)) plannedEnv.set(e.name, e.planned_for);

  const codeEnv = new Set(code.envNames);
  for (const name of codeEnv) {
    if (yamlEnv.has(name)) continue;
    if (plannedEnv.has(name)) lines.push(`環境変数 ${name}: 予定の環境変数が、もうコードで使われている（予定のままになっている。${plannedEnv.get(name)} の印を外す）`);
    else lines.push(`環境変数 ${name}: コードで使っているが interfaces.yaml（つながりの env にも other_env にも）にない`);
  }
  for (const name of yamlEnv) {
    if (!codeEnv.has(name)) lines.push(`環境変数 ${name}: interfaces.yaml にあるがコードで使われていない`);
  }
  return lines;
}
