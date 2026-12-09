import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { env } from "./env.mjs";

let client = null;
function s3() {
  const e = env();
  client ??= new S3Client({
    region: "auto",
    endpoint: `https://${e.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: e.R2_ACCESS_KEY_ID, secretAccessKey: e.R2_SECRET_ACCESS_KEY },
  });
  return client;
}

export function bucketName(bucket) {
  return bucket === "staging" ? env().R2_STAGING_BUCKET_NAME : env().R2_BUCKET_NAME;
}

/** ファイルがあれば大きさと種類、なければ null */
export async function head(bucket, key) {
  try {
    const r = await s3().send(new HeadObjectCommand({ Bucket: bucketName(bucket), Key: key }));
    return { size: Number(r.ContentLength ?? 0), contentType: r.ContentType ?? "" };
  } catch (error) {
    if (error?.$metadata?.httpStatusCode === 404) return null;
    throw error;
  }
}

export async function read(bucket, key) {
  const r = await s3().send(new GetObjectCommand({ Bucket: bucketName(bucket), Key: key }));
  return Buffer.from(await r.Body.transformToByteArray());
}

/** 完全一致のキー1つだけを消す（プレフィックスでは消さない） */
export async function removeExact(bucket, key) {
  if (typeof key !== "string" || !/^(media|tmp)\/[0-9a-f-]{36}(\.[a-z0-9]+)?$/i.test(key)) {
    throw new Error(`消す対象のキーの形が想定外です: ${key}`);
  }
  await s3().send(new DeleteObjectCommand({ Bucket: bucketName(bucket), Key: key }));
}
