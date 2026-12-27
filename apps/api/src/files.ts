import express, { Request, Response } from "express";
import mongoose from "mongoose";
import { access, mkdir, readFile, writeFile } from "fs/promises";
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import { join } from "path";
import { connect } from "net";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { HttpError } from "./http";

const MAGIC: Record<string, string> = {
  "image/jpeg": "ffd8ff",
  "image/png": "89504e47",
  "application/pdf": "25504446",
};
const bucket = (name: string) => new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: name });
const DIR = process.env.FILES_DIR;
const onDisk = (name: string, id: unknown) => join(DIR!, name, String(id));

// Refuses PDFs that carry scripts, and asks ClamAV too when CLAMD_HOST is set.
async function screen(data: Buffer, mime: string) {
  if (mime === "application/pdf" && /\/(JavaScript|JS|Launch|EmbeddedFile)\b/.test(data.toString("latin1")))
    throw new HttpError(400, "That PDF contains active content and isn't accepted");
  if (!process.env.CLAMD_HOST) return;
  const reply = await new Promise<string>((ok, no) => {
    const s = connect(3310, process.env.CLAMD_HOST!, () => {
      const size = Buffer.alloc(4);
      size.writeUInt32BE(data.length);
      s.write("zINSTREAM\0");
      s.write(size);
      s.write(data);
      s.write(Buffer.alloc(4));
    });
    let out = "";
    s.on("data", (d) => (out += d))
      .on("end", () => ok(out))
      .on("error", no)
      .setTimeout(15000, () => s.destroy(new Error("scan timeout")));
  });
  if (!reply.includes("OK")) throw new HttpError(400, "That file failed the virus check");
}

export const rawFile = express.raw({ type: Object.keys(MAGIC), limit: "5mb" });

// Checks the file's first bytes, so the declared type can't be faked.
export async function store(req: Request, name: string, allowed = Object.keys(MAGIC)) {
  const mime = String(req.get("content-type"));
  if (!allowed.includes(mime) || !Buffer.isBuffer(req.body) || !req.body.toString("hex", 0, 4).startsWith(MAGIC[mime]))
    throw new HttpError(400, "That file type isn't accepted");
  await screen(req.body, mime);
  if (DIR) {
    const fileId = new mongoose.Types.ObjectId();
    await mkdir(join(DIR, name), { recursive: true });
    await writeFile(onDisk(name, fileId), seal(req.body));
    return { fileId, mime };
  }
  const up = bucket(name).openUploadStream(name);
  await pipeline(Readable.from([seal(req.body)]), up);
  return { fileId: up.id, mime };
}
export async function send(res: Response, name: string, id: mongoose.Types.ObjectId, mime: string) {
  res.set("Content-Type", mime);
  // files saved before FILES_DIR was set are still read from the database
  const disk =
    DIR &&
    (await access(onDisk(name, id)).then(
      () => true,
      () => false,
    ));
  const chunks: Buffer[] = [];
  if (!disk) for await (const chunk of bucket(name).openDownloadStream(id)) chunks.push(chunk);
  res.end(unseal(disk ? await readFile(onDisk(name, id)) : Buffer.concat(chunks)));
}

// AES-256-GCM when FILE_KEY (64 hex characters) is set. Older unencrypted files stay readable.
const MARK = Buffer.from("LUE1");
export function seal(data: Buffer) {
  if (!process.env.FILE_KEY) return data;
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", Buffer.from(process.env.FILE_KEY, "hex"), iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([MARK, iv, c.getAuthTag(), body]);
}
export function unseal(data: Buffer) {
  if (!data.subarray(0, 4).equals(MARK)) return data;
  const d = createDecipheriv("aes-256-gcm", Buffer.from(process.env.FILE_KEY!, "hex"), data.subarray(4, 16));
  d.setAuthTag(data.subarray(16, 32));
  return Buffer.concat([d.update(data.subarray(32)), d.final()]);
}
