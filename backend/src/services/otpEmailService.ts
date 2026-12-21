/**
 * EasyToPrint OTP & Transactional Email Delivery Service
 *
 * Transport priority:
 * 1. Resend HTTPS API (port 443 — bypasses AWS Lightsail outbound port 25 restrictions)
 * 2. Built-in TLS/STARTTLS SMTP fallback (ports 465 / 587 / 2525) when SMTP_* vars are configured
 *
 * Security:
 * - Never logs OTP codes, API keys, or SMTP passwords.
 */

import net from 'node:net';
import tls from 'node:tls';
import { logger, deepRedact } from '../utils/security';

export type OtpEmailPurpose = 'VERIFY_EMAIL' | 'PASSWORD_RESET';

export interface OtpEmailSendResult {
  delivered: boolean;
  provider: 'resend' | 'smtp' | 'none';
  status?: number;
  messageId?: string;
  error?: string;
}

export function resolveOtpFromAddress(): string {
  const configured = (process.env.EMAIL_FROM || '').trim();
  if (configured) {
    return configured;
  }
  return 'EasyToPrint Support <support@easytoprint.app>';
}

function buildOtpHtml(otpCode: string, purpose: OtpEmailPurpose): { subject: string; html: string; text: string } {
  const isReset = purpose === 'PASSWORD_RESET';
  const subject = isReset ? 'Reset Your EasyToPrint Password' : 'Verify Your EasyToPrint Account';
  const badge = isReset ? 'Password Recovery' : 'Email Verification';
  const heading = isReset ? 'Password Reset Verification Code' : 'Verify Your Email Address';
  const body = isReset
    ? 'Use the 6-digit verification code below to reset your EasyToPrint account password.'
    : 'Thank you for registering with EasyToPrint. Use the verification code below to verify your email address.';

  const html = `<!DOCTYPE html>
<html>
  <head><meta charset="utf-8"><title>${subject}</title></head>
  <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #F7F8F7; color: #111111; padding: 32px 16px; margin: 0;">
    <div style="max-width: 500px; margin: 0 auto; background: #ffffff; border: 1px solid #E1E7E1; border-radius: 16px; padding: 32px; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
      <div style="text-align: center; margin-bottom: 24px;">
        <h2 style="margin: 0 0 4px 0; font-size: 20px; color: #111111; font-weight: bold;">EasyToPrint Platform</h2>
        <p style="margin: 0; font-size: 12px; color: #008F25; text-transform: uppercase; letter-spacing: 0.05em; font-weight: bold;">${badge}</p>
      </div>
      <h3 style="font-size: 18px; font-weight: bold; color: #111111; margin-bottom: 16px; text-align: center;">${heading}</h3>
      <p style="font-size: 14px; line-height: 1.6; color: #334155; margin-bottom: 24px; text-align: center;">${body}</p>
      <div style="text-align: center; margin-bottom: 28px;">
        <div style="display: inline-block; background-color: #E8F8EC; color: #008F25; font-size: 32px; font-weight: 800; font-family: monospace; letter-spacing: 6px; padding: 16px 28px; border-radius: 12px; border: 1px solid rgba(0,179,45,0.3);">
          ${otpCode}
        </div>
      </div>
      <p style="font-size: 12px; line-height: 1.5; color: #646B65; margin-bottom: 16px; text-align: center;">
        This code expires in <strong>10 minutes</strong>. If you did not request this, please ignore this email.
      </p>
      <hr style="border: none; border-top: 1px solid #E1E7E1; margin: 24px 0;">
      <p style="font-size: 11px; color: #646B65; text-align: center; margin: 0;">
        EasyToPrint Team · 256-bit TLS Encrypted
      </p>
    </div>
  </body>
</html>`;

  const text = `${subject}\n\n${body}\n\nVerification Code: ${otpCode}\n\nThis code expires in 10 minutes.`;
  return { subject, html, text };
}

function extractEmailAddress(fromHeader: string): string {
  const match = fromHeader.match(/<([^>]+)>/);
  return (match ? match[1] : fromHeader).trim();
}

