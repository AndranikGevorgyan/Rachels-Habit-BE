import { Request, Response, NextFunction } from 'express';
import { CoolerRepository } from '../repositories/cooler.repository';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import {
  UpdateCoolerStatusInput,
  UpdateCoolerStatusParams,
  CreateCoolerInput,
  ListCoolersQuery,
} from '../dtos/cooler.dto';

const coolerRepo = new CoolerRepository();

export class CoolerController {
  async createCooler(req: Request, res: Response, next: NextFunction) {
    try {
      const { customerId } = req.body as CreateCoolerInput;
      const user = (req as any).user;

      if (!user.permissions?.includes('manage:coolers')) {
        throw new BadRequestError('You do not have permission to create coolers');
      }

      const cooler = await coolerRepo.create(customerId);
      res.status(201).json({ status: 'success', data: cooler });
    } catch (error) {
      next(error);
    }
  }

  async listCoolers(req: Request, res: Response, next: NextFunction) {
    try {
      const user = (req as any).user;
      const { status, customerId } = req.query as ListCoolersQuery;

      if (
        user.permissions?.includes('manage:coolers') ||
        user.permissions?.includes('view:all_coolers')
      ) {
        const coolers = await coolerRepo.findAll({ status, customerId });
        res.status(200).json({ status: 'success', data: coolers });
        return;
      }

      // Default fallback: users can only see their own coolers
      const coolers = await coolerRepo.findAll({ status, customerId: user.userId });
      res.status(200).json({ status: 'success', data: coolers });
      return;
    } catch (error) {
      next(error);
    }
  }

  async updateStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params as unknown as UpdateCoolerStatusParams;
      const { status } = req.body as UpdateCoolerStatusInput;

      const cooler = await coolerRepo.findById(id);
      if (!cooler) {
        throw new NotFoundError('Cooler not found');
      }

      // Ensure user owns the cooler, or has permission
      const user = (req as any).user;
      if (!user.permissions?.includes('manage:coolers') && cooler.customerId !== user.userId) {
        throw new BadRequestError('You do not have permission to update this cooler');
      }

      const updatedCooler = await coolerRepo.updateStatus(id, status);
      res.status(200).json({ status: 'success', data: updatedCooler });
    } catch (error) {
      next(error);
    }
  }
}
