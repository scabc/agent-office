import React from 'react';
import type { AttachmentRef } from '@shared/types';
import { api } from '../api/client';

const MIME = new Set(['image/png','image/jpeg','image/webp','image/gif']);
export async function uploadCommissionImages(files: File[]): Promise<AttachmentRef[]> {
  if (files.length > 4 || files.some(f => !MIME.has(f.type) || f.size > 10 * 1024 * 1024 || !f.size)) {
    throw new Error('最多四张 PNG、JPEG、WebP 或 GIF，每张最多 10 MB。');
  }
  const uploaded: AttachmentRef[] = [];
  for (const f of files) {
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('无法读取 ' + f.name));
      reader.readAsDataURL(f);
    });
    const { attachment } = await api.uploadAttachment({ name: f.name, mimeType: f.type, base64Data });
    uploaded.push(attachment);
  }
  return uploaded;
}

export function CommissionImages({images}: { images: AttachmentRef[] }) {
  const local = images.filter(r => r.isImage && /^att-[\w-]+$/.test(r.id));
  return <div className="dr-images">{local.map((r) => {
    const url = '/api/uploads/' + encodeURIComponent(r.id);
    return <figure key={r.id}><a href={url} target="_blank" rel="noopener noreferrer">
      <img src={url} alt={r.name} loading="lazy" /></a><figcaption>{r.name}</figcaption></figure>;
  })}</div>;
}
