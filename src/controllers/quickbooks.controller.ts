import { Request, Response } from 'express';
import { QuickbooksService } from '../services/quickbooks.service';

export class QuickbooksController {
  constructor(private readonly quickbooksService: QuickbooksService) {}

  auth = async (_req: Request, res: Response): Promise<void> => {
    const url = this.quickbooksService.getAuthUrl();
    res.redirect(url);
  };

  callback = async (req: Request, res: Response): Promise<void> => {
    const { code, realmId, error } = req.query;

    if (error) {
      res.status(400).send(`QuickBooks Auth Error: ${error}`);
      return;
    }

    if (!code || !realmId) {
      res.status(400).send('Missing code or realmId');
      return;
    }

    await this.quickbooksService.exchangeCodeForToken(code as string, realmId as string);

    res.send('QuickBooks connected successfully. You can close this window and return to the app.');
  };
}
