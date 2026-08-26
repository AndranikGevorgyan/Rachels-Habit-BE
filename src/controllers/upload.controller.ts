import { Request, Response } from 'express';
import { UploadService } from '../services/upload.service';
import { BadRequestError } from '../shared/errors/app-error';

export class UploadController {
  constructor(private readonly uploadService: UploadService) {}

  uploadImage = async (req: Request, res: Response): Promise<void> => {
    if (!req.file) {
      throw new BadRequestError('No image file provided');
    }

    const url = await this.uploadService.uploadImage(req.file);

    res.status(200).json({
      status: 'success',
      data: {
        url,
      },
    });
  };
}
