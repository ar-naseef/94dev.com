// Plays one voice note from private file storage (Vercel Blob).
// The Slack message of a request links here. The file name has a long random
// part, so only a person who has the link can open it.

import { Readable } from "node:stream";
import { get } from "@vercel/blob";

export default async function handler(req, res) {
  const pathname = String(req.query.p ?? "");
  // Only files in the "voice" folder. The saved requests (names, emails) stay closed.
  if (!/^voice\/[\w.-]+$/.test(pathname)) return res.status(400).send("Bad request");

  const result = await get(pathname, { access: "private" });
  if (result?.statusCode !== 200) return res.status(404).send("Not found");

  res.setHeader("Content-Type", result.blob.contentType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  Readable.fromWeb(result.stream).pipe(res);
}
