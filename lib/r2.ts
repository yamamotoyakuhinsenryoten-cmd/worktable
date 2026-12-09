import dotenv from "dotenv";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

dotenv.config({ path: ".env" });
dotenv.config({ path: ".env.local" });

export type R2Bucket = "public" | "staging";

let client: S3Client | null = null;

function getClient() {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;

  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY が設定されていません",
    );
  }

  client ??= new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
  return client;
}

function bucketName(bucket: R2Bucket) {
  const name = bucket === "public" ? process.env.R2_BUCKET_NAME : process.env.R2_STAGING_BUCKET_NAME;
  if (!name) {
    throw new Error(bucket === "public" ? "R2_BUCKET_NAME が設定されていません" : "R2_STAGING_BUCKET_NAME が設定されていません");
  }
  return name;
}

export async function uploadToR2(
  key: string,
  body: Buffer,
  contentType: string,
  bucket: R2Bucket = "public",
) {
  await getClient().send(
    new PutObjectCommand({
      Bucket: bucketName(bucket),
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

/**
 * ブラウザから R2 へ直接置くための、署名付きURL（10分有効）を作る。
 *
 * 1. 置き先のバケットと名前を決める
 * 2. 種類と大きさも署名に含めて、違うファイルを置けないようにする
 *
 * @example
 * await createUploadUrl("staging", "tmp/…", "image/jpeg", 1234); // => "https://…?X-Amz-Signature=…"
 */
export async function createUploadUrl(bucket: R2Bucket, key: string, contentType: string, contentLength: number) {
  return getSignedUrl(
    getClient(),
    new PutObjectCommand({ Bucket: bucketName(bucket), Key: key, ContentType: contentType, ContentLength: contentLength }),
    // 種類と大きさも署名に含め、違うファイルを置けないようにする
    { expiresIn: 600, signableHeaders: new Set(["content-type", "content-length"]) },
  );
}

/**
 * 保存先のファイルの大きさと種類を調べる（ないときは null）。
 *
 * 1. R2 にファイルの情報だけを問い合わせる
 * 2. 404 なら null、それ以外の失敗はそのまま投げる
 *
 * @example
 * await headR2Object("public", "media/….jpg"); // => { size: 234666, contentType: "image/jpeg" }
 */
export async function headR2Object(bucket: R2Bucket, key: string) {
  try {
    const result = await getClient().send(new HeadObjectCommand({ Bucket: bucketName(bucket), Key: key }));
    return { size: Number(result.ContentLength ?? 0), contentType: result.ContentType ?? "" };
  } catch (error) {
    if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null;
    throw error;
  }
}

/**
 * 保存先のファイルを読む（範囲を指定すれば、その部分だけ）。
 *
 * 1. 範囲があれば Range をつけて R2 から読む
 * 2. 中身をバイト列で返す
 *
 * @example
 * await readR2Object("public", "media/….mov", { start: 0, end: 16 }); // => Uint8Array(16)
 */
export async function readR2Object(bucket: R2Bucket, key: string, range?: { start: number; end: number }) {
  const result = await getClient().send(new GetObjectCommand({
    Bucket: bucketName(bucket),
    Key: key,
    Range: range ? `bytes=${range.start}-${range.end - 1}` : undefined,
  }));
  if (!result.Body) throw new Error("保存先のファイルを読めませんでした");
  return result.Body.transformToByteArray();
}

/**
 * 保存先のファイルを消す（ファイルがすでにない場合も成功として扱われる）。
 *
 * 1. 指定したバケットの、指定した名前のファイルを消す
 *
 * @example
 * await deleteR2Object("public", "media/….jpg"); // => undefined
 */
export async function deleteR2Object(bucket: R2Bucket, key: string) {
  await getClient().send(new DeleteObjectCommand({ Bucket: bucketName(bucket), Key: key }));
}
