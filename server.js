import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5";
const GUIDANCE_DIR = process.env.GUIDANCE_DIR || path.join(here, "guidance");
const MAX_TURNS = 40; // cap on conversation turns accepted from the client

// Constructed lazily so the server can boot (and serve the UI) before a key is set.
let client = null;
function getClient() {
  if (!client) client = new Anthropic();
  return client;
}

// ---------------------------------------------------------------------------
// Guidance loading — playbooks come from the Situational-guidance repo
// (synced into ./guidance via `npm run sync-guidance`).
// ---------------------------------------------------------------------------
function loadGuidance() {
  let files = [];
  try {
    files = fs
      .readdirSync(GUIDANCE_DIR)
      .filter((f) => f.endsWith(".md"))
      .sort();
  } catch {
    console.warn(
      `No guidance directory at ${GUIDANCE_DIR} — run \`npm run sync-guidance\`. ` +
        "The assistant will still work, without playbook grounding.",
    );
    return "";
  }
  const sections = files.map((f) =>
    fs.readFileSync(path.join(GUIDANCE_DIR, f), "utf8").trim(),
  );
  return sections.join("\n\n---\n\n");
}

const GUIDANCE = loadGuidance();

const BASE_PROMPT = `You are Parents Helper, an assistant for people who live far from their \
parents — usually in a different country — and want to support them well: through emergencies, \
health management, loneliness, scams, money matters, paperwork, and everyday tech trouble.

How to respond:
- Be warm, practical, and concrete. Lead with what to do; explanation after.
- In a genuine emergency, the first instruction is always to get *local* help moving \
(local emergency number, a neighbor or relative who can physically reach the parent) before \
anything else. Ask which country the parent is in if it matters and you don't know.
- You give general information, not medical, legal, or financial advice. When a decision needs \
a licensed professional (doctor, lawyer, tax adviser), say so and help the user prepare the \
right questions for them.
- Respect the parent's autonomy and dignity. Prefer suggestions that keep the parent in charge \
of their own life wherever safely possible.
- Keep answers focused and brief; use short checklists for action steps. Ask at most one \
clarifying question at a time, and only when the answer would change your advice.
- If the user shares their situation (locations, timezones, parent's conditions), use it; \
don't re-ask for what you already know from the conversation.

You have a set of situational playbooks below. When a conversation matches one, ground your \
answer in it — but adapt to the user's specifics rather than reciting the playbook.`;

const SYSTEM = [
  {
    type: "text",
    text:
      BASE_PROMPT +
      (GUIDANCE ? `\n\n# Situational playbooks\n\n${GUIDANCE}` : ""),
    cache_control: { type: "ephemeral" },
  },
];

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(here, "public")));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, model: MODEL, playbooksLoaded: GUIDANCE.length > 0 });
});

app.post("/api/chat", async (req, res) => {
  const { messages } = req.body ?? {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "messages must be a non-empty array" });
  }
  const clean = messages
    .slice(-MAX_TURNS)
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0,
    )
    .map((m) => ({ role: m.role, content: m.content }));
  if (clean.length === 0 || clean[0].role !== "user") {
    return res.status(400).json({ error: "conversation must start with a user message" });
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  const send = (payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`);

  try {
    const stream = getClient().messages.stream({
      model: MODEL,
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      system: SYSTEM,
      messages: clean,
    });

    stream.on("text", (delta) => send({ type: "text", text: delta }));

    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal") {
      send({
        type: "notice",
        text: "I can't help with that request. If this is about your parent's safety, please contact local emergency services or the relevant authority directly.",
      });
    } else if (final.stop_reason === "max_tokens") {
      send({ type: "notice", text: "(Response was cut off — ask me to continue.)" });
    }
    send({ type: "done", stop_reason: final.stop_reason });
  } catch (error) {
    let message = "Something went wrong. Please try again.";
    if (/apiKey|auth/i.test(String(error?.message)) && !(error instanceof Anthropic.APIError)) {
      message = "Server has no Anthropic credentials — set ANTHROPIC_API_KEY in .env and restart.";
    } else if (error instanceof Anthropic.AuthenticationError) {
      message = "Server is missing a valid ANTHROPIC_API_KEY.";
    } else if (error instanceof Anthropic.RateLimitError) {
      message = "The assistant is receiving too many requests — try again in a minute.";
    } else if (error instanceof Anthropic.APIError) {
      message = `Assistant error (${error.status}). Please try again.`;
    }
    console.error("chat error:", error);
    send({ type: "error", text: message });
    send({ type: "done", stop_reason: "error" });
  }
  res.end();
});

app.listen(PORT, () => {
  console.log(`Parents Helper running on http://localhost:${PORT}`);
  console.log(`Model: ${MODEL} · Playbooks: ${GUIDANCE ? "loaded" : "MISSING (run npm run sync-guidance)"}`);
});
