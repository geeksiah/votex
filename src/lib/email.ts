import "server-only";

// Transactional email through Resend's HTTP API (the same account Supabase uses for sign-in codes).
// Without RESEND_API_KEY, development prints the message to the server log and production refuses,
// so a missing key never looks like a sent email.

export type Email = { to: string; subject: string; text: string; html?: string; replyTo?: string };

const FROM = () => process.env.EMAIL_FROM || "Votex <no-reply@votex.eventpeepo.com>";

export function emailReady(): boolean {
  return Boolean(process.env.RESEND_API_KEY) || process.env.NODE_ENV === "development";
}

export async function sendEmail(m: Email): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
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
