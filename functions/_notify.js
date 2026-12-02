// Texts the hosts when an RSVP is filed, through Twilio.
// Set on the Pages project (Settings → Variables and Secrets):
//   TWILIO_ACCOUNT_SID   the account's SID (AC…)
//   TWILIO_AUTH_TOKEN    its auth token (as a secret)
//   TWILIO_FROM          the Twilio number to send from (+1…), or a Messaging Service SID (MG…)
//   NOTIFY_TO            who to text: one number or several, comma separated (+1…)
// With any of them missing, nothing is sent.

export async function notifyRsvp(env, rsvp, headcount) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM: from, NOTIFY_TO: to } = env;
  if (!sid || !token || !from || !to) return;

  const role = [rsvp.position, rsvp.dept].filter(Boolean).join(", ");
  const lines = [
    `RSVP: ${rsvp.name}${rsvp.guests ? ` +${rsvp.guests}` : ""}${role ? ` (${role})` : ""}`,
    rsvp.boss_message && `To the boss: ${rsvp.boss_message}`,
    rsvp.message && `Note: ${rsvp.message}`,
    [rsvp.email, rsvp.phone].filter(Boolean).join(" · "),
    `Headcount: ${headcount}`,
  ];
  const text = lines.filter(Boolean).join("\n");

  const sender = from.startsWith("MG") ? { MessagingServiceSid: from } : { From: from };
  const numbers = to.split(",").map((n) => n.trim()).filter(Boolean);
  // A text is a nice-to-have: an RSVP is never refused because one failed.
  await Promise.all(
    numbers.map(async (number) => {
      try {
        const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
          method: "POST",
          headers: {
            authorization: `Basic ${btoa(`${sid}:${token}`)}`,
            "content-type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({ ...sender, To: number, Body: text }),
        });
        if (!resp.ok) console.error("RSVP text failed", resp.status, await resp.text());
      } catch (err) {
        console.error("RSVP text failed", err);
      }
    })
  );
}