async function sendViaSmtp(params: {
  toEmail: string;
  fromHeader: string;
  subject: string;
  html: string;
}): Promise<OtpEmailSendResult> {
  const host = (process.env.SMTP_HOST || '').trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10) || 587;
  const user = (process.env.SMTP_USER || '').trim();
  const password = (process.env.SMTP_PASSWORD || '').trim();

  if (!host || !user || !password) {
    return { delivered: false, provider: 'none', error: 'SMTP credentials not configured.' };
  }

  return new Promise((resolve) => {
    const useImplicitTls = port === 465;
    let settled = false;
    let buffer = '';
    let socket: net.Socket | tls.TLSSocket;

    const finish = (res: OtpEmailSendResult) => {
      if (settled) return;
      settled = true;
      try {
        socket?.destroy();
      } catch {}
      resolve(res);
    };

    const readResponse = (): Promise<{ code: number; text: string }> =>
      new Promise((resLine, rejLine) => {
        const check = () => {
          const lines = buffer.split(/\r?\n/);
          for (let i = 0; i < lines.length - 1; i++) {
            const line = lines[i];
            if (/^\d{3} /.test(line)) {
              const code = parseInt(line.slice(0, 3), 10);
              const consumed = lines.slice(0, i + 1).join('\r\n') + '\r\n';
              buffer = buffer.slice(consumed.length);
              socket.off('data', onData);
              socket.off('error', onErr);
              resLine({ code, text: line });
              return;
            }
          }
        };
        const onData = (chunk: Buffer) => {
          buffer += chunk.toString('utf8');
          check();
        };
        const onErr = (err: Error) => {
          socket.off('data', onData);
          rejLine(err);
        };
        socket.on('data', onData);
        socket.on('error', onErr);
        check();
      });

    const sendCmd = async (cmd: string, expectedCodes: number[]) => {
      socket.write(`${cmd}\r\n`);
      const resp = await readResponse();
      if (!expectedCodes.includes(resp.code)) {
        throw new Error(`SMTP error (${resp.code}): ${resp.text}`);
      }
      return resp;
    };

    const runSmtpSession = async () => {
      const greeting = await readResponse();
      if (greeting.code !== 220) {
        throw new Error(`SMTP greeting failed (${greeting.code})`);
      }

      await sendCmd('EHLO easytoprint.app', [250]);

      if (!useImplicitTls) {
        await sendCmd('STARTTLS', [220]);
        socket = tls.connect({ socket, servername: host, rejectUnauthorized: true });
        buffer = '';
        await sendCmd('EHLO easytoprint.app', [250]);
      }

      await sendCmd('AUTH LOGIN', [334]);
      await sendCmd(Buffer.from(user, 'utf8').toString('base64'), [334]);
      await sendCmd(Buffer.from(password, 'utf8').toString('base64'), [235]);

      const mailFrom = extractEmailAddress(params.fromHeader);
      await sendCmd(`MAIL FROM:<${mailFrom}>`, [250]);
      await sendCmd(`RCPT TO:<${params.toEmail}>`, [250, 251]);
      await sendCmd('DATA', [354]);

      const message = [
        `From: ${params.fromHeader}`,
        `To: <${params.toEmail}>`,
        `Subject: ${params.subject}`,
        `MIME-Version: 1.0`,
        `Content-Type: text/html; charset=utf-8`,
        ``,
        params.html,
        `.`
      ].join('\r\n');

      await sendCmd(message, [250]);
      try {
        socket.write('QUIT\r\n');
      } catch {}
      finish({ delivered: true, provider: 'smtp' });
    };

    socket = useImplicitTls
      ? tls.connect({ host, port, servername: host, rejectUnauthorized: true })
      : net.connect({ host, port });

    socket.setTimeout(10000, () => {
      finish({ delivered: false, provider: 'smtp', error: 'SMTP connection timed out.' });
    });

    socket.on('error', (err) => {
      finish({ delivered: false, provider: 'smtp', error: err.message });
    });

    runSmtpSession().catch((err) => {
      finish({ delivered: false, provider: 'smtp', error: err?.message || 'SMTP delivery failed' });
    });
  });
}

/**
 * Sends a 6-digit OTP email via Resend HTTPS API (primary) or TLS SMTP fallback.
 * Never logs the raw OTP code or credentials.
 */
export async function sendOtpEmail(
  toEmail: string,
  otpCode: string,
  purpose: OtpEmailPurpose = 'VERIFY_EMAIL'
): Promise<OtpEmailSendResult> {
  const fromHeader = resolveOtpFromAddress();
  const { subject, html } = buildOtpHtml(otpCode, purpose);
  const apiKey = (process.env.RESEND_API_KEY || '').trim();

  logger.info('[Email] Dispatching OTP email', {
    toEmail,
    purpose,
    from: fromHeader,
    resendConfigured: Boolean(apiKey)
  });

  if (apiKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromHeader,
          to: [toEmail],
          subject,
          html
        }),
        signal: AbortSignal.timeout(10000)
      });

      const data = (await res.json().catch(() => ({}))) as any;
      if (res.ok) {
        logger.info('[Email] OTP email delivered via Resend API', {
          toEmail,
          purpose,
          status: res.status,
          messageId: data?.id || null
        });
        return { delivered: true, provider: 'resend', status: res.status, messageId: data?.id };
      }

      const providerErr = data?.message || data?.error || `HTTP ${res.status}`;
      logger.error('[Email] Resend API rejected OTP email', {
        toEmail,
        purpose,
        status: res.status,
        error: providerErr
      });

      // Attempt SMTP fallback if configured
      const smtpRes = await sendViaSmtp({ toEmail, fromHeader, subject, html });
      if (smtpRes.delivered) {
        logger.info('[Email] OTP email delivered via SMTP fallback', { toEmail, purpose });
        return smtpRes;
      }

      return { delivered: false, provider: 'resend', status: res.status, error: String(providerErr) };
    } catch (err: any) {
      logger.error('[Email] Resend API request failed', {
        toEmail,
        purpose,
        error: deepRedact(err)
      });

      const smtpRes = await sendViaSmtp({ toEmail, fromHeader, subject, html });
      if (smtpRes.delivered) {
        logger.info('[Email] OTP email delivered via SMTP fallback', { toEmail, purpose });
        return smtpRes;
      }

      return { delivered: false, provider: 'resend', error: err?.message || 'Resend request failed' };
    }
  }

  // No RESEND_API_KEY — try SMTP directly
  const smtpRes = await sendViaSmtp({ toEmail, fromHeader, subject, html });
  if (smtpRes.delivered) {
    logger.info('[Email] OTP email delivered via SMTP', { toEmail, purpose });
    return smtpRes;
  }

  logger.error('[Email] OTP email delivery failed: neither RESEND_API_KEY nor SMTP credentials delivered the email', {
    toEmail,
    purpose,
    error: smtpRes.error
  });

  return {
    delivered: false,
    provider: smtpRes.provider,
    error: smtpRes.error || 'Email provider not configured'
  };
}
