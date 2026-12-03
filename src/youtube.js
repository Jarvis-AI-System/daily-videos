import fs from "node:fs";
import { log } from "./util.js";

// Uploads through YouTube's official Data API (no browser, no password).
// Needs YT_CLIENT_ID + YT_CLIENT_SECRET (one Google Cloud project) and a refresh token per channel (from auth.mjs).

export async function accessToken(refreshToken) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.YT_CLIENT_ID, client_secret: process.env.YT_CLIENT_SECRET,
      refresh_token: refreshToken, grant_type: "refresh_token",
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Google sign-in token refused: ${data.error} ${data.error_description || ""} — run auth.mjs again for this channel`);
  return data.access_token;
}

const clean = (s, max) => s.replace(/[<>]/g, "").slice(0, max);

export async function upload({ file, thumb, title, description, tags, categoryId, language, publishAt, privacy, refreshToken }) {
  const token = await accessToken(refreshToken);
  const size = fs.statSync(file).size;
  // keep the tag list under YouTube's 500-character limit
  const tagList = [];
  let len = 0;
  for (const t of tags.map((x) => x.replace(/[<>,]/g, "").trim()).filter(Boolean)) {
    if (len + t.length + 3 > 480) break;
    tagList.push(t); len += t.length + 3;
  }
  const meta = {
    snippet: {
      title: clean(title, 100), description: clean(description, 4900), tags: tagList,
      categoryId: String(categoryId), defaultLanguage: language, defaultAudioLanguage: language,
    },
    status: {
      privacyStatus: publishAt ? "private" : privacy,
      ...(publishAt ? { publishAt } : {}),
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: true, // honest AI label: voice is synthetic
    },
  };
  const init = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(size), "X-Upload-Content-Type": "video/mp4",
    },
    body: JSON.stringify(meta),
  });
  if (!init.ok) throw new Error(`YouTube refused the upload start: ${init.status} ${await init.text()}`);
  const where = init.headers.get("location");
  log(`upload: sending ${(size / 1e6).toFixed(1)} MB`);
  const put = await fetch(where, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "video/mp4", "Content-Length": String(size) },
    body: fs.readFileSync(file),
  });
  const video = await put.json();
  if (!put.ok) throw new Error(`YouTube upload failed: ${put.status} ${JSON.stringify(video).slice(0, 400)}`);
  log(`upload: done, video id ${video.id}, status ${video.status?.privacyStatus}`);

  if (thumb) {
    const t = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${video.id}`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/jpeg" }, body: fs.readFileSync(thumb),
    });
    if (!t.ok) log(`thumbnail not set (${t.status}) — custom thumbnails need a phone-verified channel: ${(await t.text()).slice(0, 200)}`);
    else log("upload: thumbnail set");
  }
  return video;
}
