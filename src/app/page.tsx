"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { estimateTokens } from "@/lib/router";
import { makeConversation, readAppData, writeAppData } from "@/lib/storage";
import { summarizeComponents } from "@/lib/pricing";
import type { AppData, ChatMessage, Complexity, Conversation, RouterMode, RouterResponse, UsageEntry } from "@/lib/types";

type Section = "chat" | "stats" | "settings";

const modeLabels: Record<RouterMode, string> = {
  auto: "Avto",
  economy: "Tejamkor",
  claude: "Claude Pro"
};

const complexityLabels: Record<Complexity, string> = {
  simple: "Oddiy",
  medium: "O‘rta",
  hard: "Murakkab"
};

const quickPrompts = [
  { icon: "↗", title: "Tarjima", prompt: "Quyidagi matnni ingliz tiliga tarjima qilib ber: " },
  { icon: "✳", title: "Tushuntirish", prompt: "Quyidagi mavzuni sodda qilib tushuntir: " },
  { icon: "</>", title: "Kod yozish", prompt: "Quyidagi vazifa uchun kod yoz: " }
];

function formatMoney(value: number) {
  if (value === 0) return "$0.00";
  if (value < 0.0001) return "<$0.0001";
  return "$" + value.toFixed(value < 0.01 ? 4 : 3);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("uz-UZ", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function newId() {
  return crypto.randomUUID();
}

function addEntry(data: AppData, response: RouterResponse, complexity: Complexity): AppData {
  if (!response.components.length) return data;
  const totals = summarizeComponents(response.components);
  const entry: UsageEntry = {
    id: newId(),
    createdAt: new Date().toISOString(),
    provider: "openai",
    model: response.model,
    complexity,
    ...totals,
    components: response.components
  };
  return { ...data, usage: [entry, ...data.usage].slice(0, 2000) };
}

export default function Home() {
  const [data, setData] = useState<AppData | null>(null);
  const [section, setSection] = useState<Section>("chat");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [activeHandoffId, setActiveHandoffId] = useState("");
  const [claudeAnswer, setClaudeAnswer] = useState("");
  const [claudeTokens, setClaudeTokens] = useState("");
  const [notice, setNotice] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setData(readAppData());
  }, []);

  useEffect(() => {
    if (data) writeAppData(data);
  }, [data]);

  const activeConversation = useMemo(
    () => data?.conversations.find((item) => item.id === data.activeConversationId) ?? null,
    [data]
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeConversation?.messages.length, sending, section]);

  function updateConversation(id: string, updater: (conversation: Conversation) => Conversation) {
    setData((current) => {
      if (!current) return current;
      return {
        ...current,
        conversations: current.conversations.map((conversation) =>
          conversation.id === id ? updater(conversation) : conversation
        )
      };
    });
  }

  function startConversation() {
    const conversation = makeConversation();
    setData((current) =>
      current
        ? {
            ...current,
            conversations: [conversation, ...current.conversations],
            activeConversationId: conversation.id
          }
        : current
    );
    setSection("chat");
    setDraft("");
    setError("");
    inputRef.current?.focus();
  }

  function selectConversation(id: string) {
    setData((current) => (current ? { ...current, activeConversationId: id } : current));
    setSection("chat");
  }

  async function sendMessage(event?: FormEvent) {
    event?.preventDefault();
    if (!data || !activeConversation || sending) return;
    const content = draft.trim();
    if (!content) return;

    const conversationId = activeConversation.id;
    const userMessage: ChatMessage = {
      id: newId(),
      role: "user",
      content,
      createdAt: new Date().toISOString()
    };
    const requestMessages = [...activeConversation.messages, userMessage];
    updateConversation(conversationId, (conversation) => ({
      ...conversation,
      title: conversation.messages.some((message) => message.role === "user")
        ? conversation.title
        : content.slice(0, 44),
      updatedAt: userMessage.createdAt,
      messages: [...conversation.messages, userMessage]
    }));
    setDraft("");
    setSending(true);
    setError("");

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: requestMessages, mode: data.mode })
      });
      const result = (await response.json()) as RouterResponse & { error?: string };
      if (!response.ok) throw new Error(result.error || "So‘rov bajarilmadi.");

      const assistantMessage: ChatMessage = {
        id: newId(),
        role: "assistant",
        content:
          result.kind === "handoff"
            ? "Savol Claude Pro uchun tayyorlandi. Promptni ko‘rib chiqing, xohlasangiz tahrirlang va rasmiy Claude sahifasida qo‘lda davom eting."
            : result.response || "Javob topilmadi.",
        createdAt: new Date().toISOString(),
        route: {
          complexity: result.complexity,
          model: result.model,
          reason: result.reason,
          fallback: result.fallback,
          durationMs: result.durationMs
        },
        handoff:
          result.kind === "handoff"
            ? {
                prompt: result.prompt || "",
                id: result.handoffId || newId(),
                status: "ready",
                estimatedInputTokens: result.estimatedInputTokens || 0
              }
            : undefined
      };

      updateConversation(conversationId, (conversation) => ({
        ...conversation,
        updatedAt: assistantMessage.createdAt,
        messages: [...conversation.messages, assistantMessage]
      }));
      setData((current) => (current ? addEntry(current, result, result.complexity) : current));
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "Noma’lum xatolik yuz berdi.";
      setError(message);
      const failedMessage: ChatMessage = {
        id: newId(),
        role: "assistant",
        content: "So‘rovni bajarib bo‘lmadi: " + message,
        createdAt: new Date().toISOString()
      };
      updateConversation(conversationId, (conversation) => ({
        ...conversation,
        messages: [...conversation.messages, failedMessage],
        updatedAt: failedMessage.createdAt
      }));
    } finally {
      setSending(false);
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  }

  async function openClaude(messageId: string, handoffId: string, prompt: string) {
    // Open synchronously from the button click so popup protection permits it.
    window.open("https://claude.ai/new", "_blank", "noopener,noreferrer");
    try {
      await navigator.clipboard.writeText(prompt);
      setNotice("Prompt nusxalandi. Claude’da uni o‘zingiz joylang.");
    } catch {
      setNotice("Promptni nusxalash imkoni bo‘lmadi. Matnni tanlab nusxalang.");
    }
    if (activeConversation) {
      updateConversation(activeConversation.id, (conversation) => ({
        ...conversation,
        messages: conversation.messages.map((message) =>
          message.id === messageId && message.handoff
            ? { ...message, handoff: { ...message.handoff, id: handoffId, status: "opened" } }
            : message
        )
      }));
    }
    window.setTimeout(() => setNotice(""), 5000);
  }

  function updateHandoffPrompt(messageId: string, prompt: string) {
    if (!activeConversation) return;
    updateConversation(activeConversation.id, (conversation) => ({
      ...conversation,
      messages: conversation.messages.map((message) =>
        message.id === messageId && message.handoff
          ? { ...message, handoff: { ...message.handoff, prompt } }
          : message
      )
    }));
  }

  function saveClaudeAnswer(message: ChatMessage) {
    if (!activeConversation || !message.handoff || !claudeAnswer.trim()) return;
    const answer = claudeAnswer.trim();
    const enteredTokens = Number(claudeTokens);
    const outputTokens = Number.isFinite(enteredTokens) && enteredTokens > 0 ? Math.round(enteredTokens) : estimateTokens(answer);
    const inputTokens = message.handoff.estimatedInputTokens || estimateTokens(message.handoff.prompt);
    const savedMessage: ChatMessage = {
      id: newId(),
      role: "assistant",
      content: answer,
      createdAt: new Date().toISOString(),
      route: {
        complexity: message.route?.complexity ?? "hard",
        model: "Claude Pro handoff",
        reason: "Claude javobi foydalanuvchi tomonidan qo‘lda qo‘shildi."
      }
    };
    updateConversation(activeConversation.id, (conversation) => ({
      ...conversation,
      updatedAt: savedMessage.createdAt,
      messages: [
        ...conversation.messages.map((item) =>
          item.id === message.id && item.handoff
            ? { ...item, handoff: { ...item.handoff, status: "completed" as const } }
            : item
        ),
        savedMessage
      ]
    }));
    const entry: UsageEntry = {
      id: newId(),
      createdAt: savedMessage.createdAt,
      provider: "claude-pro",
      model: "Claude Pro handoff",
      complexity: message.route?.complexity ?? "hard",
      inputTokens,
      outputTokens,
      cachedInputTokens: 0,
      costUSD: 0,
      estimated: !(Number.isFinite(enteredTokens) && enteredTokens > 0)
    };
    setData((current) => (current ? { ...current, usage: [entry, ...current.usage].slice(0, 2000) } : current));
    setActiveHandoffId("");
    setClaudeAnswer("");
    setClaudeTokens("");
  }

  const usage = data?.usage ?? [];
  const openAiCost = usage.filter((item) => item.provider === "openai").reduce((sum, item) => sum + item.costUSD, 0);
  const openAiTokens = usage.filter((item) => item.provider === "openai").reduce((sum, item) => sum + item.inputTokens + item.outputTokens, 0);
  const claudeTokensUsed = usage.filter((item) => item.provider === "claude-pro").reduce((sum, item) => sum + item.inputTokens + item.outputTokens, 0);
  const today = new Date().toDateString();
  const todayRequests = usage.filter((item) => new Date(item.createdAt).toDateString() === today).length;
  const modelCounts = usage.reduce<Record<string, number>>((counts, item) => {
    counts[item.model] = (counts[item.model] || 0) + 1;
    return counts;
  }, {});
  const complexityCounts = usage.reduce<Record<Complexity, number>>(
    (counts, item) => ({ ...counts, [item.complexity]: counts[item.complexity] + 1 }),
    { simple: 0, medium: 0, hard: 0 }
  );
  const complexityTotal = Object.values(complexityCounts).reduce((sum, count) => sum + count, 0);

  if (!data || !activeConversation) {
    return <main className="loading-screen"><span className="brand-mark">S</span><span>Router ishga tushmoqda…</span></main>;
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark">S</div>
          <div><strong>Smart Router</strong><span>versiya 3.0</span></div>
        </div>

        <button className="new-chat-button" onClick={startConversation} type="button">
          <span>＋</span> Yangi suhbat
        </button>

        <nav className="primary-nav" aria-label="Asosiy bo‘limlar">
          <button className={section === "chat" ? "nav-item active" : "nav-item"} onClick={() => setSection("chat")} type="button">
            <span className="nav-icon">▣</span> Chat
          </button>
          <button className={section === "stats" ? "nav-item active" : "nav-item"} onClick={() => setSection("stats")} type="button">
            <span className="nav-icon">▥</span> Statistika
          </button>
          <button className={section === "settings" ? "nav-item active" : "nav-item"} onClick={() => setSection("settings")} type="button">
            <span className="nav-icon">⚙</span> Sozlamalar
          </button>
        </nav>

        <div className="side-divider" />
        <div className="side-section-heading">
          <span>SO‘NGGI SUHBATLAR</span>
          <button title="Yangi suhbat" onClick={startConversation} type="button">＋</button>
        </div>
        <div className="conversation-list">
          {data.conversations.slice(0, 15).map((conversation) => (
            <button
              className={conversation.id === data.activeConversationId ? "conversation-item selected" : "conversation-item"}
              key={conversation.id}
              onClick={() => selectConversation(conversation.id)}
              type="button"
            >
              <span className="conversation-dot" />
              <span className="conversation-title">{conversation.title}</span>
            </button>
          ))}
        </div>

        <div className="sidebar-footer">
          <div className="privacy-indicator"><span className="privacy-dot" /> Ma’lumotlar qurilmada</div>
          <div className="profile-row">
            <div className="profile-avatar">J</div>
            <div><strong>Mahalliy profil</strong><span>Sinxronlash o‘chiq</span></div>
            <span className="profile-more">···</span>
          </div>
        </div>
      </aside>

      <section className="main-column">
        <header className="topbar">
          <div className="breadcrumbs">
            <span className="topbar-eyebrow">AQLLI YORDAMCHI</span>
            <h1>{section === "chat" ? activeConversation.title : section === "stats" ? "Foydalanish statistikasi" : "Sozlamalar"}</h1>
          </div>
          <div className="topbar-actions">
            <span className="connection-pill"><span /> Netlify AI Gateway</span>
            <button className="avatar-small" title="Mahalliy profil" type="button">J</button>
          </div>
        </header>

        {section === "chat" && (
          <div className="chat-workspace">
            <div className="chat-toolbar">
              <div>
                <span className="tiny-label">ROUTING REJIMI</span>
                <div className="mode-switch" role="group" aria-label="Routing rejimi">
                  {(["auto", "economy", "claude"] as RouterMode[]).map((mode) => (
                    <button
                      className={data.mode === mode ? "mode-button selected" : "mode-button"}
                      key={mode}
                      onClick={() => setData((current) => (current ? { ...current, mode } : current))}
                      type="button"
                    >
                      {mode === "auto" ? "✦ " : mode === "economy" ? "⌁ " : "◈ "}{modeLabels[mode]}
                    </button>
                  ))}
                </div>
              </div>
              <div className="router-status">
                <span className="status-glow" />
                <div><strong>Router faol</strong><span>Qoidalar + noaniq holatda nano</span></div>
              </div>
            </div>

            <div className="messages-scroll">
              {activeConversation.messages.length <= 1 ? (
                <div className="welcome-panel">
                  <div className="welcome-orbit"><span>✦</span></div>
                  <div className="welcome-kicker">SAVOLINGIZGA MOS MODEL</div>
                  <h2>Yaxshi savol — <span>to‘g‘ri model.</span></h2>
                  <p>Oddiy ishlar uchun GPT-5.4 mini, chuqur tahlil uchun GPT-5.5 yoki Claude Pro handoff.</p>
                  <div className="quick-prompts">
                    {quickPrompts.map((item) => (
                      <button key={item.title} onClick={() => { setDraft(item.prompt); inputRef.current?.focus(); }} type="button">
                        <span>{item.icon}</span>{item.title}<b>↗</b>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="message-list">
                  {activeConversation.messages.filter((message) => message.id !== "welcome").map((message) => (
                    <article className={message.role === "user" ? "message-row user-row" : "message-row assistant-row"} key={message.id}>
                      <div className={message.role === "user" ? "message-avatar user-avatar" : "message-avatar assistant-avatar"}>
                        {message.role === "user" ? "J" : "✦"}
                      </div>
                      <div className="message-content-wrap">
                        <div className="message-meta">
                          <strong>{message.role === "user" ? "Siz" : "Smart Router"}</strong>
                          <span>{formatDate(message.createdAt)}</span>
                        </div>
                        <div className={message.role === "user" ? "message-bubble user-bubble" : "message-bubble assistant-bubble"}>
                          <p className="message-text">{message.content}</p>
                          {message.route && (
                            <div className="route-meta">
                              <span className="route-chip"><span className={"complexity-dot " + message.route.complexity} />{complexityLabels[message.route.complexity]}</span>
                              <span className="route-model">{message.route.model}</span>
                              {message.route.fallback && <span className="fallback-chip">Zaxira model</span>}
                              {message.route.durationMs !== undefined && <span className="duration-chip">{(message.route.durationMs / 1000).toFixed(1)} s</span>}
                              <span className="route-reason">{message.route.reason}</span>
                            </div>
                          )}
                          {message.handoff && (
                            <div className="handoff-card">
                              <div className="handoff-heading">
                                <div className="claude-icon">C</div>
                                <div><strong>Claude Pro handoff</strong><span>Claude’da Opus 5.5’ni tanlang; prompt avtomatik yuborilmaydi</span></div>
                                <span className="handoff-token-estimate">≈ {message.handoff.estimatedInputTokens.toLocaleString()} token</span>
                              </div>
                              <label className="prompt-label" htmlFor={"prompt-" + message.id}>Tayyorlangan prompt · ko‘rib chiqing va tahrirlang</label>
                              <textarea
                                id={"prompt-" + message.id}
                                className="handoff-prompt"
                                value={message.handoff.prompt}
                                onChange={(event) => updateHandoffPrompt(message.id, event.target.value)}
                                rows={Math.min(12, Math.max(5, message.handoff.prompt.split("\n").length))}
                              />
                              <div className="handoff-actions">
                                <button className="button-primary small" onClick={() => void openClaude(message.id, message.handoff?.id || "", message.handoff?.prompt || "")} type="button">
                                  <span>↗</span> Nusxalash va Claude’ni ochish
                                </button>
                                {message.handoff.status === "completed" ? (
                                  <span className="saved-label">✓ Javob suhbatga qo‘shildi</span>
                                ) : (
                                  <button className="button-quiet" onClick={() => { setActiveHandoffId(activeHandoffId === message.id ? "" : message.id); setClaudeAnswer(""); }} type="button">
                                    Claude javobini qo‘shish
                                  </button>
                                )}
                              </div>
                              {activeHandoffId === message.id && (
                                <div className="claude-return-form">
                                  <label htmlFor={"claude-answer-" + message.id}>Claude’dan olgan javobni shu yerga qo‘ying</label>
                                  <textarea id={"claude-answer-" + message.id} value={claudeAnswer} onChange={(event) => setClaudeAnswer(event.target.value)} rows={5} placeholder="Javob matni..." />
                                  <div className="token-entry-row">
                                    <span>Claude tokenlari (ixtiyoriy, qo‘lda)</span>
                                    <input inputMode="numeric" value={claudeTokens} onChange={(event) => setClaudeTokens(event.target.value)} placeholder="taxmin qilinsin" />
                                  </div>
                                  <button className="button-primary small" disabled={!claudeAnswer.trim()} onClick={() => saveClaudeAnswer(message)} type="button">Javobni saqlash</button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                  {sending && (
                    <div className="typing-row">
                      <div className="message-avatar assistant-avatar">✦</div>
                      <div className="typing-bubble"><span /><span /><span /> Model tanlanmoqda va javob tayyorlanmoqda</div>
                    </div>
                  )}
                  <div ref={bottomRef} />
                </div>
              )}
            </div>

            <div className="composer-area">
              {error && <div className="inline-error"><span>!</span>{error}</div>}
              {notice && <div className="inline-notice">{notice}</div>}
              <form className="composer" onSubmit={(event) => void sendMessage(event)}>
                <textarea
                  ref={inputRef}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  placeholder="Savolingizni yozing…"
                  rows={2}
                  maxLength={6000}
                  aria-label="Savol matni"
                />
                <div className="composer-bottom">
                  <div className="composer-hint"><span>↵</span> yuborish <span className="hint-separator">·</span> Shift + ↵ yangi qator</div>
                  <div className="composer-right">
                    <span className="character-count">{draft.length.toLocaleString()} / 6 000</span>
                    <button className="send-button" disabled={!draft.trim() || sending} type="submit" aria-label="Yuborish">
                      {sending ? <span className="send-spinner" /> : <span>↑</span>}
                    </button>
                  </div>
                </div>
              </form>
              <p className="composer-disclaimer">Javoblar AI tomonidan yaratiladi. Muhim ma’lumotlarni tekshirib oling.</p>
            </div>
          </div>
        )}

        {section === "stats" && (
          <div className="content-page">
            <div className="page-intro">
              <span className="welcome-kicker">SIZNING FOYDALANISHINGIZ</span>
              <h2>Har bir token nazoratda.</h2>
              <p>Foydalanish ma’lumotlari faqat ushbu brauzerda saqlanadi.</p>
            </div>
            <div className="stats-grid">
              <div className="stat-card accent-card"><div className="stat-icon">＄</div><span>OpenAI API taxmini</span><strong>{formatMoney(openAiCost)}</strong><small>Netlify AI Gateway orqali</small></div>
              <div className="stat-card"><div className="stat-icon mint">◷</div><span>Bugungi so‘rovlar</span><strong>{todayRequests}</strong><small>Barcha modellar</small></div>
              <div className="stat-card"><div className="stat-icon lilac">◈</div><span>OpenAI tokenlari</span><strong>{openAiTokens.toLocaleString()}</strong><small>kirish + chiqish</small></div>
              <div className="stat-card"><div className="stat-icon amber">C</div><span>Claude Pro tokenlari</span><strong>{claudeTokensUsed.toLocaleString()}</strong><small>qo‘lda kiritilgan / taxmin</small></div>
            </div>
            <section className="panel-card model-breakdown">
              <div className="panel-heading"><div><h3>Model bo‘yicha</h3><p>So‘rovlar soni va taxminiy xarajat</p></div><span className="local-badge"><span /> Local storage</span></div>
              {Object.keys(modelCounts).length === 0 ? (
                <div className="empty-state"><span>▥</span><strong>Hozircha statistika yo‘q</strong><p>Birinchi xabaringizdan keyin foydalanish shu yerda ko‘rinadi.</p></div>
              ) : (
                <div className="model-table">
                  {Object.entries(modelCounts).sort((a, b) => b[1] - a[1]).map(([model, count]) => {
                    const matching = usage.filter((entry) => entry.model === model);
                    const cost = matching.reduce((sum, entry) => sum + entry.costUSD, 0);
                    const tokens = matching.reduce((sum, entry) => sum + entry.inputTokens + entry.outputTokens, 0);
                    return <div className="model-row" key={model}><div className="model-name"><span className={model.includes("Claude") ? "model-avatar claude-model" : "model-avatar openai-model"}>{model.includes("Claude") ? "C" : "✦"}</span><div><strong>{model}</strong><span>{count} ta so‘rov · {tokens.toLocaleString()} token</span></div></div><div className="model-cost">{model.includes("Claude") ? "Pro obuna" : formatMoney(cost)}</div></div>;
                  })}
                </div>
              )}
            </section>
            <div className="estimate-note"><span>ⓘ</span><p><strong>Xarajat taxminiy.</strong> OpenAI summasi javob tokenlari va sozlangan narxlardan hisoblanadi; Netlify Gateway hisob-kitobi farq qilishi mumkin. Claude Pro API xarajati hisoblanmaydi.</p></div>
          </div>
        )}

        {section === "settings" && (
          <div className="content-page settings-page">
            <div className="page-intro">
              <span className="welcome-kicker">MOSLASHTIRISH</span>
              <h2>Router sozlamalari.</h2>
              <p>Tanlovlar qurilmangizda saqlanadi.</p>
            </div>
            <section className="panel-card settings-card">
              <div className="panel-heading"><div><h3>Standart routing rejimi</h3><p>Har bir yangi xabar uchun model tanlash usuli</p></div></div>
              <div className="settings-modes">
                {([
                  ["auto", "Avto", "Oddiy → GPT-5.4 mini · o‘rta → GPT-5.5 · murakkab → Claude handoff"],
                  ["economy", "Tejamkor", "Barcha javoblar OpenAI orqali; murakkab savollar GPT-5.5 ga boradi"],
                  ["claude", "Claude Pro", "Prompt tayyorlanib, rasmiy Claude interfeysida qo‘lda davom etadi"]
                ] as [RouterMode, string, string][]).map(([mode, title, description]) => (
                  <button className={data.mode === mode ? "settings-mode selected" : "settings-mode"} key={mode} onClick={() => setData((current) => current ? { ...current, mode } : current)} type="button">
                    <span className="radio-mark">{data.mode === mode ? "●" : "○"}</span><span><strong>{title}</strong><small>{description}</small></span>
                  </button>
                ))}
              </div>
            </section>
            <section className="panel-card settings-card">
              <div className="panel-heading"><div><h3>Ma’lumotlaringiz</h3><p>Chatlar, sozlamalar va statistika brauzerda saqlanadi.</p></div></div>
              <div className="settings-action-row"><div><strong>Ma’lumotlarni eksport qilish</strong><span>Chatlar va statistikani JSON fayl sifatida saqlang.</span></div><button className="button-secondary" onClick={() => {
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = url;
                link.download = "smart-ai-router-data.json";
                link.click();
                URL.revokeObjectURL(url);
              }} type="button">Eksport</button></div>
              <div className="settings-action-row danger-row"><div><strong>Mahalliy ma’lumotlarni o‘chirish</strong><span>Barcha chatlar va statistika ushbu brauzerdan o‘chadi.</span></div><button className="button-danger" onClick={() => {
                if (!window.confirm("Barcha mahalliy chatlar va statistikani o‘chiraymi?")) return;
                window.localStorage.removeItem("smart-ai-router-3");
                setData(readAppData());
                setNotice("Mahalliy ma’lumotlar o‘chirildi.");
              }} type="button">Tozalash</button></div>
            </section>
            <section className="panel-card privacy-card"><div className="privacy-large-icon">◉</div><div><h3>Maxfiylik tamoyili</h3><p>Claude’ga prompt faqat siz “Claude’ni ochish” tugmasini bosib, rasmiy saytda qo‘lda joylaganingizda yuboriladi. OpenAI so‘rovlari esa server tomondan Netlify AI Gateway’ga boradi.</p></div></section>
          </div>
        )}
      </section>

      <aside className="inspector">
        <div className="inspector-head"><div><span className="tiny-label">BUGUN</span><h2>Umumiy ko‘rinish</h2></div><span className="calendar-icon">▦</span></div>
        <div className="inspector-spend">
          <div className="spend-heading"><span>OpenAI API</span><span className="spend-live"><i /> taxminiy</span></div>
          <strong>{formatMoney(openAiCost)}</strong>
          <div className="spend-track"><span style={{ width: openAiCost > 0 ? "42%" : "4%" }} /></div>
          <small>{openAiTokens.toLocaleString()} token · {todayRequests} so‘rov</small>
        </div>
        <div className="inspector-section">
          <div className="inspector-section-title"><h3>Routing balansi</h3><button onClick={() => setSection("stats")} type="button">Batafsil ↗</button></div>
          <div className="routing-bar"><span className="bar-simple" style={{ width: complexityTotal ? `${complexityCounts.simple / complexityTotal * 100}%` : "0%" }} /><span className="bar-medium" style={{ width: complexityTotal ? `${complexityCounts.medium / complexityTotal * 100}%` : "0%" }} /><span className="bar-hard" style={{ width: complexityTotal ? `${complexityCounts.hard / complexityTotal * 100}%` : "0%" }} /></div>
          <div className="routing-legend">
            <div><i className="simple-dot" /><span>Oddiy</span><strong>{complexityCounts.simple}</strong></div>
            <div><i className="medium-dot" /><span>O‘rta</span><strong>{complexityCounts.medium}</strong></div>
            <div><i className="hard-dot" /><span>Murakkab</span><strong>{complexityCounts.hard}</strong></div>
          </div>
        </div>
        <div className="inspector-section current-mode-card">
          <div className="inspector-section-title"><h3>Faol rejim</h3><span className="auto-tag">{modeLabels[data.mode]}</span></div>
          <div className="active-model"><div className="model-avatar openai-model">✦</div><div><strong>{data.mode === "claude" ? "Claude Pro handoff" : "GPT-5.4 mini + GPT-5.5"}</strong><span>{data.mode === "economy" ? "Faqat OpenAI modellari" : data.mode === "claude" ? "Rasmiy Claude sahifasi" : "Aqlli avtomatik tanlov"}</span></div></div>
        </div>
        <div className="inspector-section recent-usage">
          <div className="inspector-section-title"><h3>Oxirgi faollik</h3><button onClick={() => setSection("stats")} type="button">Hammasi ↗</button></div>
          {usage.length === 0 ? <div className="activity-empty">Hali faollik yo‘q</div> : usage.slice(0, 4).map((entry) => (
            <div className="activity-row" key={entry.id}>
              <span className={entry.provider === "claude-pro" ? "activity-icon claude-model" : "activity-icon openai-model"}>{entry.provider === "claude-pro" ? "C" : "✦"}</span>
              <div><strong>{entry.model}</strong><span>{formatDate(entry.createdAt)} · {entry.inputTokens + entry.outputTokens} token</span></div>
              <b>{entry.provider === "claude-pro" ? "Pro" : formatMoney(entry.costUSD)}</b>
            </div>
          ))}
        </div>
        <div className="gateway-note"><span>✦</span><p><strong>Netlify AI Gateway</strong><br />API kalitlari brauzerga chiqmaydi.</p><span className="secure-shield">▣</span></div>
        <div className="inspector-foot">TAXMINIY NARXLAR · YANGILAB TURING</div>
      </aside>
    </main>
  );
}
