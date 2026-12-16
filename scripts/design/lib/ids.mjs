// ページの中のアンカー（id）の作り方。render.mjs と validate.mjs で同じものを使う。

/** 用語の id。用語の文字をそのまま使う。ただし空白は id に使えないので _ にする */
export const termId = (term) => String(term).replace(/\s+/g, "_");

/** API の id。メソッドとパスから作り、/、[、] は - にする（例 PATCH--api-sessions--id-） */
export const apiId = (api) => `${api.method}-${api.path}`.replace(/[/[\]]/g, "-");
