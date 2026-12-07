import nodemailer from 'nodemailer';

function getSmtpConfig() {
  const host = (process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const from = (process.env.SMTP_FROM || process.env.MAIL_FROM || user).trim();
  if (!host || !user || !pass) return null;
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 587,
    secure: port === 465,
    user,
    pass,
    from: from || user,
  };
}

function getResendConfig() {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const from = (process.env.MAIL_FROM || process.env.SMTP_FROM || 'Acadex <onboarding@resend.dev>').trim();
  if (!apiKey) return null;
  return { apiKey, from };
}

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(getSmtpConfig() || getResendConfig());
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  const smtp = getSmtpConfig();
  if (smtp) {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: {
        user: smtp.user,
        pass: smtp.pass,
      },
    });
    await transporter.sendMail({
      from: smtp.from,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
    return;
  }

  const resend = getResendConfig();
  if (resend) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resend.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resend.from,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html: params.html,
      }),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Email provider rejected request (${response.status}): ${errText.slice(0, 160)}`);
    }
    return;
  }

  throw new Error('Outgoing email provider is not configured.');
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendPasswordResetEmail(params: {
  to: string;
  name: string;
  code: string;
  expiresMinutes: number;
}): Promise<void> {
  const safeName = escapeHtml(params.name || 'User');
  const safeCode = escapeHtml(params.code);
  const subject = 'Acadex Password Reset Verification Code';
  const text = [
    `Hello ${params.name || 'User'},`,
    '',
    `Use this 6-digit verification code to reset your Acadex password:`,
    `${params.code}`,
    '',
    `This code expires in ${params.expiresMinutes} minutes. If you did not request a password reset, you can safely ignore this email.`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #0f172a;">
      <h2 style="margin: 0 0 12px; font-size: 18px;">Reset your Acadex password</h2>
      <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.5; color: #334155;">
        Hello ${safeName}, use the verification code below to reset your password:
      </p>
      <div style="margin: 16px 0; padding: 14px 18px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; font-family: monospace; font-size: 24px; font-weight: 700; letter-spacing: 6px; text-align: center; color: #0f172a;">
        ${safeCode}
      </div>
      <p style="margin: 16px 0 0; font-size: 12px; color: #64748b;">
        This code expires in ${params.expiresMinutes} minutes. If you did not request this change, you can ignore this message.
      </p>
    </div>
  `.trim();

  await sendTransactionalEmail({
    to: params.to,
    subject,
    text,
    html,
  });
}

export async function sendEmailVerificationEmail(params: {
  to: string;
  name: string;
  code: string;
  expiresMinutes: number;
}): Promise<void> {
  const safeName = escapeHtml(params.name || 'User');
  const safeCode = escapeHtml(params.code);
  const subject = 'Acadex Email Verification Code';
  const text = [
    `Hello ${params.name || 'User'},`,
    '',
    `Use this verification code to confirm your Acadex email address:`,
    `${params.code}`,
    '',
    `This code expires in ${params.expiresMinutes} minutes.`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #0f172a;">
      <h2 style="margin: 0 0 12px; font-size: 18px;">Verify your Acadex email</h2>
      <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.5; color: #334155;">
        Hello ${safeName}, enter the verification code below in your Institution &amp; Profile page:
      </p>
      <div style="margin: 16px 0; padding: 14px 18px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; font-family: monospace; font-size: 22px; font-weight: 700; letter-spacing: 4px; text-align: center; color: #0f172a;">
        ${safeCode}
      </div>
      <p style="margin: 16px 0 0; font-size: 12px; color: #64748b;">
        This code expires in ${params.expiresMinutes} minutes.
      </p>
    </div>
  `.trim();

  await sendTransactionalEmail({
    to: params.to,
    subject,
    text,
    html,
  });
}
