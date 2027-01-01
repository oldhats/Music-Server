import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { IPicture } from "music-metadata";

export const coversDir = path.resolve(process.env.COVERS_DIR ?? "covers");

// Only these formats are cached. The format comes from the file's tags, so it
// must never be used to build a file name directly.
const EXTENSIONS: Record<string, string | undefined> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
const fileNames = (albumId: number) =>
  Object.values(EXTENSIONS).map((ext) => `${albumId}.${ext}`);

// File name of the album's cached cover, or undefined
export const findCover = (albumId: number) =>
  fileNames(albumId).find((name) => existsSync(path.join(coversDir, name)));

export async function saveCover(albumId: number, { format, data }: IPicture) {
  const ext = EXTENSIONS[format];
  if (!ext) return;
  await mkdir(coversDir, { recursive: true });
  // Write then rename, so another request never sees half a file
  const temp = path.join(coversDir, `${randomUUID()}.tmp`);
  try {
    await writeFile(temp, data);
    await rename(temp, path.join(coversDir, `${albumId}.${ext}`));
  } finally {
    await rm(temp, { force: true });
  }
}

export async function removeCover(albumId: number) {
  for (const name of fileNames(albumId))
    await rm(path.join(coversDir, name), { force: true });
}
