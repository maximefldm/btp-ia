import "server-only";
import { createReadStream } from "node:fs";
import { mkdir, open, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import path from "node:path";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, HeadObjectCommand, ListPartsCommand, S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, ListObjectsV2Command, UploadPartCommand } from "@aws-sdk/client-s3";
import { AppError } from "./errors";

/**
 * Stockage objet : disque local (dev) ou S3 compatible (prod).
 * Les clés sont générées côté serveur (`<companyId>/<uuid>`), jamais à partir d'un nom fourni par l'utilisateur.
 */
export interface Storage {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
  /** Adresse temporaire pour envoyer un gros fichier sans passer par l'application (S3 seulement). */
  putUrl?(key: string, contentType: string): Promise<string>;
  size?(key: string): Promise<number>;
  /** Morceau d'un fichier (fin comprise), sans charger le reste. */
  range(key: string, start: number, end: number): Promise<{ bytes: Uint8Array; size: number }>;
  /** Fichier entier au fil de l'eau. */
  stream(key: string): Promise<ReadableStream>;
  /** Envoi en morceaux, qui reprend après une coupure (S3 seulement). */
  parts?: {
    start(key: string, contentType: string): Promise<string>;
    urls(key: string, uploadId: string, numbers: number[]): Promise<string[]>;
    /** Numéros déjà reçus. null : cet envoi n'existe plus. */
    done(key: string, uploadId: string): Promise<{ number: number; etag: string; size: number }[] | null>;
    finish(key: string, uploadId: string, parts: { number: number; etag: string }[]): Promise<void>;
    abort(key: string, uploadId: string): Promise<void>;
  };
  /** Clés déposées avant `before` (purge des fichiers orphelins). */
  listOlderThan(before: Date): AsyncIterable<string>;
}

const KEY_RE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}$/;
function checkKey(key: string) {
  if (!KEY_RE.test(key)) throw new AppError("Clé de stockage invalide", "invalid");
}

function localStorage(): Storage {
  const root = path.resolve(process.env.STORAGE_LOCAL_DIR || (process.env.VERCEL ? "/tmp/uploads" : "./uploads"));
  const file = (key: string) => {
    checkKey(key);
    return path.join(root, key);
  };
  return {
    async put(key, body) {
      const f = file(key);
      await mkdir(path.dirname(f), { recursive: true });
      await writeFile(f, body);
    },
    async get(key) {
      return new Uint8Array(await readFile(file(key)));
    },
    async remove(key) {
      await rm(file(key), { force: true });
    },
    async range(key, start, end) {
      const f = await open(file(key));
      try {
        const { size } = await f.stat();
        const bytes = new Uint8Array(Math.max(0, Math.min(end, size - 1) - start + 1));
        await f.read(bytes, 0, bytes.length, start);
        return { bytes, size };
      } finally {
        await f.close();
      }
    },
    async stream(key) {
      return Readable.toWeb(createReadStream(file(key))) as ReadableStream;
    },
    async *listOlderThan(before) {
      const dirs = await readdir(root).catch(() => [] as string[]);
      for (const dir of dirs) {
        const entries = await readdir(path.join(root, dir)).catch(() => [] as string[]);
        for (const name of entries) {
          const key = `${dir}/${name}`;
          if (!KEY_RE.test(key)) continue;
          const s = await stat(path.join(root, key)).catch(() => null);
          if (s?.isFile() && s.mtime < before) yield key;
        }
      }
    },
  };
}

function s3Storage(): Storage {
  const bucket = process.env.S3_BUCKET;
  if (!bucket || !process.env.S3_ACCESS_KEY || !process.env.S3_SECRET_KEY) {
    throw new AppError("Stockage S3 non configuré (S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY)", "invalid");
  }
  const client = new S3Client({
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: !!process.env.S3_ENDPOINT,
    // Sans cela, la signature d'un envoi direct exigerait une somme de contrôle que le navigateur ne calcule pas.
    requestChecksumCalculation: "WHEN_REQUIRED",
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY, secretAccessKey: process.env.S3_SECRET_KEY },
  });
  return {
    async put(key, body, contentType) {
      checkKey(key);
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
    },
    async get(key) {
      checkKey(key);
      const r = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!r.Body) throw new AppError("Fichier introuvable", "not_found");
      return r.Body.transformToByteArray();
    },
    async remove(key) {
      checkKey(key);
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async putUrl(key, contentType) {
      checkKey(key);
      return getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }), { expiresIn: 900 });
    },
    async size(key) {
      checkKey(key);
      return (await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))).ContentLength ?? 0;
    },
    async range(key, start, end) {
      checkKey(key);
      const r = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=${start}-${end}` }));
      if (!r.Body) throw new AppError("Fichier introuvable", "not_found");
      const bytes = await r.Body.transformToByteArray();
      return { bytes, size: Number(r.ContentRange?.split("/")[1]) || start + bytes.length };
    },
    async stream(key) {
      checkKey(key);
      const r = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!r.Body) throw new AppError("Fichier introuvable", "not_found");
      return r.Body.transformToWebStream();
    },
    parts: {
      async start(key, contentType) {
        checkKey(key);
        const r = await client.send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }));
        if (!r.UploadId) throw new Error("Envoi en morceaux refusé par le stockage");
        return r.UploadId;
      },
      async urls(key, uploadId, numbers) {
        checkKey(key);
        return Promise.all(numbers.map((n) => getSignedUrl(client, new UploadPartCommand({ Bucket: bucket, Key: key, UploadId: uploadId, PartNumber: n }), { expiresIn: 3600 })));
      },
      async done(key, uploadId) {
        checkKey(key);
        const out: { number: number; etag: string; size: number }[] = [];
        let marker: string | undefined;
        try {
          do {
            const r = await client.send(new ListPartsCommand({ Bucket: bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker }));
            for (const p of r.Parts ?? []) if (p.PartNumber && p.ETag) out.push({ number: p.PartNumber, etag: p.ETag, size: p.Size ?? 0 });
            marker = r.IsTruncated ? r.NextPartNumberMarker : undefined;
          } while (marker);
        } catch (e) {
          if ((e as { name?: string }).name === "NoSuchUpload") return null;
          throw e;
        }
        return out;
      },
      async finish(key, uploadId, parts) {
        checkKey(key);
        await client.send(new CompleteMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.number, ETag: p.etag })) } }));
      },
      async abort(key, uploadId) {
        checkKey(key);
        await client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }));
      },
    },
    async *listOlderThan(before) {
      let token: string | undefined;
      do {
        const r = await client.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token, MaxKeys: 1000 }));
        for (const o of r.Contents ?? []) if (o.Key && KEY_RE.test(o.Key) && o.LastModified && o.LastModified < before) yield o.Key;
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (token);
    },
  };
}

let instance: Storage | null = null;
export function storage(): Storage {
  instance ??= process.env.STORAGE_DRIVER === "s3" ? s3Storage() : localStorage();
  return instance;
}
