// Sending email, for blasts to guests (functions/api/blast.js). The provider
// is Resend (resend.com); to use another, rewrite sendEmails below: it takes
// a list of messages and says how each went.
// Set on the Pages project (Settings → Variables and Secrets):
//   RESEND_API_KEY   the API key (as a secret)
//   EMAIL_FROM       who it's from, on a domain verified with Resend, e.g.
//                    "Slug & Dandelion <party@slugdandelion.party>"
//   EMAIL_REPLY_TO   optional: where guests' replies go (say, your own inbox)
// With the key or the From address missing, email is off.

export const emailReady = (env) => Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);

const BATCH = 100; // Resend's most per request
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// messages: [{ to, subject, text, html, attachments? }]. `to` is one
// address, or a list of them (at most 50: Resend's limit) who all see each
// other on the email. attachments: [{ filename, content (base64),
// content_type?, content_id? (to show it in the html as cid:…) }].
// Returns [{ to, ok, status, detail }]. Never throws.
export async function sendEmails(env, messages) {
  // Resend's batch sending can't carry attachments: those go one at a time.
  if (messages.some((m) => m.attachments?.length)) return sendOneByOne(env, messages);
  const results = [];
  for (let i = 0; i < messages.length; i += BATCH) {
    const chunk = messages.slice(i, i + BATCH);
    if (i) await pause(600); // Resend allows about two requests a second
    let status = 0;
    let detail;
    try {
      const resp = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { authorization: `Bearer ${env.RESEND_API_KEY.trim()}`, "content-type": "application/json" },
        body: JSON.stringify(
          chunk.map((m) => ({
            from: env.EMAIL_FROM,
            to: [].concat(m.to),
            subject: m.subject,
            text: m.text,
            html: m.html,
            ...(env.EMAIL_REPLY_TO ? { reply_to: env.EMAIL_REPLY_TO } : {}),
          }))
        ),
      });
      status = resp.status;
      detail = resp.ok ? "sent" : (await resp.text()).slice(0, 300);
      if (!resp.ok) console.error("Email failed", status, detail);
    } catch (err) {
      detail = `Could not reach Resend: ${String(err?.message)}`;
      console.error("Email failed", detail);
    }
    for (const m of chunk) results.push({ to: m.to, ok: status >= 200 && status < 300, status, detail });
  }
  return results;
}

const PER_SECOND = 4; // well under Resend's 10 requests a second

async function sendOneByOne(env, messages) {
  const results = [];
  for (const [i, m] of messages.entries()) {
    if (i) await pause(1000 / PER_SECOND);
    let status = 0;
    let detail;
    try {
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${env.RESEND_API_KEY.trim()}`, "content-type": "application/json" },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [].concat(m.to),
          subject: m.subject,
          text: m.text,
          html: m.html,
          attachments: m.attachments,
          ...(env.EMAIL_REPLY_TO ? { reply_to: env.EMAIL_REPLY_TO } : {}),
        }),
      });
      status = resp.status;
      detail = resp.ok ? "sent" : (await resp.text()).slice(0, 300);
      if (!resp.ok) console.error("Email failed", status, detail);
    } catch (err) {
      detail = `Could not reach Resend: ${String(err?.message)}`;
      console.error("Email failed", detail);
    }
    results.push({ to: m.to, ok: status >= 200 && status < 300, status, detail });
  }
  return results;
}
