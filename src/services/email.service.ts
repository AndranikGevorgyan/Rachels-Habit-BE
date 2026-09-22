import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../shared/logger';

export class EmailService {
  private transporter: nodemailer.Transporter;

  constructor() {
    this.transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465, // true for 465, false for other ports
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
      connectionTimeout: 5000, // Fail fast after 5 seconds instead of hanging
      greetingTimeout: 5000,
      socketTimeout: 5000,
    });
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
      const info = await this.transporter.sendMail(mailOptions);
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
      const info = await this.transporter.sendMail(mailOptions);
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
