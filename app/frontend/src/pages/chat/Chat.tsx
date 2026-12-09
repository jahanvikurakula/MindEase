/**
 * Chat page – MindEase conversational interface connected to the local Flask + Ollama backend.
 * Includes persistent Chat History sidebar, polished Mode Selector popover, and subtle panel glassmorphism.
 */
import { useRef, useState, useEffect, useCallback } from "react";
import { Helmet } from "react-helmet-async";
import DOMPurify from "dompurify";
import styles from "./Chat.module.css";

import {
    chatApi,
    conversationsApi,
    ConversationSummary,
    LocalChatResponse,
    PersonalityMode,
    ResponseMessage
} from "../../api/mindease-api";
import { CrisisAlert } from "../../components/CrisisAlert/CrisisAlert";
import { QuickActions, QuickAction } from "../../components/QuickActions/QuickActions";
import { BreathingExercise } from "../../components/BreathingExercise/BreathingExercise";
import { useAppData } from "../../context/AppDataContext";

// ── Types ──────────────────────────────────────────────────────────────────
type ConversationTurn = [user: string, response: LocalChatResponse];

const PERSONALITY_MODES: { value: PersonalityMode; label: string; desc: string }[] = [
    { value: "friend", label: "Friend", desc: "Warm, casual support & honest everyday conversation" },
    { value: "student", label: "Student", desc: "Exams, study plans, assignments & academic stress" },
    { value: "professional", label: "Professional", desc: "Career growth, workplace clarity & logical advice" },
    { value: "companion", label: "Companion", desc: "Calm check-ins, hobbies, goals & reflection" },
    { value: "parent", label: "Parent Guidance", desc: "Mature, balanced life advice & steady perspective" }
];

const WELCOME =
    "Hi, I'm MindEase 🌿 I'm here to listen, support, and guide you through difficult moments. **How are you feeling today?**";

const renderText = (text: string) => {
    const escaped = text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    const formatted = escaped
        .replace(/^#{1,3}\s+(.*)$/gm, "<strong>$1</strong>")
        .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
        .replace(/\*(.*?)\*/g, "<em>$1</em>")
        .replace(/\n/g, "<br/>");
    const cleanHtml = DOMPurify.sanitize(formatted, { ALLOWED_TAGS: ["strong", "em", "br"] });
    return <span dangerouslySetInnerHTML={{ __html: cleanHtml }} />;
};

function makeConvId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return "c_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function formatConvDate(ts: number): string {
    const d = new Date(ts);
    return d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
    });
}

