import { Request, Response } from 'express';
import { ZipCodeService } from '../services/zip_code.service';
import {
  CreateZipCodeInput,
  ListZipCodesQueryInput,
  CheckZipCodeBodyInput,
} from '../dtos/zip_code.dto';

export class ZipCodeController {
  constructor(private readonly zipCodeService: ZipCodeService) {}

  listZipCodes = async (
    req: Request<
      Record<string, never>,
      Record<string, never>,
      Record<string, never>,
      ListZipCodesQueryInput
    >,
    res: Response,
  ): Promise<void> => {
    const { search, zipCode } = req.query;

    if (zipCode && zipCode.trim()) {
      const checkResult = await this.zipCodeService.checkZipCode(zipCode);
      const matchingList = checkResult.details ? [checkResult.details] : [];
      res.status(200).json({
        status: 'success',
        results: matchingList.length,
        data: {
          ...checkResult,
          zipCodes: matchingList,
          codes: matchingList.map((z) => z.zipCode),
        },
      });
      return;
    }

    const zipCodes = await this.zipCodeService.listZipCodes(search);
    res.status(200).json({
      status: 'success',
      results: zipCodes.length,
      data: {
        zipCodes,
        codes: zipCodes.map((z) => z.zipCode),
      },
    });
  };

  checkZipCodeParam = async (req: Request<{ zipCode: string }>, res: Response): Promise<void> => {
    const result = await this.zipCodeService.checkZipCode(req.params.zipCode);
    res.status(200).json({
      status: 'success',
      data: result,
    });
  };

  checkZipCodeBody = async (
    req: Request<Record<string, never>, Record<string, never>, CheckZipCodeBodyInput>,
    res: Response,
  ): Promise<void> => {
    const codeToCheck = (req.body.zipCode || req.body.code || '').trim();
    const result = await this.zipCodeService.checkZipCode(codeToCheck);
    res.status(200).json({
      status: 'success',
      data: result,
    });
  };

  addZipCode = async (
    req: Request<Record<string, never>, Record<string, never>, CreateZipCodeInput>,
    res: Response,
  ): Promise<void> => {
    const result = await this.zipCodeService.addZipCode(req.body);
    res.status(201).json({
      status: 'success',
      data: result,
    });
  };

  deleteZipCode = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    await this.zipCodeService.deleteZipCode(req.params.id);
    res.status(200).json({
      status: 'success',
      message: 'Zip code deleted successfully',
      data: null,
    });
  };
}
