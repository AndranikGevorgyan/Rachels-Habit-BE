import { Request, Response } from 'express';
import { NotificationRuleService } from '../services/notification_rule.service';
import {
  CreateNotificationRuleInput,
  UpdateNotificationRuleInput,
} from '../dtos/notification_rule.dto';

export class NotificationRuleController {
  constructor(private readonly notificationRuleService: NotificationRuleService) {}

  createRule = async (
    req: Request<Record<string, never>, Record<string, never>, CreateNotificationRuleInput>,
    res: Response,
  ): Promise<void> => {
    const rule = await this.notificationRuleService.createRule(req.body);
    res.status(201).json(rule);
  };

  getAllRules = async (_req: Request, res: Response): Promise<void> => {
    const rules = await this.notificationRuleService.getAllRules();
    res.json(rules);
  };

  getRuleById = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const rule = await this.notificationRuleService.getRuleById(req.params.id);
    res.json(rule);
  };

  updateRule = async (
    req: Request<{ id: string }, Record<string, never>, UpdateNotificationRuleInput>,
    res: Response,
  ): Promise<void> => {
    const rule = await this.notificationRuleService.updateRule(req.params.id, req.body);
    res.json(rule);
  };

  deleteRule = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    await this.notificationRuleService.deleteRule(req.params.id);
    res.status(204).send();
  };
}
