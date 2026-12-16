// API一覧（apis.yaml）と IF一覧（interfaces.yaml）を、コードの API と環境変数に突き合わせる。

/** @returns {string[]} ずれを日本語の1行ずつで返す。なければ [] */
export function diffCode(design, code) {
  const lines = [];
  const key = (r) => `${r.method} ${r.path}`;
  const yamlApis = new Set((design.apis ?? []).map(key));
  const codeApis = new Set(code.routes.map(key));
  for (const k of codeApis) if (!yamlApis.has(k)) lines.push(`API ${k}: コードにあるが apis.yaml にない`);
  for (const k of yamlApis) if (!codeApis.has(k)) lines.push(`API ${k}: apis.yaml にあるがコードにない`);

  const yamlEnv = new Set([
    ...(design.interfaces ?? []).flatMap((i) => (Array.isArray(i.env) ? i.env : [])),
    ...(design.otherEnv ?? []).map((e) => e.name),
  ]);
  const codeEnv = new Set(code.envNames);
  for (const name of codeEnv) {
    if (!yamlEnv.has(name)) lines.push(`環境変数 ${name}: コードで使っているが interfaces.yaml（つながりの env にも other_env にも）にない`);
  }
  for (const name of yamlEnv) {
    if (!codeEnv.has(name)) lines.push(`環境変数 ${name}: interfaces.yaml にあるがコードで使われていない`);
  }
  return lines;
}
