import nodemailer from "nodemailer";
import { randomUUID } from "node:crypto";
import { pool } from "./db.js";

type MailTemplate = "welcome" | "password_reset";

export type MailDelivery = {
  mode: "outbox" | "smtp";
  status: "queued" | "sent" | "failed";
};

function htmlEscape(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

export async function deliverMail(
  recipient: string,
  template: MailTemplate,
  subject: string,
  body: string,
): Promise<MailDelivery> {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO app.mail_outbox (id, recipient, template, subject, body)
     VALUES ($1::uuid, $2, $3, $4, $5)`,
    [id, recipient, template, subject, body],
  );

  const mode = process.env.MAIL_DELIVERY_MODE === "smtp" ? "smtp" : "outbox";
  const smtpUrl = process.env.SMTP_URL;
  if (mode !== "smtp" || !smtpUrl) return { mode: "outbox", status: "queued" };

  try {
    const transport = nodemailer.createTransport(smtpUrl);
    const result = await transport.sendMail({
      from: process.env.MAIL_FROM ?? "NLtodtSearch <no-reply@hancockai.net>",
      to: recipient,
      subject,
      text: body,
      html: `<p>${htmlEscape(body).replaceAll("\n", "<br>")}</p>`,
    });
    await pool.query(
      `UPDATE app.mail_outbox
          SET delivery_status = 'sent', provider_message_id = $2, sent_at = now()
        WHERE id = $1::uuid`,
      [id, result.messageId],
    );
    return { mode, status: "sent" };
  } catch (error) {
    await pool.query("UPDATE app.mail_outbox SET delivery_status = 'failed' WHERE id = $1::uuid", [id]);
    console.error("Mail delivery failed", error instanceof Error ? error.name : "UnknownError");
    return { mode, status: "failed" };
  }
}
