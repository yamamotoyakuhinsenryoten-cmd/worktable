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

export async function createUploadUrl(bucket: R2Bucket, key: string, contentType: string, contentLength: number) {
  return getSignedUrl(
    getClient(),
    new PutObjectCommand({ Bucket: bucketName(bucket), Key: key, ContentType: contentType, ContentLength: contentLength }),
    // 種類と大きさも署名に含め、違うファイルを置けないようにする
    { expiresIn: 600, signableHeaders: new Set(["content-type", "content-length"]) },
  );
}

export async function headR2Object(bucket: R2Bucket, key: string) {
  try {
    const result = await getClient().send(new HeadObjectCommand({ Bucket: bucketName(bucket), Key: key }));
    return { size: Number(result.ContentLength ?? 0), contentType: result.ContentType ?? "" };
  } catch (error) {
    if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null;
    throw error;
  }
}

export async function readR2Object(bucket: R2Bucket, key: string, range?: { start: number; end: number }) {
  const result = await getClient().send(new GetObjectCommand({
    Bucket: bucketName(bucket),
    Key: key,
    Range: range ? `bytes=${range.start}-${range.end - 1}` : undefined,
  }));
  if (!result.Body) throw new Error("保存先のファイルを読めませんでした");
  return result.Body.transformToByteArray();
}

// ファイルがすでにない場合も成功として扱われる
export async function deleteR2Object(bucket: R2Bucket, key: string) {
  await getClient().send(new DeleteObjectCommand({ Bucket: bucketName(bucket), Key: key }));
}
