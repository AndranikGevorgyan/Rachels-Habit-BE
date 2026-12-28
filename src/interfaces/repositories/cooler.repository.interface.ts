import { Cooler } from '../../entities';

export interface ICoolerRepository {
  create(customerId: string, coolerCode: string): Promise<Cooler>;
  findByCustomerId(customerId: string): Promise<Cooler[]>;
  findAll(filters: {
    status?: 'IN_USE' | 'READY_TO_PICK_UP' | 'PICKED_UP';
    customerId?: string;
  }): Promise<Cooler[]>;
  findById(id: string): Promise<Cooler | null>;
  findByCode(coolerCode: string): Promise<Cooler | null>;
  findByIdOrThrow(id: string): Promise<Cooler>;
  updateStatus(id: string, status: 'IN_USE' | 'READY_TO_PICK_UP' | 'PICKED_UP'): Promise<Cooler>;
}
