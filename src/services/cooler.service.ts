import { ICoolerRepository } from '../interfaces/repositories/cooler.repository.interface';
import { Cooler } from '../entities/cooler.entity';
import { NotFoundError } from '../shared/errors/app-error';

export class CoolerService {
  constructor(private readonly coolerRepository: ICoolerRepository) {}

  async createCooler(customerId: string, coolerCode?: string): Promise<Cooler> {
    const code = coolerCode || `CLR-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    return this.coolerRepository.create(customerId, code);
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
  ): Promise<Cooler> {
    const cooler = await this.coolerRepository.findById(coolerId);
    if (!cooler) {
      throw new NotFoundError('Cooler not found');
    }

    return this.coolerRepository.updateStatus(coolerId, status);
  }
}
