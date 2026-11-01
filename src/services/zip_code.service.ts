import { IZipCodeRepository } from '../interfaces/repositories/zip_code.repository.interface';
import { ZipCode } from '../entities/zip_code.entity';
import { CreateZipCodeInput } from '../dtos/zip_code.dto';
import { BadRequestError, ConflictError, NotFoundError } from '../shared/errors/app-error';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class ZipCodeService {
  constructor(private readonly zipCodeRepository: IZipCodeRepository) {}

  async listZipCodes(search?: string): Promise<ZipCode[]> {
    return this.zipCodeRepository.findAll(search);
  }

  async addZipCode(input: CreateZipCodeInput): Promise<{ zipCode: ZipCode; zipCodes: ZipCode[] }> {
    if (input.zipCodes && input.zipCodes.length > 0) {
      const results: ZipCode[] = [];
      for (const rawCode of input.zipCodes) {
        const normalized = rawCode.trim();
        if (!normalized) continue;
        const existing = await this.zipCodeRepository.findByZipCode(normalized);
        if (existing) {
          results.push(existing);
        } else {
          const created = await this.zipCodeRepository.create({
            zipCode: normalized,
            city: input.city || null,
            state: input.state || null,
          });
          results.push(created);
        }
      }
      if (results.length === 0) {
        throw new BadRequestError('No valid zip codes provided');
      }
      return { zipCode: results[0], zipCodes: results };
    }

    const singleCode = (input.zipCode || input.code || '').trim();
    if (!singleCode) {
      throw new BadRequestError('Zip code is required');
    }

    const existing = await this.zipCodeRepository.findByZipCode(singleCode);
    if (existing) {
      throw new ConflictError(`Zip code '${singleCode}' already exists`);
    }

    const created = await this.zipCodeRepository.create({
      zipCode: singleCode,
      city: input.city || null,
      state: input.state || null,
    });

    return { zipCode: created, zipCodes: [created] };
  }

  async deleteZipCode(idOrZipCode: string): Promise<void> {
    const trimmed = idOrZipCode.trim();
    let deleted = false;

    if (UUID_REGEX.test(trimmed)) {
      deleted = await this.zipCodeRepository.deleteById(trimmed);
    }

    if (!deleted) {
      deleted = await this.zipCodeRepository.deleteByZipCode(trimmed);
    }

    if (!deleted) {
      throw new NotFoundError(`Zip code '${trimmed}' not found`);
    }
  }

  async checkZipCode(zipCodeInput: string): Promise<{
    zipCode: string;
    available: boolean;
    isAvailable: boolean;
    message: string;
    details: ZipCode | null;
  }> {
    const normalized = zipCodeInput.trim();
    if (!normalized) {
      throw new BadRequestError('Zip code is required');
    }

    const found = await this.zipCodeRepository.findByZipCode(normalized);
    if (found) {
      return {
        zipCode: normalized,
        available: true,
        isAvailable: true,
        message: 'Delivery is available in your area.',
        details: found,
      };
    }

    return {
      zipCode: normalized,
      available: false,
      isAvailable: false,
      message: 'We are not available yet in that area.',
      details: null,
    };
  }

  async validateDeliveryZipCode(zipCodeInput?: string | null): Promise<void> {
    const totalConfigured = await this.zipCodeRepository.count();
    if (totalConfigured === 0) {
      return;
    }

    if (!zipCodeInput || !zipCodeInput.trim()) {
      throw new BadRequestError('We are not available yet in that area');
    }

    const found = await this.zipCodeRepository.findByZipCode(zipCodeInput.trim());
    if (!found) {
      throw new BadRequestError('We are not available yet in that area');
    }
  }
}
