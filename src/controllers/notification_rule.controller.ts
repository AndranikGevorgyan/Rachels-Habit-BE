import { Request, Response, NextFunction } from 'express';
import { NotificationRuleService } from '../services/notification_rule.service';
import {
  CreateNotificationRuleSchema,
  UpdateNotificationRuleSchema,
} from '../dtos/notification_rule.dto';

export class NotificationRuleController {
  constructor(private readonly notificationRuleService: NotificationRuleService) {}

  createRule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const input = CreateNotificationRuleSchema.parse(req.body);
      const rule = await this.notificationRuleService.createRule(input);
      res.status(201).json(rule);
    } catch (error) {
      next(error);
    }
  };

  getAllRules = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rules = await this.notificationRuleService.getAllRules();
      res.json(rules);
    } catch (error) {
      next(error);
    }
  };

  getRuleById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rule = await this.notificationRuleService.getRuleById(req.params.id);
      res.json(rule);
    } catch (error) {
      next(error);
    }
  };

  updateRule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const input = UpdateNotificationRuleSchema.parse(req.body);
      const rule = await this.notificationRuleService.updateRule(req.params.id, input);
      res.json(rule);
    } catch (error) {
      next(error);
    }
  };

  deleteRule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.notificationRuleService.deleteRule(req.params.id);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  };
}
