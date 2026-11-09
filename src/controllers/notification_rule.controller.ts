import { Request, Response } from 'express';
import { NotificationRuleService } from '../services/notification_rule.service';
import {
  CreateNotificationRuleInput,
  CreateOneTimeNotificationInput,
  UpdateNotificationRuleInput,
} from '../dtos/notification_rule.dto';

export class NotificationRuleController {
  constructor(private readonly notificationRuleService: NotificationRuleService) {}

  createRule = async (
    req: Request<Record<string, never>, Record<string, never>, CreateNotificationRuleInput>,
    res: Response,
  ): Promise<void> => {
    const rule = await this.notificationRuleService.createRule(req.body);
    res.status(201).json({ status: 'success', data: { rule } });
  };

  createOneTimeRule = async (
    req: Request<Record<string, never>, Record<string, never>, CreateOneTimeNotificationInput>,
    res: Response,
  ): Promise<void> => {
    const rule = await this.notificationRuleService.createRule({
      ...req.body,
      timing: 'after',
      scheduleDelay: 0,
      scheduleUnit: 'minutes',
      isRepeatable: false,
      mode: 'one_time',
    });
    res.status(201).json({ status: 'success', data: { rule } });
  };

  getAllRules = async (_req: Request, res: Response): Promise<void> => {
    const rules = await this.notificationRuleService.getAllRules();
    res.status(200).json({ status: 'success', data: { rules } });
  };

  getRuleById = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const rule = await this.notificationRuleService.getRuleById(req.params.id);
    res.status(200).json({ status: 'success', data: { rule } });
  };

  updateRule = async (
    req: Request<{ id: string }, Record<string, never>, UpdateNotificationRuleInput>,
    res: Response,
  ): Promise<void> => {
    const rule = await this.notificationRuleService.updateRule(req.params.id, req.body);
    res.status(200).json({ status: 'success', data: { rule } });
  };

  deleteRule = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    await this.notificationRuleService.deleteRule(req.params.id);
    res.status(204).json({ status: 'success', data: null });
  };

  getTriggers = async (_req: Request, res: Response): Promise<void> => {
    const triggers = this.notificationRuleService.getTriggers();
    res.status(200).json({ status: 'success', data: { triggers } });
  };

  getIcons = async (_req: Request, res: Response): Promise<void> => {
    const icons = await this.notificationRuleService.getIcons();
    res.status(200).json({ status: 'success', data: { icons } });
  };
}
