import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AttachmentRef } from '../../shared/types.ts';
import type { UploadManager } from './uploads.ts';

export const MAX_COMMISSION_IMAGES = 4;
const MAX_BYTES = 10 * 1024 * 1024;
const MIMES: Record<string, string> = { '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.gif':'image/gif' };

export function createCommissionImageDrop(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-delivery-'));
}

export function removeCommissionImageDrop(dir: string | undefined): void {
  if (dir) try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Do not replace the run outcome with a cleanup error. */ }
}

export function collectCommissionImages(dir: string, names: string[], uploads: UploadManager): AttachmentRef[] {
  if (names.length === 0 || names.length > MAX_COMMISSION_IMAGES || new Set(names).size !== names.length) {
    throw new Error('请在交付回执中列出 1–4 个不重复的图片文件名');
  }
  if (fs.realpathSync(dir) !== path.join(fs.realpathSync(os.tmpdir()), path.basename(dir))) {
    throw new Error('交付目录已被替换');
  }
  const data = names.map((name) => {
    if (!name || name.length > 120 || /[\/\\:\u0000-\u001f]/.test(name) || name.startsWith('.')) {
      throw new Error('只接受交付目录内的图片文件名，不接受路径');
    }
    const ext = path.extname(name).toLowerCase();
    const mimeType = Object.hasOwn(MIMES, ext) ? MIMES[ext] : null;
    if (!mimeType) throw new Error('只接受 PNG、JPEG、WebP 或 GIF 图片');
    const file = path.join(dir, name);
    // An initial lstat also covers platforms where the no-follow flag is unavailable.
    const entry = fs.lstatSync(file);
    if (!entry.isFile() || entry.nlink !== 1 || entry.size < 1 || entry.size > MAX_BYTES) {
      throw new Error('交付图片须是普通文件，每张最多 10 MB');
    }
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1 || stat.dev !== entry.dev || stat.ino !== entry.ino || stat.size < 1 || stat.size > MAX_BYTES) {
        throw new Error('交付图片在读取前发生变化');
      }
      const bytes = Buffer.alloc(stat.size + 1);
      let size = 0;
      while (size < bytes.length) {
        const n = fs.readSync(fd, bytes, size, bytes.length - size, null);
        if (!n) break;
        size += n;
      }
      if (size !== stat.size) throw new Error('交付图片在读取时发生变化');
      return { name, mimeType, base64Data: bytes.subarray(0, size).toString('base64') };
    } finally { fs.closeSync(fd); }
  });
  return data.map(item => uploads.saveUpload(item));
}
