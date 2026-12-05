import crypto from 'node:crypto';
import { Router } from 'express';
import type { TaskPriority, TaskStatus } from '../../shared/types.ts';
import type { OfficeRepo } from '../db/repo.ts';
import type { OfficeHub } from '../engine/hub.ts';
import type { Orchestrator } from '../engine/orchestrator.ts';

const VALID_STATUSES = new Set<TaskStatus>(['todo', 'in_progress', 'review', 'done']);
const VALID_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high']);

export function createTasksRouter(
  repo: OfficeRepo,
  hub: OfficeHub,
  orchestrator: Orchestrator,
): Router {
  const router = Router();

  router.get('/tasks', (req, res) => {
    const roomId = typeof req.query.room_id === 'string' ? req.query.room_id : undefined;
    res.json({ tasks: repo.listTasks(roomId) });
  });

  router.post('/tasks', (req, res) => {
    const { room_id, title, description, status, priority, assignee_agent_id, department_id, source_message_id } =
      req.body as {
        room_id?: string;
        title?: string;
        description?: string;
        status?: TaskStatus;
        priority?: TaskPriority;
        assignee_agent_id?: string | null;
        department_id?: string | null;
        source_message_id?: string | null;
      };
    if (!title || !title.trim()) {
      res.status(400).json({ error: '任务标题不能为空' });
      return;
    }
    const created = repo.createTask({
      room_id: room_id || 'room-main',
      title: title.trim(),
      description,
      status: status && VALID_STATUSES.has(status) ? status : 'todo',
      priority: priority && VALID_PRIORITIES.has(priority) ? priority : 'medium',
      assignee_agent_id: assignee_agent_id ?? null,
      department_id: department_id ?? null,
      source_message_id: source_message_id ?? null,
    });
    hub.broadcast({ type: 'task:created', payload: created });
    res.status(201).json({ task: created });
  });

  router.patch('/tasks/:id', (req, res) => {
    const body = req.body as Partial<{
      title: string;
      description: string;
      status: TaskStatus;
      priority: TaskPriority;
      assignee_agent_id: string | null;
      department_id: string | null;
      deliverable_summary: string | null;
    }>;
    if (body.status !== undefined && !VALID_STATUSES.has(body.status)) {
      res.status(400).json({ error: '无效的任务状态' });
      return;
    }
    if (body.priority !== undefined && !VALID_PRIORITIES.has(body.priority)) {
      res.status(400).json({ error: '无效的任务优先级' });
      return;
    }
    const updated = repo.updateTask(req.params.id, body);
    if (!updated) {
      res.status(404).json({ error: '任务不存在' });
      return;
    }
    hub.broadcast({ type: 'task:updated', payload: updated });
    res.json({ task: updated });
  });

  router.delete('/tasks/:id', (req, res) => {
    const ok = repo.deleteTask(req.params.id);
    if (!ok) {
      res.status(404).json({ error: '任务不存在' });
      return;
    }
    hub.broadcast({ type: 'task:deleted', payload: { id: req.params.id } });
    res.json({ ok: true });
  });

  router.post('/tasks/:id/dispatch', (req, res) => {
    const task = repo.getTask(req.params.id);
    if (!task) {
      res.status(404).json({ error: '任务不存在' });
      return;
    }
    if (task.active_run_id) {
      res.status(409).json({ error: '该任务正在执行中，请勿重复派单' });
      return;
    }
    const assignee = task.assignee_agent_id ? repo.getAgentPublic(task.assignee_agent_id) : undefined;
    const dept = task.department_id ? repo.getDepartmentById(task.department_id) : undefined;
    const targetMention = assignee ? `@${assignee.name} ` : dept ? `@${dept.name} ` : '';
    const dispatchPrompt = `${targetMention}请推进任务「${task.title}」${task.description ? `：${task.description}` : ''}`;

    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const claimed = repo.claimTaskForRun(task.id, runId);
    if (!claimed) {
      res.status(409).json({ error: '该任务已被并发派单，请勿重复提交' });
      return;
    }
    hub.broadcast({ type: 'task:updated', payload: claimed });

    const { userMessage } = orchestrator.dispatchTaskRun(claimed, runId, dispatchPrompt);
    res.status(202).json({ ok: true, task: claimed, runId, message: userMessage });
  });

  return router;
}
