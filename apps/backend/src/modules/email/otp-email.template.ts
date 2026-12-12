export interface OtpEmailContent {
  otpCode: string;
  expiresInMinutes: number;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export function renderOtpEmail(content: OtpEmailContent): RenderedEmail {
  if (
    !/^\d{6}$/.test(content.otpCode) ||
    !Number.isInteger(content.expiresInMinutes) ||
    content.expiresInMinutes < 1
  ) {
    throw new TypeError("Invalid OTP email content");
  }

  const escapedCode = escapeHtml(content.otpCode);
  const expiryText = `This code expires in ${content.expiresInMinutes} minutes.`;

  return {
    subject: "Your CareCircle verification code",
    text: `Your CareCircle verification code is ${content.otpCode}.\n\n${expiryText}\nIf you did not request this code, you can ignore this email.`,
    html: [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"></head>',
      '<body style="margin:0;background:#f8fafc;color:#172554;font-family:Arial,sans-serif;">',
      '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">',
      '<tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:32px;">',
      '<tr><td><h1 style="margin:0 0 24px;font-size:22px;">CareCircle</h1>',
      '<p style="margin:0 0 16px;">Your verification code is:</p>',
      `<p style="margin:0 0 20px;font-size:32px;font-weight:700;letter-spacing:6px;color:#1d4ed8;"><strong>${escapedCode}</strong></p>`,
      `<p style="margin:0 0 16px;">${expiryText}</p>`,
      '<p style="margin:0;color:#475569;">If you did not request this code, you can ignore this email.</p>',
      "</td></tr></table></td></tr></table></body></html>",
    ].join(""),
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return character;
    }
  });
}
