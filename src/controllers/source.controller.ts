import { Request, Response } from 'express';
import { SourceService } from '../services/source.service';
import { generateCsv, mapSourceToCsvRow } from '../utils/csv.util';

export class SourceController {
  constructor(private readonly sourceService: SourceService) {}

  getSources = async (req: Request, res: Response): Promise<void> => {
    const { export: exportFormat, ...filters } = req.query;
    const result = await this.sourceService.getSources(filters);

    if (exportFormat === 'csv') {
      const csv = generateCsv(result.map(mapSourceToCsvRow));
      res.header('Content-Type', 'text/csv');
      res.attachment('sources_export.csv');
      res.send(csv);
      return;
    }

    res.status(200).json({
      status: 'success',
      results: result.length,
      data: {
        sources: result,
      },
    });
  };

  getSourceById = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.sourceService.getSourceById(id);

    res.status(200).json({
      status: 'success',
      data: {
        source: result,
      },
    });
  };

  createSource = async (req: Request, res: Response): Promise<void> => {
    const result = await this.sourceService.createSource(req.body);

    res.status(201).json({
      status: 'success',
      data: {
        source: result,
      },
    });
  };

  updateSource = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const result = await this.sourceService.updateSource(id, req.body);

    res.status(200).json({
      status: 'success',
      data: {
        source: result,
      },
    });
  };

  deleteSource = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    await this.sourceService.deleteSource(id);

    res.status(204).json({
      status: 'success',
      data: null,
    });
  };
}
