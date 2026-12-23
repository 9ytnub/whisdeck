// Where recordings are kept: a private Vercel Blob store, or a folder when DATA_DIR is set.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import * as blob from "@vercel/blob";

const dir = process.env.DATA_DIR;
const missing = (e) => { if (e.code !== "ENOENT") throw e; return null; };

/** The same four calls as Vercel Blob. The first line of each file is its type. */
const folder = {
  async put(path, data, { contentType }) { const file = join(dir, path); await mkdir(dirname(file), { recursive: true }); await writeFile(file, Buffer.concat([Buffer.from(`${contentType}\n`), data])); },
  async list({ prefix }) { return { blobs: ((await readdir(join(dir, prefix)).catch(missing)) ?? []).map((name) => ({ pathname: prefix + name })) }; },
  async get(path) {
    const data = await readFile(join(dir, path)).catch(missing);
    if (!data) return null;
    const line = data.indexOf(10);
    return { statusCode: 200, stream: new Blob([data.subarray(line + 1)]).stream(), blob: { contentType: data.subarray(0, line).toString() } };
  },
  async del(paths) { for (const path of paths) await rm(join(dir, path), { force: true }); },
};

/** Tests put a stand-in here. */
export const files = dir ? { ...folder } : { put: blob.put, get: blob.get, list: blob.list, del: blob.del };
export const canKeepFiles = () => !!(dir || process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
