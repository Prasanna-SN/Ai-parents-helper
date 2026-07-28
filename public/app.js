// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------
const messagesEl = document.getElementById("messages");
const form = document.getElementById("composer");
const input = document.getElementById("input");
const sendBtn = document.getElementById("send");

const history = []; // [{role, content}]
let busy = false;

function addBubble(role, text) {
  const wrap = document.createElement("div");
  wrap.className = `msg ${role}`;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = text;
  wrap.appendChild(bubble);
  messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return bubble;
}

// Minimal markdown-ish rendering for the assistant: paragraphs, bullets, bold.
function renderAssistant(el, raw) {
  const esc = raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const html = esc
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split("\n");
      const isList = lines.every((l) => /^\s*([-*]|\d+[.)])\s+/.test(l) || l.trim() === "");
      if (isList) {
        const items = lines
          .filter((l) => l.trim())
          .map((l) => `<li>${l.replace(/^\s*([-*]|\d+[.)])\s+/, "")}</li>`)
          .join("");
        return `<ul>${items}</ul>`;
      }
      return `<p>${block.replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
  el.innerHTML = html;
}

async function send(text) {
  if (busy || !text.trim()) return;
  busy = true;
  sendBtn.disabled = true;

  history.push({ role: "user", content: text });
  addBubble("user", text);
  const bubble = addBubble("assistant", "…");
  let acc = "";

  try {
    const resp = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history }),
    });
    if (!resp.ok || !resp.body) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error || `Request failed (${resp.status})`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\n\n");
      buffer = events.pop();
      for (const evt of events) {
        const line = evt.split("\n").find((l) => l.startsWith("data: "));
        if (!line) continue;
        const payload = JSON.parse(line.slice(6));
        if (payload.type === "text") {
          acc += payload.text;
          renderAssistant(bubble, acc);
          messagesEl.scrollTop = messagesEl.scrollHeight;
        } else if (payload.type === "notice" || payload.type === "error") {
          acc += (acc ? "\n\n" : "") + payload.text;
          renderAssistant(bubble, acc);
        }
      }
    }
    if (!acc.trim()) acc = "(no response — please try again)";
    renderAssistant(bubble, acc);
    history.push({ role: "assistant", content: acc });
  } catch (e) {
    bubble.textContent = `⚠️ ${e.message}`;
    history.pop(); // drop the failed user turn so a retry starts clean
  } finally {
    busy = false;
    sendBtn.disabled = false;
    input.focus();
  }
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value;
  input.value = "";
  autoGrow();
  send(text);
});
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    form.requestSubmit();
  }
});
function autoGrow() {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 160) + "px";
}
input.addEventListener("input", autoGrow);

document.getElementById("chips").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-prompt]");
  if (btn) send(btn.dataset.prompt);
});

// ---------------------------------------------------------------------------
// Best-time-to-call widget
// ---------------------------------------------------------------------------
const tzYou = document.getElementById("tz-you");
const tzParent = document.getElementById("tz-parent");
const tzResult = document.getElementById("tz-result");

const zones = typeof Intl.supportedValuesOf === "function"
  ? Intl.supportedValuesOf("timeZone")
  : ["UTC", "America/New_York", "Europe/London", "Asia/Kolkata", "Asia/Singapore", "Australia/Sydney"];

for (const sel of [tzYou, tzParent]) {
  for (const z of zones) {
    const opt = document.createElement("option");
    opt.value = z;
    opt.textContent = z.replace(/_/g, " ");
    sel.appendChild(opt);
  }
}
tzYou.value = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
tzParent.value = zones.includes("Asia/Kolkata") ? "Asia/Kolkata" : "UTC";

function localHour(utcDate, timeZone) {
  return Number(
    new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hour12: false }).format(utcDate) % 24,
  );
}

function fmt(h) {
  const period = h < 12 ? "am" : "pm";
  const display = h % 12 === 0 ? 12 : h % 12;
  return `${display}${period}`;
}

function updateOverlap() {
  const now = new Date();
  const good = [];
  for (let i = 0; i < 24; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), i));
    const a = localHour(d, tzYou.value);
    const b = localHour(d, tzParent.value);
    const awake = (h) => h >= 8 && h < 22;
    if (awake(a) && awake(b)) good.push({ you: a, parent: b });
  }
  if (good.length === 0) {
    tzResult.innerHTML = `<p class="tz-none">No comfortable overlap — one of you will need an early morning or late evening call.</p>`;
    return;
  }
  // Group consecutive "your" hours into ranges.
  const ranges = [];
  let start = 0;
  for (let i = 1; i <= good.length; i++) {
    const prev = good[i - 1];
    const cur = good[i];
    if (!cur || (cur.you !== (prev.you + 1) % 24)) {
      ranges.push([good[start], prev]);
      start = i;
    }
  }
  tzResult.innerHTML = ranges
    .map(
      ([a, b]) =>
        `<div class="tz-range"><strong>${fmt(a.you)}–${fmt((b.you + 1) % 24)}</strong> your time ` +
        `<span>= ${fmt(a.parent)}–${fmt((b.parent + 1) % 24)} for them</span></div>`,
    )
    .join("");
}

tzYou.addEventListener("change", updateOverlap);
tzParent.addEventListener("change", updateOverlap);
updateOverlap();
autoGrow();
input.focus();
