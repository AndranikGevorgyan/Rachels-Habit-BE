import { ICoolerRepository } from '../interfaces/repositories/cooler.repository.interface';
import { Cooler } from '../entities/cooler.entity';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';

export class CoolerService {
  constructor(private readonly coolerRepository: ICoolerRepository) {}

  async createCooler(customerId: string, permissions: string[]): Promise<Cooler> {
    if (!permissions.includes('manage:coolers')) {
      throw new BadRequestError('You do not have permission to create coolers');
    }
    return this.coolerRepository.create(customerId);
  }

  async listCoolers(
    userId: string,
    permissions: string[],
    filters: { status?: 'IN_USE' | 'READY_TO_PICK_UP' | 'PICKED_UP'; customerId?: string },
  ): Promise<Cooler[]> {
    if (permissions.includes('manage:coolers') || permissions.includes('view:all_coolers')) {
      return this.coolerRepository.findAll(filters);
    }

    // Default fallback: users can only see their own coolers
    return this.coolerRepository.findAll({ ...filters, customerId: userId });
  }

  async updateStatus(
    coolerId: string,
    status: 'IN_USE' | 'READY_TO_PICK_UP' | 'PICKED_UP',
    userId: string,
    permissions: string[],
  ): Promise<Cooler> {
    const cooler = await this.coolerRepository.findById(coolerId);
    if (!cooler) {
      throw new NotFoundError('Cooler not found');
    }

    if (!permissions.includes('manage:coolers') && cooler.customerId !== userId) {
      throw new BadRequestError('You do not have permission to update this cooler');
    }

    return this.coolerRepository.updateStatus(coolerId, status);
  }
}
