import { ISourceRepository } from '../interfaces/repositories/source.repository.interface';
import { CreateSourceInput, UpdateSourceInput, GetSourcesQueryInput } from '../dtos/source.dto';
import { Source, items } from '../entities';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { db } from '../db/connection';
import { and, eq } from 'drizzle-orm';
import crypto from 'crypto';

export class SourceService {
  constructor(private readonly sourceRepository: ISourceRepository) {}

  async getSources(filters: GetSourcesQueryInput): Promise<Source[]> {
    return this.sourceRepository.findAll(filters);
  }

  async getSourceById(id: string): Promise<Source> {
    const source = await this.sourceRepository.findById(id);
    if (!source) {
      throw new NotFoundError(`Source with ID ${id} not found`);
    }
    return source;
  }

  async createSource(input: CreateSourceInput): Promise<Source> {
    const sourceCode = `SRC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    return this.sourceRepository.create({ ...input, sourceCode });
  }

  async updateSource(id: string, input: UpdateSourceInput): Promise<Source> {
    const updated = await this.sourceRepository.update(id, input);
    if (!updated) {
      throw new NotFoundError(`Source with ID ${id} not found`);
    }
    return updated;
  }

  async deleteSource(id: string): Promise<void> {
    const source = await this.sourceRepository.findById(id);
    if (!source) {
      throw new NotFoundError(`Source with ID ${id} not found`);
    }

    const [activeItem] = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.sourceId, id), eq(items.isArchived, false)))
      .limit(1);

    if (activeItem) {
      throw new BadRequestError('Cannot delete source as it has connection with active item(s)');
    }

    await this.sourceRepository.delete(id);
  }
}
