import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../shared/logger';

export class EmailService {
  private getTransporter(port: number, secure: boolean): nodemailer.Transporter {
    return nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 5000,
    });
  }

  private async sendWithFallback(
    mailOptions: nodemailer.SendMailOptions,
  ): Promise<nodemailer.SentMessageInfo> {
    const primaryPort = env.SMTP_PORT;
    const primarySecure = primaryPort === 465;
    const primaryTransporter = this.getTransporter(primaryPort, primarySecure);

    try {
      return await primaryTransporter.sendMail(mailOptions);
    } catch (primaryError: unknown) {
      const errCode = (primaryError as { code?: string })?.code;
      // If timed out or refused on primary port (e.g. 587 blocked by cloud provider), attempt port 465 (SSL)
      if ((errCode === 'ETIMEDOUT' || errCode === 'ECONNREFUSED') && primaryPort !== 465) {
        logger.warn(
          `SMTP connection on port ${primaryPort} timed out (${errCode}). Retrying via port 465 (SSL)...`,
        );
        try {
          const fallbackTransporter = this.getTransporter(465, true);
          return await fallbackTransporter.sendMail(mailOptions);
        } catch (fallbackError) {
          logger.error(
            `SMTP connection failed on both port ${primaryPort} and port 465. Note: Cloud providers like DigitalOcean block outbound SMTP (ports 25, 465, 587) by default until unblocked via support ticket or third-party relay.`,
            fallbackError,
          );
          throw primaryError;
        }
      }
      throw primaryError;
    }
  }

  async sendPasswordResetEmail(to: string, code: string): Promise<void> {
    const mailOptions = {
      from: `"Rachel's Habit" <${env.FROM_EMAIL}>`,
      to,
      subject: 'Your Password Reset Code',
      text: `You requested a password reset. Your 5-digit verification code is: ${code}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; text-align: center;">
          <h2>Password Reset Request</h2>
          <p>You recently requested to reset your password for your Rachel's Habit account. Enter the following 5-digit code to proceed:</p>
          <div style="font-size: 32px; font-weight: bold; letter-spacing: 5px; padding: 20px; margin: 20px 0; background-color: #f4f4f4; border-radius: 8px;">
            ${code}
          </div>
          <p>If you did not request a password reset, please ignore this email or contact support if you have concerns.</p>
          <p>This verification code is only valid for the next 1 hour.</p>
          <p>Thanks,<br>The Rachel's Habit Team</p>
        </div>
      `,
    };

    try {
      const info = await this.sendWithFallback(mailOptions);
      logger.info(`Password reset email sent to ${to}. MessageId: ${info.messageId}`);
      if (env.SMTP_HOST === 'smtp.ethereal.email') {
        logger.info(`Preview URL: ${nodemailer.getTestMessageUrl(info)}`);
      }
    } catch (error) {
      logger.error('Error sending password reset email:', error);
      throw new Error('Failed to send password reset email');
    }
  }
  async sendSignupVerificationEmail(to: string, code: string): Promise<void> {
    const mailOptions = {
      from: `"Rachel's Habit" <${env.FROM_EMAIL}>`,
      to,
      subject: 'Your Signup Verification Code',
      text: `Welcome to Rachel's Habit! Your 5-digit verification code is: ${code}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; text-align: center;">
          <h2>Verify Your Email</h2>
          <p>Welcome to Rachel's Habit! Please enter the following 5-digit code to verify your email address and complete your registration:</p>
          <div style="font-size: 32px; font-weight: bold; letter-spacing: 5px; padding: 20px; margin: 20px 0; background-color: #f4f4f4; border-radius: 8px;">
            ${code}
          </div>
          <p>This verification code is only valid for the next 1 hour.</p>
          <p>If you did not attempt to sign up for an account, you can safely ignore this email.</p>
          <p>Thanks,<br>The Rachel's Habit Team</p>
        </div>
      `,
    };

    try {
      const info = await this.sendWithFallback(mailOptions);
      logger.info(`Signup verification email sent to ${to}. MessageId: ${info.messageId}`);
      if (env.SMTP_HOST === 'smtp.ethereal.email') {
        logger.info(`Preview URL: ${nodemailer.getTestMessageUrl(info)}`);
      }
    } catch (error) {
      logger.error('Error sending signup verification email:', error);
      throw new Error('Failed to send signup verification email');
    }
  }
}
