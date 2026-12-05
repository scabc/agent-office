import { Router } from 'express';
import {
  ApprovalConflictError,
  ApprovalNotFoundError,
  type PolicyGate,
} from '../engine/policyGate.ts';

export function createApprovalsRouter(policyGate: PolicyGate): Router {
  const router = Router();

  router.post('/approvals/:id/decide', async (req, res) => {
    const { decision } = req.body as { decision?: 'approve' | 'reject' };
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'decision 必须为 approve 或 reject' });
      return;
    }

    try {
      const result = await policyGate.decideApproval(req.params.id, decision);
      res.json(result);
    } catch (err) {
      if (err instanceof ApprovalNotFoundError) {
        res.status(404).json({ error: err.message });
        return;
      }
      if (err instanceof ApprovalConflictError) {
        res.status(409).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  return router;
}
