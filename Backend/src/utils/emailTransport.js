const nodemailer = require("nodemailer");

const smtpTransporter = nodemailer.createTransport({
  ...(process.env.SMTP_HOST ? { host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === "true", requireTLS: process.env.SMTP_REQUIRE_TLS !== "false" } : { service: "gmail" }),
  connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  ...(process.env.EMAIL_USER && (process.env.SMTP_PASSWORD || process.env.EMAIL_PASS) ? { auth: { user: process.env.EMAIL_USER, pass: process.env.SMTP_PASSWORD || process.env.EMAIL_PASS } } : {}),
});

// Some hosts (e.g. Render's free plan) block outbound SMTP ports. When BREVO_API_KEY is set,
// mail is sent through Brevo's HTTPS API on port 443 instead, with the same sendMail() interface.
const toAddress = (value) => {
  if (!value) return null;
  if (typeof value === "object") return { email: value.address, ...(value.name ? { name: value.name } : {}) };
  const match = String(value).match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return match ? { email: match[2].trim(), ...(match[1].trim() ? { name: match[1].trim() } : {}) } : { email: String(value).trim() };
};
const toList = (value) => (Array.isArray(value) ? value : value ? String(value).split(",") : []).map(toAddress).filter((item) => item?.email);

const brevoTransporter = {
  async sendMail(mail) {
    const sender = toAddress(mail.from || process.env.EMAIL_FROM || process.env.EMAIL_USER);
    const to = toList(mail.to);
    const body = {
      sender: { name: "CMRunite", ...sender },
      to,
      subject: mail.subject,
      ...(mail.html ? { htmlContent: mail.html } : {}),
      ...(mail.text ? { textContent: mail.text } : {}),
      ...(toList(mail.cc).length ? { cc: toList(mail.cc) } : {}),
      ...(toList(mail.bcc).length ? { bcc: toList(mail.bcc) } : {}),
      ...(mail.replyTo ? { replyTo: toAddress(mail.replyTo) } : {}),
      ...(mail.attachments?.length ? {
        attachment: mail.attachments.filter((item) => item.content).map((item) => ({
          name: item.filename || "attachment",
          content: Buffer.isBuffer(item.content) ? item.content.toString("base64") : Buffer.from(String(item.content)).toString("base64"),
        })),
      } : {}),
    };
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": process.env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const error = new Error(`Brevo API rejected the email (HTTP ${response.status})`);
      error.code = `BREVO_HTTP_${response.status}`;
      throw error;
    }
    const result = await response.json().catch(() => ({}));
    return { accepted: to.map((item) => item.email), rejected: [], messageId: result.messageId, response: `${response.status} OK` };
  },
};

const transporter = process.env.BREVO_API_KEY ? brevoTransporter : smtpTransporter;

const isConfigured = () => Boolean(
  (process.env.BREVO_API_KEY && (process.env.EMAIL_FROM || process.env.EMAIL_USER)) ||
  (process.env.EMAIL_USER && (process.env.SMTP_PASSWORD || process.env.EMAIL_PASS || (process.env.NODE_ENV !== "production" && process.env.SMTP_HOST)))
);
module.exports = { transporter, isConfigured };
