import { ZipCode } from '../../entities';

export interface IZipCodeRepository {
  findAll(search?: string): Promise<ZipCode[]>;
  findById(id: string): Promise<ZipCode | null>;
  findByZipCode(zipCode: string): Promise<ZipCode | null>;
  create(data: { zipCode: string; city?: string | null; state?: string | null }): Promise<ZipCode>;
  deleteById(id: string): Promise<boolean>;
  deleteByZipCode(zipCode: string): Promise<boolean>;
  count(): Promise<number>;
}
