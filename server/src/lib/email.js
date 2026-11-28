import logger from '../logger.js';

/**
 * Send an email via configured provider (mailgun / sendgrid) or log in dev mode.
 * @param {{ from?: string, to: string, subject: string, text: string, html?: string, headers?: Record<string,string> }} mail
 */
export async function sendEmail(mail) {
  const from = mail.from || process.env.EMAIL_FROM || 'hr@example.com';
  const payload = { ...mail, from };

  if (process.env.EMAIL_DEV_LOG === 'true' || !process.env.EMAIL_PROVIDER) {
    logger.info({ email: payload }, 'DEV EMAIL (not actually sent)');
    return { id: `dev-${Date.now()}`, provider: 'dev' };
  }

  const provider = process.env.EMAIL_PROVIDER.toLowerCase();

  if (provider === 'mailgun') {
    const apiKey = process.env.MAILGUN_API_KEY;
    const domain = process.env.MAILGUN_DOMAIN;
    if (!apiKey || !domain) {
      throw new Error('MAILGUN_API_KEY and MAILGUN_DOMAIN must be set');
    }

    const form = new URLSearchParams();
    form.set('from', from);
    form.set('to', payload.to);
    form.set('subject', payload.subject);
    form.set('text', payload.text || '');
    if (payload.html) form.set('html', payload.html);
    if (payload.headers) {
      for (const [k, v] of Object.entries(payload.headers)) {
        if (v) form.set(`h:${k}`, v);
      }
    }

    const auth = Buffer.from(`api:${apiKey}`).toString('base64');
    const res = await fetch(`https://api.mailgun.net/v3/${domain}/messages`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}` },
      body: form,
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Mailgun error ${res.status}: ${body}`);
    }
    return res.json();
  }

  if (provider === 'sendgrid') {
    const apiKey = process.env.SENDGRID_API_KEY;
    if (!apiKey) {
      throw new Error('SENDGRID_API_KEY must be set');
    }

    const content = [{ type: 'text/plain', value: payload.text || '' }];
    if (payload.html) content.push({ type: 'text/html', value: payload.html });

    const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: payload.to }] }],
        from: { email: from },
        subject: payload.subject,
        content,
        headers: payload.headers || undefined,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`SendGrid error ${res.status}: ${body}`);
    }
    return { id: res.headers.get('x-message-id') || `sg-${Date.now()}`, provider: 'sendgrid' };
  }

  throw new Error(`Unsupported EMAIL_PROVIDER: ${provider}`);
}
