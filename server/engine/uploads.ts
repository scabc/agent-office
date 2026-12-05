import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AttachmentRef } from '../../shared/types.ts';

export interface ResolvedAttachment extends AttachmentRef {
  base64Data?: string;
  textContent?: string;
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_EXTRACT_CHARS = 24_000;

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.csv',
  '.tsv',
  '.yaml',
  '.yml',
  '.xml',
  '.html',
  '.css',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.sql',
  '.sh',
  '.log',
  '.env',
]);

export function isAllowedMimeOrExt(mimeType: string, fileName: string): { allowed: boolean; isImage: boolean; isText: boolean } {
  const mime = mimeType.toLowerCase().split(';')[0].trim();
  if (ALLOWED_IMAGE_MIMES.has(mime)) {
    return { allowed: true, isImage: true, isText: false };
  }
  const ext = path.extname(fileName).toLowerCase();
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    mime === 'application/typescript' ||
    TEXT_EXTENSIONS.has(ext)
  ) {
    return { allowed: true, isImage: false, isText: true };
  }
  return { allowed: false, isImage: false, isText: false };
}

function detectRasterImageMime(buffer: Buffer): string | null {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 6 &&
    (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buffer.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return 'image/gif';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function sanitizeFilename(name: string): string {
  const base = path.basename(name || 'attachment').replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
  return base.slice(0, 120) || 'attachment';
}

interface StoredMeta {
  ref: AttachmentRef;
  fileNameOnDisk: string;
}

export class UploadManager {
  private readonly dir: string | null;
  private memoryStore = new Map<string, { ref: AttachmentRef; buffer: Buffer }>();

  constructor(dataDir: string) {
    if (!dataDir || dataDir === ':memory:') {
      this.dir = null;
      return;
    }
    this.dir = path.join(dataDir, 'uploads');
    fs.mkdirSync(this.dir, { recursive: true });
  }

  saveUpload(input: { name: string; mimeType: string; base64Data: string }): AttachmentRef {
    const cleanName = sanitizeFilename(input.name);
    const mime = (input.mimeType || 'application/octet-stream').toLowerCase().split(';')[0].trim();
    const kind = isAllowedMimeOrExt(mime, cleanName);
    if (!kind.allowed) {
      throw new Error(`不支持的附件格式：${mime || cleanName}（支持常见图片与文本/代码/JSON/Markdown/CSV 文件）`);
    }

    const rawB64 = input.base64Data.includes(',') ? input.base64Data.split(',')[1] : input.base64Data;
    const buffer = Buffer.from(rawB64, 'base64');
    if (buffer.length === 0) {
      throw new Error('附件内容不能为空');
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      throw new Error(`附件体积超过上限（最大 ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB）`);
    }

    let verifiedMime = 'text/plain';
    if (kind.isImage) {
      const detected = detectRasterImageMime(buffer);
      if (!detected) {
        throw new Error('图片文件头校验失败：仅支持真实的 PNG / JPEG / GIF / WEBP 光栅图片');
      }
      verifiedMime = detected;
    } else {
      // Force safe plain-text MIME on disk/serving so HTML/SVG/JS uploads can never execute in same origin
      verifiedMime = mime === 'application/json' || path.extname(cleanName).toLowerCase() === '.json'
        ? 'application/json'
        : 'text/plain';
    }

    const id = `att-${crypto.randomUUID()}`;
    const textPreview = kind.isText
      ? buffer.toString('utf8').slice(0, 400)
      : undefined;

    const ref: AttachmentRef = {
      id,
      name: cleanName,
      mimeType: verifiedMime,
      sizeBytes: buffer.length,
      isImage: kind.isImage,
      url: `/api/uploads/${id}`,
      textPreview,
    };

    if (!this.dir) {
      if (this.memoryStore.size >= 64) {
        const oldestKey = this.memoryStore.keys().next().value;
        if (oldestKey) this.memoryStore.delete(oldestKey);
      }
      this.memoryStore.set(id, { ref, buffer });
      return ref;
    }

    const safeExt = path.extname(cleanName).slice(0, 16);
    const fileNameOnDisk = `${id}${safeExt}`;
    fs.writeFileSync(path.join(this.dir, fileNameOnDisk), buffer);
    const meta: StoredMeta = { ref, fileNameOnDisk };
    fs.writeFileSync(path.join(this.dir, `${id}.meta.json`), JSON.stringify(meta), 'utf8');
    return ref;
  }

  readUploadFile(id: string): { buffer: Buffer; ref: AttachmentRef } | null {
    if (!/^att-[a-zA-Z0-9_-]+$/.test(id)) return null;
    if (!this.dir) {
      const mem = this.memoryStore.get(id);
      return mem ? { buffer: mem.buffer, ref: mem.ref } : null;
    }
    const metaPath = path.join(this.dir, `${id}.meta.json`);
    if (!fs.existsSync(metaPath)) return null;
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as StoredMeta;
      const binPath = path.join(this.dir, meta.fileNameOnDisk);
      if (!fs.existsSync(binPath)) return null;
      return { buffer: fs.readFileSync(binPath), ref: meta.ref };
    } catch {
      return null;
    }
  }

  getAttachmentRef(id: string): AttachmentRef | null {
    if (!/^att-[a-zA-Z0-9_-]+$/.test(id)) return null;
    if (!this.dir) {
      const mem = this.memoryStore.get(id);
      return mem ? mem.ref : null;
    }
    const metaPath = path.join(this.dir, `${id}.meta.json`);
    if (!fs.existsSync(metaPath)) return null;
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as StoredMeta;
      const binPath = path.join(this.dir, meta.fileNameOnDisk);
      if (!fs.existsSync(binPath)) return null;
      return meta.ref;
    } catch {
      return null;
    }
  }

  loadAttachmentPayloads(refs?: AttachmentRef[]): ResolvedAttachment[] {
    if (!refs || refs.length === 0) return [];
    const resolved: ResolvedAttachment[] = [];
    for (const r of refs) {
      const file = this.readUploadFile(r.id);
      if (!file) {
        resolved.push({ ...r });
        continue;
      }
      if (file.ref.isImage) {
        resolved.push({
          ...file.ref,
          base64Data: file.buffer.toString('base64'),
        });
      } else {
        resolved.push({
          ...file.ref,
          textContent: file.buffer.toString('utf8').slice(0, MAX_TEXT_EXTRACT_CHARS),
        });
      }
    }
    return resolved;
  }
}
