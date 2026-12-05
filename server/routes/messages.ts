import { Router } from 'express';
import type { AttachmentRef } from '../../shared/types.ts';
import type { OfficeRepo } from '../db/repo.ts';
import type { Orchestrator } from '../engine/orchestrator.ts';
import type { UploadManager } from '../engine/uploads.ts';

export function createMessagesRouter(
  orchestrator: Orchestrator,
  repo: OfficeRepo,
  uploads?: UploadManager,
): Router {
  const router = Router();

  router.get('/messages', (req, res) => {
    const roomId = typeof req.query.room_id === 'string' ? req.query.room_id : 'room-main';
    const rawBefore = typeof req.query.before === 'string' ? req.query.before.trim() : '';
    const beforeId = typeof req.query.before_id === 'string' ? req.query.before_id.trim() : '';
    const beforeRowId = /^\d+$/.test(rawBefore) ? Number(rawBefore) : null;
    const limit =
      typeof req.query.limit === 'string' && Number.isFinite(Number(req.query.limit))
        ? Number(req.query.limit)
        : 50;
    const search = typeof req.query.q === 'string' ? req.query.q : undefined;
    const senderId = typeof req.query.sender_id === 'string' ? req.query.sender_id : undefined;

    const page = repo.listMessagesPage({
      roomId,
      beforeRowId,
      beforeId: beforeId || (!beforeRowId && rawBefore ? rawBefore : undefined),
      limit,
      search,
      senderId,
    });
    res.json(page);
  });

  router.post('/messages', (req, res) => {
    const { room_id, content, reply_to_id, attachments } = req.body as {
      room_id?: string;
      content?: string;
      reply_to_id?: string | null;
      attachments?: AttachmentRef[];
    };
    if (!content || !content.trim()) {
      res.status(400).json({ error: '消息内容不能为空' });
      return;
    }

    const roomId = typeof room_id === 'string' && room_id.trim() ? room_id.trim() : 'room-main';
    const room = repo.getRoom(roomId);
    if (!room) {
      res.status(404).json({ error: '目标房间不存在' });
      return;
    }

    let validReplyToId: string | null = null;
    if (reply_to_id) {
      const parent = repo.getMessage(reply_to_id);
      if (!parent || parent.room_id !== roomId) {
        res.status(400).json({ error: '引用回复的目标消息不存在或不在当前房间内' });
        return;
      }
      validReplyToId = parent.id;
    }

    let resolvedAttachments: AttachmentRef[] | undefined;
    if (Array.isArray(attachments) && attachments.length > 0) {
      if (!uploads) {
        res.status(400).json({ error: '当前实例未启用附件服务' });
        return;
      }
      const verified: AttachmentRef[] = [];
      for (const att of attachments) {
        const id = att && typeof att.id === 'string' ? att.id.trim() : '';
        if (!id) {
          res.status(400).json({ error: '附件参数缺少有效 id' });
          return;
        }
        const ref = uploads.getAttachmentRef(id);
        if (!ref) {
          res.status(400).json({ error: `附件 ${id} 不存在或已过期` });
          return;
        }
        verified.push(ref);
      }
      resolvedAttachments = verified;
    }

    const { userMessage } = orchestrator.handleUserMessage({
      roomId,
      content: content.trim(),
      replyToId: validReplyToId,
      attachments: resolvedAttachments,
    });
    res.status(201).json({ message: userMessage });
  });

  router.post('/messages/:id/retry', (req, res) => {
    try {
      const result = orchestrator.retryMessage(req.params.id);
      res.status(202).json({ ok: true, ...result });
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg === '消息不存在' ? 404 : 400).json({ error: msg });
    }
  });

  router.post('/discussions/:id/stop', (req, res) => {
    const updated = orchestrator.stopDiscussion(req.params.id);
    if (!updated) {
      res.status(404).json({ error: '讨论线程不存在' });
      return;
    }
    res.json({ discussion: updated });
  });

  return router;
}
