// One-time sign-in per channel. Opens Google in your browser; you pick the channel and click Allow.
// The long-lived token is saved to .env and (if the GitHub CLI is signed in) straight into the repo's Secrets.
//   node auth.mjs --channel ai-news
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { ROOT, loadEnv } from "./src/util.js";

loadEnv();
const i = process.argv.indexOf("--channel");
const id = i > 0 ? process.argv[i + 1] : null;
if (!id) { console.error("Usage: node auth.mjs --channel <id>"); process.exit(1); }
const { YT_CLIENT_ID: cid, YT_CLIENT_SECRET: secret } = process.env;
if (!cid || !secret) { console.error("Put YT_CLIENT_ID and YT_CLIENT_SECRET in .env first (see README step 3)."); process.exit(1); }

const PORT = 8765;
const redirect = `http://127.0.0.1:${PORT}`;
const name = `YT_REFRESH_TOKEN_${id.toUpperCase().replace(/-/g, "_")}`;
const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
  client_id: cid, redirect_uri: redirect, response_type: "code", access_type: "offline", prompt: "consent",
  scope: "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
});

const server = http.createServer(async (req, res) => {
  const code = new URL(req.url, redirect).searchParams.get("code");
  if (!code) { res.end("No code in the reply. Close this tab and run auth.mjs again."); return; }
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: cid, client_secret: secret, redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  const data = await r.json();
  if (!data.refresh_token) {
    res.end("Google gave no long-lived token. Remove this app's access at myaccount.google.com/permissions and run again.");
    console.error(data); process.exit(1);
  }
  res.end(`Done. ${id} is connected. You can close this tab.`);

  const envFile = path.join(ROOT, ".env");
  let env = fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "";
  env = env.split(/\r?\n/).filter((l) => !l.startsWith(`${name}=`)).join("\n").trimEnd() + `\n${name}=${data.refresh_token}\n`;
  fs.writeFileSync(envFile, env);
  console.log(`Saved ${name} to .env`);

  const gh = spawnSync("gh", ["secret", "set", name], { input: data.refresh_token, cwd: ROOT, encoding: "utf8" });
  console.log(gh.status === 0 ? `Also saved ${name} to the GitHub repo Secrets.` : `Could not save to GitHub automatically (${(gh.stderr || "").trim()}). Add it by hand: repo Settings > Secrets > Actions > ${name}`);
  server.close();
  process.exit(0);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Opening Google sign-in for channel "${id}". Pick THAT channel, then click Allow.\nIf no browser opens, open this link:\n${url}\n`);
  const opener = process.platform === "win32" ? ["cmd", ["/c", "start", "", url.replace(/&/g, "^&")]] : ["xdg-open", [url]];
  spawn(opener[0], opener[1], { stdio: "ignore", detached: true }).unref();
});
