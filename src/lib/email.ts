import "server-only";

// Transactional email. Two ways to send, whichever is set up:
//   • Resend's HTTP API (RESEND_API_KEY), or
//   • any SMTP server (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS), e.g. the one EventPeepo already uses.
// Without either, development prints the message to the server log and production refuses, so a missing
// setup never looks like a sent email. Supabase's own sign-in emails are set up in Supabase (Auth → SMTP).

export type Email = { to: string; subject: string; text: string; html?: string; replyTo?: string };

const FROM = () => process.env.EMAIL_FROM || "Votex <no-reply@votex.eventpeepo.com>";

const smtpReady = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

export function emailReady(): boolean {
  return Boolean(process.env.RESEND_API_KEY) || smtpReady() || process.env.NODE_ENV === "development";
}

/** Which service sends email, for the platform status list. */
export function emailService(): string | null {
  return process.env.RESEND_API_KEY ? "Resend" : smtpReady() ? `SMTP (${process.env.SMTP_HOST})` : null;
}

async function viaSmtp(m: Email): Promise<boolean> {
  const nodemailer = await import("nodemailer");
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    await transport.sendMail({ from: FROM(), to: m.to, subject: m.subject, text: m.text, html: m.html, replyTo: m.replyTo });
    return true;
  } catch {
    return false;
  }
}

export async function sendEmail(m: Email): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (smtpReady()) return viaSmtp(m);
    if (process.env.NODE_ENV === "development") {
      console.info(`[email] to ${m.to}: ${m.subject}\n${m.text}`);
      return true;
    }
    return false;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM(), to: [m.to], subject: m.subject, text: m.text, html: m.html, reply_to: m.replyTo }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Figma "Email · Sign-in code": event name, the code large, one plain line. */
export function codeEmail(o: { event: string; code: string; line: string; footer: string }): Pick<Email, "subject" | "text" | "html"> {
  const spaced = `${o.code.slice(0, 3)} ${o.code.slice(3)}`;
  return {
    subject: `Your code is ${spaced}`,
    text: `${o.event}\n\nYour code: ${spaced}\n\n${o.line}\n\n${o.footer}`,
    html: `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#09090b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #e4e4e7;border-radius:12px">
<tr><td style="padding:32px 40px 0;font-size:15px;font-weight:600">${esc(o.event)}</td></tr>
<tr><td style="padding:16px 40px 0;font-size:24px;font-weight:600">Your code</td></tr>
<tr><td style="padding:16px 40px 0"><span style="display:inline-block;padding:16px 24px;background:#f4f4f5;border-radius:12px;font-size:36px;font-weight:600;letter-spacing:4px">${spaced}</span></td></tr>
<tr><td style="padding:16px 40px 32px;font-size:15px;line-height:1.45;color:#52525b">${esc(o.line)}</td></tr>
<tr><td style="padding:16px 40px;border-top:1px solid #e4e4e7;font-size:13px;color:#71717a">${esc(o.footer)}</td></tr>
</table></td></tr></table></body></html>`,
  };
}

/** Same frame as the code email, with one button: invites (judges, team). */
export function linkEmail(o: { event: string; heading: string; line: string; button: string; url: string; footer: string }): Pick<Email, "subject" | "text" | "html"> {
  return {
    subject: o.heading,
    text: `${o.event}\n\n${o.heading}\n\n${o.line}\n\n${o.button}: ${o.url}\n\n${o.footer}`,
    html: `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#09090b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #e4e4e7;border-radius:12px">
<tr><td style="padding:32px 40px 0;font-size:15px;font-weight:600">${esc(o.event)}</td></tr>
<tr><td style="padding:16px 40px 0;font-size:24px;font-weight:600">${esc(o.heading)}</td></tr>
<tr><td style="padding:16px 40px 0;font-size:15px;line-height:1.45;color:#52525b">${esc(o.line)}</td></tr>
<tr><td style="padding:24px 40px 32px"><a href="${esc(o.url)}" style="display:inline-block;padding:14px 24px;background:#18181b;color:#ffffff;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none">${esc(o.button)}</a></td></tr>
<tr><td style="padding:16px 40px;border-top:1px solid #e4e4e7;font-size:13px;color:#71717a">${esc(o.footer)}</td></tr>
</table></td></tr></table></body></html>`,
  };
}