const Chat = () => {
    // ── Chat state ──────────────────────────────────────────────────────────
    const [answers, setAnswers] = useState<ConversationTurn[]>([]);
    const [mode, setMode] = useState<PersonalityMode>("friend");
    const [activeConvId, setActiveConvId] = useState<string>(() => makeConvId());
    const [isSavedConv, setIsSavedConv] = useState(false);

    // ── History sidebar state ───────────────────────────────────────────────
    const [conversations, setConversations] = useState<ConversationSummary[]>([]);
    const [historyLoading, setHistoryLoading] = useState(true);
    const [historyError, setHistoryError] = useState<string | null>(null);
    const [showHistory, setShowHistory] = useState(() =>
        typeof window !== "undefined" ? window.innerWidth >= 1024 : true
    );
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [renameDraft, setRenameDraft] = useState("");

    // ── Mode popover & UI state ─────────────────────────────────────────────
    const [modeOpen, setModeOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [inputValue, setInputValue] = useState("");
    const [crisisDetected, setCrisisDetected] = useState(false);
    const [crisisDismissed, setCrisisDismissed] = useState(false);
    const [showBreathing, setShowBreathing] = useState(false);

    const lastQuestionRef = useRef("");
    const chatEndRef = useRef<HTMLDivElement | null>(null);
    const abortControllerRef = useRef<AbortController | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const modeWrapRef = useRef<HTMLDivElement | null>(null);
    const { recordSession } = useAppData();

    useEffect(() => {
        recordSession();
    }, [recordSession]);

    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [isLoading, answers]);

    // Close mode dropdown on outside click or Escape
    useEffect(() => {
        if (!modeOpen) return;
        const onClick = (e: MouseEvent) => {
            if (modeWrapRef.current && !modeWrapRef.current.contains(e.target as Node)) {
                setModeOpen(false);
            }
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setModeOpen(false);
        };
        document.addEventListener("mousedown", onClick);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onClick);
            document.removeEventListener("keydown", onKey);
        };
    }, [modeOpen]);

    // Load saved conversations from SQLite
    const loadConversations = useCallback(async () => {
        try {
            setHistoryError(null);
            const list = await conversationsApi.list();
            setConversations(list);
        } catch (err: any) {
            setHistoryError(err?.message || "Could not load chat history.");
        } finally {
            setHistoryLoading(false);
        }
    }, []);

    useEffect(() => {
        loadConversations();
    }, [loadConversations]);

    // Auto-resize textarea
    const autoResize = useCallback(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = Math.min(el.scrollHeight, 150) + "px";
    }, []);

    useEffect(() => {
        autoResize();
    }, [inputValue, autoResize]);

    // ── Conversation management ─────────────────────────────────────────────
    const startNewChat = () => {
        abortControllerRef.current?.abort();
        setAnswers([]);
        setActiveConvId(makeConvId());
        setIsSavedConv(false);
        setIsLoading(false);
        setError(null);
        setCrisisDetected(false);
        setCrisisDismissed(false);
        lastQuestionRef.current = "";
        if (window.innerWidth < 1024) setShowHistory(false);
    };

    const openConversation = async (convId: string) => {
        if (isLoading) return;
        try {
            setError(null);
            const detail = await conversationsApi.get(convId);
            const turns: ConversationTurn[] = [];
            let pendingUser: string | null = null;
            for (const msg of detail.messages) {
                if (msg.role === "user") {
                    pendingUser = msg.content;
                } else if (msg.role === "assistant" && pendingUser !== null) {
                    turns.push([
                        pendingUser,
                        { reply: msg.content, mode: msg.mode, language: msg.language }
                    ]);
                    pendingUser = null;
                }
            }
            setActiveConvId(detail.id);
            setIsSavedConv(true);
            setMode(detail.mode || "friend");
            setAnswers(turns);
            setCrisisDetected(false);
            if (window.innerWidth < 1024) setShowHistory(false);
        } catch (err: any) {
            setError(err?.message || "Failed to load conversation.");
        }
    };

    const handleModeSelect = (nextMode: PersonalityMode) => {
        setMode(nextMode);
        setModeOpen(false);
        if (isSavedConv) {
            conversationsApi
                .update(activeConvId, { mode: nextMode })
                .then(updated => {
                    setConversations(prev =>
                        prev.map(c => (c.id === updated.id ? { ...c, mode: updated.mode } : c))
                    );
                })
                .catch(() => {});
        }
    };

    const handleRenameSubmit = async (convId: string) => {
        const trimmed = renameDraft.trim();
        setRenamingId(null);
        if (!trimmed) return;
        try {
            const updated = await conversationsApi.update(convId, { title: trimmed });
            setConversations(prev =>
                prev.map(c => (c.id === convId ? { ...c, title: updated.title } : c))
            );
        } catch (err: any) {
            setHistoryError(err?.message || "Could not rename conversation.");
        }
    };

    const handleDeleteConversation = async (convId: string, e: React.MouseEvent) => {
        e.stopPropagation();
        try {
            await conversationsApi.remove(convId);
            setConversations(prev => prev.filter(c => c.id !== convId));
            if (convId === activeConvId) {
                startNewChat();
            }
        } catch (err: any) {
            setHistoryError(err?.message || "Could not delete conversation.");
        }
    };

    const handleDeleteAll = async () => {
        if (!window.confirm("Delete all saved conversations? This cannot be undone.")) return;
        try {
            await conversationsApi.clearAll();
            setConversations([]);
            startNewChat();
        } catch (err: any) {
            setHistoryError(err?.message || "Could not clear chat history.");
        }
    };

    // ── API request ─────────────────────────────────────────────────────────
    const sendMessage = async (question: string) => {
        const trimmed = question.trim();
        if (!trimmed || isLoading) return;

        const ctrl = new AbortController();
        abortControllerRef.current = ctrl;
        lastQuestionRef.current = trimmed;
        setError(null);
        setIsLoading(true);
        setInputValue("");

        const history: ResponseMessage[] = answers.flatMap(([u, r]) => [
            { role: "user", content: u },
            { role: "assistant", content: r.reply }
        ]);

        try {
            const parsed = await chatApi(
                { message: trimmed, mode, history, conversation_id: activeConvId },
                ctrl.signal
            );
            setAnswers(prev => [...prev, [trimmed, parsed]]);
            setIsSavedConv(true);
            loadConversations();
        } catch (e: any) {
            if (!(e instanceof DOMException && e.name === "AbortError")) {
                setError(e.message || "Unable to reach MindEase AI backend.");
            }
        } finally {
            setIsLoading(false);
            abortControllerRef.current = null;
        }
    };

    const stopRequest = () => abortControllerRef.current?.abort();

    const handleQuickAction = (action: QuickAction) => {
        if (action.action === "breathe") {
            setShowBreathing(true);
            return;
        }
        if (action.prompt) {
            sendMessage(action.prompt);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            sendMessage(inputValue);
        }
    };

    const activeModeMeta = PERSONALITY_MODES.find(m => m.value === mode) || PERSONALITY_MODES[0];

    return (
        <>
            <Helmet>
                <title>Chat – MindEase</title>
                <meta name="description" content="Talk to your MindEase AI companion for mental health support and guidance." />
            </Helmet>

            {showBreathing && <BreathingExercise onClose={() => setShowBreathing(false)} />}

            <div className={styles.chatShell}>
                {/* ── Chat History Sidebar ── */}
                {showHistory && (
                    <div
                        className={styles.historyBackdrop}
                        onClick={() => setShowHistory(false)}
                        aria-hidden="true"
                    />
                )}
                <aside
                    className={`${styles.historyPanel} ${showHistory ? styles.historyPanelOpen : styles.historyPanelClosed}`}
                    aria-label="Chat history"
                >
                    <div className={styles.historyHeader}>
                        <button className={`btn btn-primary btn-sm ${styles.newChatBtn}`} onClick={startNewChat} id="new-chat-btn">
                            + New Chat
                        </button>
                        <button
                            className={styles.historyCloseBtn}
                            onClick={() => setShowHistory(false)}
                            aria-label="Close chat history"
                        >
                            ✕
                        </button>
                    </div>

                    <div className={styles.historyList}>
                        {historyLoading ? (
                            <p className={styles.historyEmpty}>Loading chats...</p>
                        ) : historyError ? (
                            <p className={styles.historyEmpty}>{historyError}</p>
                        ) : conversations.length === 0 ? (
                            <p className={styles.historyEmpty}>No saved conversations yet. Start chatting below!</p>
                        ) : (
                            conversations.map(conv => {
                                const isActive = conv.id === activeConvId && isSavedConv;
                                return (
                                    <div
                                        key={conv.id}
                                        className={`${styles.historyItem} ${isActive ? styles.historyItemActive : ""}`}
                                        onClick={() => renamingId !== conv.id && openConversation(conv.id)}
                                        role="button"
                                        tabIndex={0}
                                        onKeyDown={e => {
                                            if (e.key === "Enter" && renamingId !== conv.id) openConversation(conv.id);
                                        }}
                                    >
                                        {renamingId === conv.id ? (
                                            <input
                                                className={styles.renameInput}
                                                value={renameDraft}
                                                autoFocus
                                                onClick={e => e.stopPropagation()}
                                                onChange={e => setRenameDraft(e.target.value)}
                                                onBlur={() => handleRenameSubmit(conv.id)}
                                                onKeyDown={e => {
                                                    if (e.key === "Enter") handleRenameSubmit(conv.id);
                                                    if (e.key === "Escape") setRenamingId(null);
                                                }}
                                                aria-label="Rename conversation"
                                            />
                                        ) : (
                                            <>
                                                <div className={styles.historyTitle}>{conv.title}</div>
                                                <div className={styles.historyMeta}>
                                                    <span className={styles.historyMode}>{conv.mode}</span>
                                                    <span>{formatConvDate(conv.updated_at)}</span>
                                                </div>
                                                <div className={styles.historyItemActions}>
                                                    <button
                                                        type="button"
                                                        className={styles.historyActionBtn}
                                                        title="Rename"
                                                        aria-label="Rename conversation"
                                                        onClick={e => {
                                                            e.stopPropagation();
                                                            setRenamingId(conv.id);
                                                            setRenameDraft(conv.title);
                                                        }}
                                                    >
                                                        ✎
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={styles.historyActionBtn}
                                                        title="Delete"
                                                        aria-label="Delete conversation"
                                                        onClick={e => handleDeleteConversation(conv.id, e)}
                                                    >
                                                        ✕
                                                    </button>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {conversations.length > 0 && (
                        <div className={styles.historyFooter}>
                            <button
                                type="button"
                                className={`btn btn-ghost btn-sm ${styles.deleteAllBtn}`}
                                onClick={handleDeleteAll}
                                id="delete-all-chats-btn"
                            >
                                Delete All Chats
                            </button>
                        </div>
                    )}
                </aside>

                {/* ── Main Chat Conversation Panel (Subtle Glassmorphism) ── */}
                <div className={styles.chatPage}>
                    {/* ── Header ── */}
                    <div className={styles.chatHeader}>
                        <div className={styles.chatHeaderLeft}>
                            <button
                                type="button"
                                className={styles.historyToggleBtn}
                                onClick={() => setShowHistory(prev => !prev)}
                                aria-label="Toggle chat history"
                                title="Chat History"
                                id="toggle-history-btn"
                            >
                                ☰
                            </button>
                            <div className={styles.botAvatar}>🌿</div>
                            <div>
                                <h1 className={styles.chatTitle}>MindEase</h1>
                                <span className={styles.chatStatus}>
                                    <span className={styles.statusDot} />
                                    Here for you
                                </span>
                            </div>
                        </div>

                        <div className={styles.chatHeaderActions}>
                            {/* Polished Personality Mode Popover */}
                            <div className={styles.modeSelectorWrap} ref={modeWrapRef}>
                                <button
                                    type="button"
                                    className={`${styles.modeTrigger} ${modeOpen ? styles.modeTriggerOpen : ""}`}
                                    onClick={() => setModeOpen(prev => !prev)}
                                    disabled={isLoading}
                                    aria-haspopup="listbox"
                                    aria-expanded={modeOpen}
                                    id="personality-mode-select"
                                >
                                    <span className={styles.modeTriggerLabel}>{activeModeMeta.label}</span>
                                    <span className={`${styles.modeChevron} ${modeOpen ? styles.modeChevronOpen : ""}`}>▾</span>
                                </button>

                                {modeOpen && (
                                    <div className={styles.modePopover} role="listbox" aria-label="Select chatbot personality">
                                        {PERSONALITY_MODES.map(m => {
                                            const selected = m.value === mode;
                                            return (
                                                <button
                                                    key={m.value}
                                                    type="button"
                                                    role="option"
                                                    aria-selected={selected}
                                                    className={`${styles.modeOption} ${selected ? styles.modeOptionActive : ""}`}
                                                    onClick={() => handleModeSelect(m.value)}
                                                    id={`mode-option-${m.value}`}
                                                >
                                                    <div className={styles.modeOptionTop}>
                                                        <span className={styles.modeOptionName}>{m.label}</span>
                                                        {selected && <span className={styles.modeOptionCheck}>✓</span>}
                                                    </div>
                                                    <span className={styles.modeOptionDesc}>{m.desc}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {(answers.length > 0 || isLoading) && (
                                <button className="btn btn-ghost btn-sm" onClick={startNewChat} id="clear-chat-btn">
                                    New Chat
                                </button>
                            )}
                        </div>
                    </div>

                    {/* ── Crisis Alert ── */}
                    {crisisDetected && !crisisDismissed && (
                        <div className={styles.crisisWrapper}>
                            <CrisisAlert onDismiss={() => setCrisisDismissed(true)} />
                        </div>
                    )}

                    {/* ── Chat messages ── */}
                    <div className={styles.messageStream}>
                        {answers.length === 0 && !isLoading && !error && (
                            <div className={`${styles.welcome} fade-in`}>
                                <div className={styles.welcomeAvatar}>🌿</div>
                                <div className={`${styles.welcomeMessage} glass-card`}>
                                    {renderText(WELCOME)}
                                </div>
                                <QuickActions onActionClick={handleQuickAction} />
                            </div>
                        )}

                        {answers.map(([userMsg, aiResp], idx) => (
                            <div key={idx} className={`${styles.messagePair} fade-in`}>
                                <div className={styles.userMessage}>
                                    <div className={styles.userBubble}>{userMsg}</div>
                                    <div className={styles.userAvatar}>👤</div>
                                </div>
                                <div className={styles.aiMessage}>
                                    <div className={styles.aiAvatar}>🌿</div>
                                    <div className={`${styles.aiBubble} glass-card`}>
                                        {renderText(aiResp.reply)}
                                    </div>
                                </div>
                            </div>
                        ))}

                        {isLoading && (
                            <div className={`${styles.messagePair} fade-in`}>
                                {lastQuestionRef.current && (
                                    <div className={styles.userMessage}>
                                        <div className={styles.userBubble}>{lastQuestionRef.current}</div>
                                        <div className={styles.userAvatar}>👤</div>
                                    </div>
                                )}
                                <div className={styles.aiMessage}>
                                    <div className={styles.aiAvatar}>🌿</div>
                                    <div className={`${styles.aiBubble} ${styles.loadingBubble} glass-card`}>
                                        <div className="loading-dots"><span /><span /><span /></div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {error && (
                            <div className={`${styles.errorMsg} fade-in`}>
                                <span>⚠️ {error}</span>
                                <button className="btn btn-ghost btn-sm" onClick={() => sendMessage(lastQuestionRef.current)}>
                                    Retry
                                </button>
                            </div>
                        )}

                        <div ref={chatEndRef} />
                    </div>

                    {/* ── Input area ── */}
                    <div className={styles.inputArea}>
                        {answers.length > 0 && (
                            <div className={styles.quickActionsCompact}>
                                <QuickActions onActionClick={handleQuickAction} />
                            </div>
                        )}

                        <div className={styles.inputRow}>
                            <div className={styles.inputWrapper}>
                                <textarea
                                    ref={textareaRef}
                                    className={styles.textInput}
                                    value={inputValue}
                                    onChange={e => setInputValue(e.target.value)}
                                    onKeyDown={handleKeyDown}
                                    placeholder="Share what's on your mind... (Enter to send, Shift+Enter for new line)"
                                    disabled={isLoading}
                                    rows={1}
                                    id="chat-input"
                                    aria-label="Chat message input"
                                />
                            </div>
                            {isLoading ? (
                                <button className={`${styles.sendBtn} ${styles.stopBtn}`} onClick={stopRequest} aria-label="Stop response" id="stop-btn">
                                    ⏹
                                </button>
                            ) : (
                                <button
                                    className={styles.sendBtn}
                                    onClick={() => sendMessage(inputValue)}
                                    disabled={!inputValue.trim() || isLoading}
                                    aria-label="Send message"
                                    id="send-btn"
                                >
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                                        <path d="M22 2L11 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                        <path d="M22 2L15 22L11 13L2 9L22 2Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                    </svg>
                                </button>
                            )}
                        </div>

                        <p className={styles.disclaimer}>
                            ⚠️ MindEase is not a substitute for professional mental health care. If you're in crisis, call <strong>988</strong>.
                        </p>
                    </div>
                </div>
            </div>
        </>
    );
};

export default Chat;
