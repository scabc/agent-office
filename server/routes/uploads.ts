import { Router } from 'express';
import type { UploadManager } from '../engine/uploads.ts';

export function createUploadsRouter(uploads: UploadManager): Router {
  const router = Router();

  router.post('/uploads', (req, res) => {
    const { name, mimeType, base64Data } = req.body as {
      name?: string;
      mimeType?: string;
      base64Data?: string;
    };
    if (!name || !base64Data) {
      res.status(400).json({ error: '缺少文件名或文件内容' });
      return;
    }
    try {
      const attachment = uploads.saveUpload({
        name,
        mimeType: mimeType || 'application/octet-stream',
        base64Data,
      });
      res.status(201).json({ attachment });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/uploads/:id', (req, res) => {
    const found = uploads.readUploadFile(req.params.id);
    if (!found) {
      res.status(404).json({ error: '附件不存在' });
      return;
    }
    const safeName = found.ref.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const encodedName = encodeURIComponent(found.ref.name).replace(/[!'()*]/g,
      (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    const filename = `filename="${safeName}"; filename*=UTF-8''${encodedName}`;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Cache-Control', 'private, max-age=86400');
    if (found.ref.isImage) {
      res.setHeader('Content-Type', found.ref.mimeType);
      res.setHeader('Content-Disposition', `inline; ${filename}`);
    } else {
      // Never serve uploaded HTML/SVG/JS with executable MIME types in same origin
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; ${filename}`);
    }
    res.send(found.buffer);
  });

  return router;
}
