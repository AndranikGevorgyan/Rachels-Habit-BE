import axios from 'axios';
import { OrderWithDetails } from '../entities';
import { ISettingRepository } from '../interfaces/repositories/setting.repository.interface';
import { IDistributorRepository } from '../interfaces/repositories/distributor.repository.interface';
import { logger } from '../shared/logger';
import { env } from '../config/env';

import crypto from 'crypto';
import { redisClient } from '../db/redis';
import { BadRequestError, InternalServerError } from '../shared/errors/app-error';

export class QuickbooksService {
  private readonly TOKEN_KEY = 'quickbooks_tokens';

  constructor(
    private readonly settingRepository: ISettingRepository,
    private readonly distributorRepository: IDistributorRepository,
  ) {}

  private get apiBaseUrl() {
    return env.QUICKBOOKS_ENVIRONMENT === 'production'
      ? 'https://quickbooks.api.intuit.com'
      : 'https://sandbox-quickbooks.api.intuit.com';
  }

  private get authHeader() {
    const authString = `${env.QUICKBOOKS_CLIENT_ID}:${env.QUICKBOOKS_CLIENT_SECRET}`;
    return `Basic ${Buffer.from(authString).toString('base64')}`;
  }

  async getAuthUrl(): Promise<string> {
    const clientId = env.QUICKBOOKS_CLIENT_ID;
    const redirectUri = env.QUICKBOOKS_REDIRECT_URI;
    const scope = 'com.intuit.quickbooks.accounting';
    const state = crypto.randomBytes(16).toString('hex'); // Dynamic CSRF token

    // Store state in Redis for 5 minutes
    await redisClient.setEx(`qb_state:${state}`, 300, 'valid');

    return `https://appcenter.intuit.com/connect/oauth2?client_id=${clientId}&response_type=code&scope=${scope}&redirect_uri=${encodeURIComponent(redirectUri!)}&state=${state}`;
  }

