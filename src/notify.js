// Optional: a Telegram message after each run. Needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.
export async function notify(text) {
  const { TELEGRAM_BOT_TOKEN: t, TELEGRAM_CHAT_ID: c } = process.env;
  if (!t || !c) return;
  try {
    await fetch(`https://api.telegram.org/bot${t}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: c, text, disable_web_page_preview: true }),
    });
  } catch { /* a failed message must never fail the video */ }
}
