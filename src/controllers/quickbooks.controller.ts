import { Request, Response } from 'express';
import { QuickbooksService } from '../services/quickbooks.service';
import { BadRequestError } from '../shared/errors/app-error';

export class QuickbooksController {
  constructor(private readonly quickbooksService: QuickbooksService) {}

  auth = async (_req: Request, res: Response): Promise<void> => {
    const url = await this.quickbooksService.getAuthUrl();
    res.redirect(url);
  };

  callback = async (req: Request, res: Response): Promise<void> => {
    const { code, realmId, state, error } = req.query;

    if (error) {
      throw new BadRequestError(`QuickBooks Auth Error: ${error}`);
    }

    if (!code || !realmId || !state) {
      throw new BadRequestError('Missing code, realmId, or state parameter');
    }

    await this.quickbooksService.exchangeCodeForToken(
      code as string,
      realmId as string,
      state as string,
    );

    res.send('QuickBooks connected successfully. You can close this window and return to the app.');
  };
}
