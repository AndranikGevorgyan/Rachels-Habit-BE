/* eslint-disable @typescript-eslint/no-explicit-any */
import axios from 'axios';
import { OrderWithDetails } from '../entities';
import { ISettingRepository } from '../interfaces/repositories/setting.repository.interface';
import { logger } from '../shared/logger';
import { env } from '../config/env';

export class QuickbooksService {
  private readonly TOKEN_KEY = 'quickbooks_tokens';

  constructor(private readonly settingRepository: ISettingRepository) {}

  private get apiBaseUrl() {
    return env.QUICKBOOKS_ENVIRONMENT === 'production'
      ? 'https://quickbooks.api.intuit.com'
      : 'https://sandbox-quickbooks.api.intuit.com';
  }

  private get authHeader() {
    const authString = `${env.QUICKBOOKS_CLIENT_ID}:${env.QUICKBOOKS_CLIENT_SECRET}`;
    return `Basic ${Buffer.from(authString).toString('base64')}`;
  }

  getAuthUrl(): string {
    const clientId = env.QUICKBOOKS_CLIENT_ID;
    const redirectUri = env.QUICKBOOKS_REDIRECT_URI;
    const scope = 'com.intuit.quickbooks.accounting';
    const state = 'security_token_xyz';

    return `https://appcenter.intuit.com/connect/oauth2?client_id=${clientId}&response_type=code&scope=${scope}&redirect_uri=${encodeURIComponent(redirectUri!)}&state=${state}`;
  }

  async exchangeCodeForToken(code: string, realmId: string): Promise<void> {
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
      logger.error(
        `Error exchanging QB code: ${JSON.stringify((err as any)?.response?.data || (err as Error).message)}`,
      );
      throw new Error('Failed to exchange authorization code for QuickBooks tokens');
    }
  }

  private async saveTokens(tokenData: unknown) {
    await this.settingRepository.setSetting(this.TOKEN_KEY, JSON.stringify(tokenData));
  }

  private async getValidToken(): Promise<{ accessToken: string; realmId: string }> {
    const settingValue = await this.settingRepository.getSetting(this.TOKEN_KEY);
    if (!settingValue) {
      throw new Error('QuickBooks is not connected');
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
      logger.error(
        `Error refreshing QB token: ${JSON.stringify((err as any)?.response?.data || (err as Error).message)}`,
      );
      throw new Error('Failed to refresh QuickBooks token');
    }
  }

  async createInvoice(order: OrderWithDetails): Promise<string | null> {
    try {
      const { accessToken, realmId } = await this.getValidToken();

      const distributor = order.users.find((u) => u.role === 'distributor');
      if (!distributor) throw new Error('No distributor found for this order');

      const lineItems = order.items.map((item) => ({
        Amount: (item.price / 100) * item.quantity,
        DetailType: 'SalesItemLineDetail',
        SalesItemLineDetail: {
          Qty: item.quantity,
          UnitPrice: item.price / 100,
        },
        Description: item.name,
      }));

      // Typically you search for a CustomerRef matching the distributor by email.
      // Assuming a generic CustomerRef "1" for the integration demo.
      const customerRef = '1';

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
      logger.error(
        `Failed to create QuickBooks Invoice: ${JSON.stringify((error as any)?.response?.data || (error as Error).message)}`,
      );
      return null;
    }
  }

  async downloadInvoicePdf(invoiceId: string): Promise<Buffer> {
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
      logger.error(
        `Failed to download QuickBooks Invoice PDF: ${JSON.stringify((error as any)?.response?.data || (error as Error).message)}`,
      );
      throw new Error('Could not download invoice PDF from QuickBooks');
    }
  }
}
