import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import { TOOL_SCHEMAS, runTool } from "./tools.js";

const {
  WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WEBHOOK_VERIFY_TOKEN,
  META_APP_SECRET, CLAUDE_MODEL = "claude-sonnet-5-5", PORT = 3000,
} = process.env;

const GRAPH = `https://graph.facebook.com/v27.0/${WHATSAPP_PHONE_ID}`;
const claude = new Anthropic();

const SYSTEM = `You are a helpful assistant replying over WhatsApp.
Keep replies short - 1-3 sentences, no markdown headings or tables.
WhatsApp supports *bold*, _italic_ and plain bullet lines only.
Reply in the same language the user writes in, including Roman Urdu.`;

/* ---------- state (swap for Redis/Postgres in production) ---------- */
const history = new Map();   // phone -> [{role, content}]
const seen = new Map();      // wamid -> timestamp
const MAX_TURNS = 20;

function remember(from, msg) {
  const h = history.get(from) ?? [];
  h.push(msg);
  history.set(from, h.slice(-MAX_TURNS));
  return history.get(from);
}
function isDuplicate(wamid) {
  const now = Date.now();
  for (const [id, t] of seen) if (now - t > 3600e3) seen.delete(id);
  if (seen.has(wamid)) return true;
  seen.set(wamid, now);
  return false;
}

/* ---------- WhatsApp Cloud API helpers ---------- */
async function graph(path, body) {
  const res = await fetch(`${GRAPH}/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${WHATSAPP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) console.error("graph error", res.status, await res.text());
  return res;
}

const markRead = (id) =>
  graph("messages", { messaging_product: "whatsapp", status: "read",
                      message_id: id, typing_indicator: { type: "text" } });

// WhatsApp caps a text body at 4096 chars
const sendText = (to, body) =>
  graph("messages", { messaging_product: "whatsapp", recipient_type: "individual",
                      to, type: "text", text: { body: body.slice(0, 4096) } });

/* ---------- the agent loop ---------- */
async function askClaude(from, userText) {
  let messages = remember(from, { role: "user", content: userText });

  for (let hop = 0; hop < 5; hop++) {          // tool-use hops
    const res = await claude.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 1024,
      system: SYSTEM,
      tools: TOOL_SCHEMAS,
      messages,
    });

    messages = remember(from, { role: "assistant", content: res.content });

    if (res.stop_reason !== "tool_use") {
      return res.content.filter((b) => b.type === "text")
                        .map((b) => b.text).join("\n").trim();
    }

    const results = [];
    for (const block of res.content) {
      if (block.type !== "tool_use") continue;
      let out;
      try { out = await runTool(block.name, block.input); }
      catch (e) { out = { error: String(e.message ?? e) }; }
      results.push({ type: "tool_result", tool_use_id: block.id,
                     content: JSON.stringify(out) });
    }
    messages = remember(from, { role: "user", content: results });
  }
  return "Maaf kijiye, is sawal par main atak gaya. Dobara poochhein?";
}

/* ---------- webhook ---------- */
const app = express();
app.use(express.json({
  verify: (req, _res, buf) => { req.rawBody = buf; },   // needed for HMAC
}));

app.get("/webhook", (req, res) => {
  const q = req.query;
  if (q["hub.mode"] === "subscribe" && q["hub.verify_token"] === WEBHOOK_VERIFY_TOKEN)
    return res.status(200).send(q["hub.challenge"]);
  res.sendStatus(403);
});

function validSignature(req) {
  if (!META_APP_SECRET) return true;                    // dev only
  const header = req.get("x-hub-signature-256") ?? "";
  const expected = "sha256=" + crypto
    .createHmac("sha256", META_APP_SECRET).update(req.rawBody).digest("hex");
  const a = Buffer.from(header), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.post("/webhook", (req, res) => {
  if (!validSignature(req)) return res.sendStatus(401);
  res.sendStatus(200);                                  // ack first, work after
  handle(req.body).catch((e) => console.error("handler", e));
});

async function handle(payload) {
  const value = payload.entry?.[0]?.changes?.[0]?.value;
  const msg = value?.messages?.[0];
  if (!msg) return;                                     // status update, ignore
  if (isDuplicate(msg.id)) return;

  const from = msg.from;
  await markRead(msg.id);

  if (msg.type !== "text") {
    return sendText(from, "Filhaal main sirf text messages samajh sakta hoon.");
  }

  const reply = await askClaude(from, msg.text.body);
  if (reply) await sendText(from, reply);
}

app.get("/health", (_, res) => res.send("ok"));
app.listen(PORT, () => console.log(`listening on :${PORT}`));