  async exchangeCodeForToken(code: string, realmId: string, state: string): Promise<void> {
    const cachedState = await redisClient.get(`qb_state:${state}`);
    if (!cachedState) {
      throw new BadRequestError('Invalid or expired QuickBooks state token');
    }
    await redisClient.del(`qb_state:${state}`);

    const redirectUri = env.QUICKBOOKS_REDIRECT_URI;
    const data = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri!,
    });

    try {
      const response = await axios.post(
        'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer',
        data.toString(),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: this.authHeader,
            Accept: 'application/json',
          },
        },
      );

      const tokenData = {
        accessToken: response.data.access_token,
        refreshToken: response.data.refresh_token,
        expiresIn: response.data.x_refresh_token_expires_in,
        accessTokenExpiresIn: response.data.expires_in,
        realmId,
        updatedAt: new Date().toISOString(),
      };

      await this.saveTokens(tokenData);
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        logger.error(
          `Error exchanging QB code: ${JSON.stringify(err.response?.data || err.message)}`,
        );
      } else {
        logger.error(`Error exchanging QB code: ${(err as Error).message}`);
      }
      throw new InternalServerError('Failed to exchange authorization code for QuickBooks tokens');
    }
  }

  private async saveTokens(tokenData: unknown) {
    await this.settingRepository.setSetting(this.TOKEN_KEY, JSON.stringify(tokenData));
  }

  private async getValidToken(): Promise<{ accessToken: string; realmId: string }> {
    const settingValue = await this.settingRepository.getSetting(this.TOKEN_KEY);
    if (!settingValue) {
      throw new BadRequestError('QuickBooks is not connected');
    }

    const tokenData = JSON.parse(settingValue);

    const tokenAgeMs = new Date().getTime() - new Date(tokenData.updatedAt).getTime();
    if (tokenAgeMs > (tokenData.accessTokenExpiresIn - 300) * 1000) {
      return this.refreshAccessToken(tokenData.refreshToken, tokenData.realmId);
    }

    return { accessToken: tokenData.accessToken, realmId: tokenData.realmId };
  }

  private async refreshAccessToken(refreshToken: string, realmId: string) {
    const data = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });

    try {
      const response = await axios.post(
        'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer',
        data.toString(),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: this.authHeader,
            Accept: 'application/json',
          },
        },
      );

      const tokenData = {
        accessToken: response.data.access_token,
        refreshToken: response.data.refresh_token,
        expiresIn: response.data.x_refresh_token_expires_in,
        accessTokenExpiresIn: response.data.expires_in,
        realmId,
        updatedAt: new Date().toISOString(),
      };

      await this.saveTokens(tokenData);
      return { accessToken: tokenData.accessToken, realmId };
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        logger.error(
          `Error refreshing QB token: ${JSON.stringify(err.response?.data || err.message)}`,
        );
      } else {
        logger.error(`Error refreshing QB token: ${(err as Error).message}`);
      }
      throw new InternalServerError('Failed to refresh QuickBooks token');
    }
  }

  async createInvoice(order: OrderWithDetails): Promise<string | null> {
    try {
      const { accessToken, realmId } = await this.getValidToken();

      const distributor = order.users.find((u) => u.role === 'distributor');
      if (!distributor) throw new BadRequestError('No distributor found for this order');

      const lineItems = order.items.map((item) => ({
        Amount: (item.price / 100) * item.quantity,
        DetailType: 'SalesItemLineDetail',
        SalesItemLineDetail: {
          Qty: item.quantity,
          UnitPrice: item.price / 100,
        },
        Description: item.name,
      }));

      let customerRef = '1';
      if (order.distributorId) {
        const dist = await this.distributorRepository.findById(order.distributorId);
        if (dist && dist.quickbooksCustomerId) {
          customerRef = dist.quickbooksCustomerId;
        }
      }

      const invoicePayload = {
        Line: lineItems,
        CustomerRef: {
          value: customerRef,
        },
        BillEmail: {
          Address: distributor.email,
        },
      };

      const url = `${this.apiBaseUrl}/v3/company/${realmId}/invoice`;

      const response = await axios.post(url, invoicePayload, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
      });

      const invoiceId = response.data.Invoice.Id;

      if (invoiceId) {
        const sendUrl = `${this.apiBaseUrl}/v3/company/${realmId}/invoice/${invoiceId}/send?sendTo=${distributor.email}`;
        await axios.post(sendUrl, null, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        });
      }

      logger.info(`QuickBooks Invoice created and sent for Order ${order.id}`);
      return invoiceId as string;
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        logger.error(
          `Failed to create QuickBooks Invoice: ${JSON.stringify(error.response?.data || error.message)}`,
        );
      } else {
        logger.error(`Failed to create QuickBooks Invoice: ${(error as Error).message}`);
      }
      return null;
    }
  }

  async downloadInvoicePdf(invoiceId: string): Promise<Buffer> {
    if (invoiceId.startsWith('QB-PO-') || invoiceId.startsWith('QB-INV-')) {
      // Mock PDF generation for fake distributor POs / standard QA invoices
      const dummyPdfContent = `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>\nendobj\n4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n5 0 obj\n<< /Length 58 >>\nstream\nBT\n/F1 24 Tf\n100 700 Td\n(Mock QuickBooks Invoice: ${invoiceId}) Tj\nET\nendstream\nendobj\nxref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000229 00000 n \n0000000317 00000 n \ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n426\n%%EOF`;
      return Buffer.from(dummyPdfContent, 'utf-8');
    }

    const { accessToken, realmId } = await this.getValidToken();

    const url = `${this.apiBaseUrl}/v3/company/${realmId}/invoice/${invoiceId}/pdf`;

    try {
      const response = await axios.get(url, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/pdf',
        },
        responseType: 'arraybuffer',
      });

      return Buffer.from(response.data);
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        logger.error(
          `Failed to download QuickBooks Invoice PDF: ${JSON.stringify(error.response?.data || error.message)}`,
        );
      } else {
        logger.error(`Failed to download QuickBooks Invoice PDF: ${(error as Error).message}`);
      }
      throw new InternalServerError('Could not download invoice PDF from QuickBooks');
    }
  }
}
