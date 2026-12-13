// Receives a request from a form on the website.
// It saves the request in private file storage (Vercel Blob) and posts it to a Slack channel.
//
// Settings (Vercel project → Settings → Environment Variables):
//   SLACK_WEBHOOK_URL      The Slack "incoming webhook" address of the channel that gets the requests.
//   BLOB_READ_WRITE_TOKEN  Vercel adds this by itself when a private Blob store is connected to the project.
//
// ponytail: the only spam protection is the hidden "company_site" field.
// Add a rate limit (Vercel Firewall) if spam gets through.

// About 3 MB of sound. Vercel accepts at most 4.5 MB in one request.
const MAX_AUDIO_CHARS = 4_000_000;

const text = (value, max) => String(value ?? "").trim().slice(0, max);

// Slack reads <, > and & as formatting, so they are replaced in text typed by visitors.
const slackSafe = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The browser sends the voice note as text: "data:audio/webm;codecs=opus;base64,AAAA…".
export function parseAudio(dataUrl) {
  const match = /^data:(audio\/[a-z0-9.+-]+)[^,]*;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? "");
  if (!match) return null;
  const type = match[1];
  const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
  return { type, ext, bytes: Buffer.from(match[2], "base64") };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  const body = req.body && typeof req.body === "object" ? req.body : {};

  // Real visitors never see this field, so only spam robots fill it in. They get a normal answer.
  if (body.company_site) return res.status(200).json({ ok: true });

  const request = {
    time: new Date().toISOString(),
    campaign: text(body.campaign, 60) || "website",
    name: text(body.name, 200),
    email: text(body.email, 200),
    phone: text(body.phone, 60),
    message: text(body.message, 5000),
  };
  if (typeof body.audio === "string" && body.audio.length > MAX_AUDIO_CHARS) {
    return res.status(413).json({ error: "The voice note is too large." });
  }
  const audio = parseAudio(body.audio);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(request.email)) {
    return res.status(400).json({ error: "A valid email address is needed." });
  }
  if (!request.message && !audio) {
    return res.status(400).json({ error: "A message or a voice note is needed." });
  }

  // 1. Save the request, so it is not lost if Slack is down.
  let saved = false;
  let voiceLink = "";
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    try {
      const { put } = await import("@vercel/blob");
      const stamp = request.time.replace(/[:.]/g, "-");
      const options = { access: "private", addRandomSuffix: true };
      if (audio) {
        const file = await put(`voice/${stamp}.${audio.ext}`, audio.bytes, { ...options, contentType: audio.type });
        request.voice = file.pathname;
        voiceLink = `https://${req.headers.host}/api/voice?p=${encodeURIComponent(file.pathname)}`;
      }
      await put(`requests/${stamp}.json`, JSON.stringify(request, null, 2), {
        ...options,
        contentType: "application/json",
      });
      saved = true;
    } catch (error) {
      console.error("Could not save the request in file storage:", error);
    }
  }
  if (audio && !voiceLink && !request.message) {
    // The voice note was the whole request and it is gone. The visitor is told to email instead.
    return res.status(502).json({ error: "The voice note could not be saved." });
  }

  // 2. Post the request to Slack.
  let posted = false;
  if (process.env.SLACK_WEBHOOK_URL) {
    const lines = [
      `*New request* from the “${slackSafe(request.campaign)}” form`,
      `*Name:* ${slackSafe(request.name) || "(not given)"}`,
      `*Email:* ${slackSafe(request.email)}`,
      request.phone && `*Phone:* ${slackSafe(request.phone)}`,
      request.message && `*Message:*\n${slackSafe(request.message)}`,
      audio && `*Voice note:* ${voiceLink || "it was recorded but could not be saved. Ask the sender to send it again."}`,
    ];
    try {
      const response = await fetch(process.env.SLACK_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: lines.filter(Boolean).join("\n") }),
      });
      posted = response.ok;
      if (!posted) console.error("Slack did not accept the request:", response.status);
    } catch (error) {
      console.error("Could not reach Slack:", error);
    }
  }

  // The request is safe when it reached Slack or was saved. If not, the visitor is told to email instead.
  if (!posted && !saved) return res.status(502).json({ error: "The request could not be delivered." });
  return res.status(200).json({ ok: true });
}
