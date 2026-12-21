import crypto from 'node:crypto';
import type { AppEnv } from '../config/env.js';

export interface OtpDeliveryResult {
  sent: boolean;
  demoCode?: string;
}

export interface IOtpProvider {
  sendOtp(normalizedPhone: string, code: string): Promise<OtpDeliveryResult>;
}

const DEMO_FIXED_PHONES = new Set(['+919845022190', '+918897613936', '+919845166710']);

export function generateOtpCode(normalizedPhone: string, mode: 'demo' | 'msg91'): string {
  if (mode === 'demo' && DEMO_FIXED_PHONES.has(normalizedPhone)) {
    return '482910';
  }
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpCode(normalizedPhone: string, code: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(`${normalizedPhone}:${code}`).digest('hex');
}

export class DemoOtpProvider implements IOtpProvider {
  async sendOtp(_normalizedPhone: string, code: string): Promise<OtpDeliveryResult> {
    return { sent: true, demoCode: code };
  }
}

export class Msg91OtpProvider implements IOtpProvider {
  constructor(
    private readonly authKey: string,
    private readonly templateId: string
  ) {}

  async sendOtp(normalizedPhone: string, code: string): Promise<OtpDeliveryResult> {
    const mobile = normalizedPhone.replace(/^\+/, '');
    const res = await fetch('https://control.msg91.com/api/v5/otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        authkey: this.authKey
      },
      body: JSON.stringify({
        template_id: this.templateId,
        mobile,
        otp: code
      })
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`MSG91 OTP delivery failed (${res.status}): ${text}`);
    }
    return { sent: true };
  }
}

export function createOtpProvider(env: AppEnv): IOtpProvider {
  if (env.OTP_MODE === 'msg91') {
    if (!env.MSG91_AUTH_KEY || !env.MSG91_TEMPLATE_ID) {
      throw new Error('MSG91_AUTH_KEY and MSG91_TEMPLATE_ID are required when OTP_MODE=msg91');
    }
    return new Msg91OtpProvider(env.MSG91_AUTH_KEY, env.MSG91_TEMPLATE_ID);
  }
  return new DemoOtpProvider();
}
