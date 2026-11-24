import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimationControls } from "framer-motion";
import { ChatInput, EXAMPLE_SUGGESTIONS } from "./components/ChatInput";
import { ConversationOutline } from "./components/ConversationOutline";
import { HistorySidebar } from "./components/HistorySidebar";
import { MessageThread } from "./components/MessageThread";
import { useChatStream } from "./hooks/useChatStream";
import type { ConversationHistoryItem } from "./types/chat";

const AUTO_FOLLOW_BOTTOM_OFFSET = 140;
// 未选中任何历史会话时，输入草稿挂在虚拟 key "__new__" 上
const DRAFT_NEW_SESSION_KEY = "__new__";
// 与 styles.css 的移动端断点保持一致（@media (max-width: 760px)）
const MOBILE_MEDIA_QUERY = "(max-width: 760px)";

export default function App() {
    const [message, setMessage] = useState("");
    const [selectedEvidencePath, setSelectedEvidencePath] = useState<string | null>(null);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [lampSeal, setLampSeal] = useState(false);
    const composerControls = useAnimationControls();
    const [isNearBottom, setIsNearBottom] = useState(true);
    // 对话记录导航高亮的当前轮次：随滚动更新，点击导航项时手动指定
    const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
    // 对话侧栏显隐：顶栏图标开关，面板内 ✕ 只负责关闭
    const [outlineOpen, setOutlineOpen] = useState(true);
    const scrollRef = useRef<HTMLElement | null>(null);
    const shouldAutoFollowRef = useRef(true);
    // 点击对话侧栏跳转期间锁定高亮，不被滚动中间位置覆盖
    const jumpLockRef = useRef(false);
    const jumpUnlockTimerRef = useRef<number | null>(null);
    // 每个会话一份输入草稿：切走再回来，打了一半的问题不丢
    const draftsRef = useRef<Map<string, string>>(new Map());
    const {
        turns,
        status,
        isLoading,
        historyItems,
        activeHistoryId,
        restoreHistory,
        startNewSession,
        sendMessage,
        stopGeneration,
        deleteHistoryItem,
        renameHistoryItem,
    } = useChatStream();

    const activeSession =
        activeHistoryId !== null ? historyItems.find((item) => item.id === activeHistoryId) ?? null : null;

    const lastTurn = turns.length > 0 ? turns[turns.length - 1] : null;
    const lampState = isLoading ? "lamp-working" : lastTurn?.error ? "lamp-error" : "";
    // 灯是纯视觉元素（aria-hidden），这里用 live region 把状态变化播报给屏幕阅读器
    const lampAnnouncement = isLoading
        ? "Agent 正在工作"
        : lastTurn?.error
          ? "回答出错，灯已变红"
          : "";

    const allCitations = useMemo(() => turns.flatMap((turn) => turn.citations), [turns]);

    function isNearThreadBottom() {
        const element = scrollRef.current;

        if (!element) {
            return true;
        }

        return element.scrollHeight - element.scrollTop - element.clientHeight < AUTO_FOLLOW_BOTTOM_OFFSET;
    }

    // 对话侧栏高亮：取「离容器顶部最近」的轮次。
    // 点击跳转期间（jumpLockRef）不更新——滚动中间位置/夹底停点
    // 都可能让相邻轮次抢走高亮，锁定保证高亮稳定落在被点击的轮次上。
    function updateActiveTurn() {
        if (jumpLockRef.current) {
            return;
        }

        const container = scrollRef.current;

        if (!container) {
            return;
        }

        const nodes = container.querySelectorAll<HTMLElement>("[data-turn-id]");

        if (nodes.length === 0) {
            setActiveTurnId(null);
            return;
        }

        const containerTop = container.getBoundingClientRect().top;
        let current = nodes[0].dataset.turnId ?? null;
        let bestDistance = Math.abs(nodes[0].getBoundingClientRect().top - containerTop);

        for (const node of nodes) {
            const distance = Math.abs(node.getBoundingClientRect().top - containerTop);

            if (distance < bestDistance) {
                bestDistance = distance;
                current = node.dataset.turnId ?? current;
            }
        }

        setActiveTurnId(current);
    }

    function handleSelectTurn(turnId: string) {
        const container = scrollRef.current;
        const target = document.getElementById(`turn-${turnId}`);

        if (!container || !target) {
            return;
        }

        // 手动跳转后暂停自动跟随：避免后续任何「跟到底部」的逻辑把视图拽回去
        shouldAutoFollowRef.current = false;

        // 锁定高亮到被点击项：平滑滚动结束（约 500ms）后再恢复随滚动更新
        jumpLockRef.current = true;

        if (jumpUnlockTimerRef.current !== null) {
            window.clearTimeout(jumpUnlockTimerRef.current);
        }

        jumpUnlockTimerRef.current = window.setTimeout(() => {
            jumpLockRef.current = false;
            jumpUnlockTimerRef.current = null;
        }, 800);

        // 显式计算目标位置再滚动（与 .turn 的 scroll-margin-top 同步留 20px）
        const targetTop =
            target.getBoundingClientRect().top -
            container.getBoundingClientRect().top +
            container.scrollTop -
            20;

        container.scrollTo({ top: Math.max(targetTop, 0), behavior: "smooth" });
        setActiveTurnId(turnId);
    }

    function scrollToThreadBottom() {
        const element = scrollRef.current;

        if (element) {
            element.scrollTo({ top: element.scrollHeight });
        }
    }

    useEffect(() => {
        const element = scrollRef.current;

        if (!element) {
            return;
        }

        const handleScroll = () => {
            const near = isNearThreadBottom();
            setIsNearBottom(near);
            shouldAutoFollowRef.current = near;
            updateActiveTurn();
        };

        element.addEventListener("scroll", handleScroll, { passive: true });

        return () => {
            element.removeEventListener("scroll", handleScroll);
        };
    }, []);

    // 切换会话 / 新轮次加入时同步一次导航高亮（内容不足一屏时不会触发 scroll 事件）
    useEffect(() => {
        const frameId = window.requestAnimationFrame(updateActiveTurn);

        return () => {
            window.cancelAnimationFrame(frameId);
        };
    }, [turns]);

    useEffect(() => {
        if (!historyOpen) {
            return;
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setHistoryOpen(false);
            }
        };

        window.addEventListener("keydown", handleKeyDown);

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [historyOpen]);

    useEffect(() => {
        if (!selectedEvidencePath) {
            return;
        }

        const stillExists = allCitations.some((citation) => citation.file_path === selectedEvidencePath);

        if (!stillExists) {
            setSelectedEvidencePath(null);
        }
    }, [allCitations, selectedEvidencePath]);

    // 内容变化时同步跟随到底部：useLayoutEffect 在浏览器绘制前执行，
    // 避免出现「先绘制长出来的内容、下一帧再滚动」的抖动（工具步骤快速追加时尤其明显）
    useLayoutEffect(() => {
        const element = scrollRef.current;

        if (!element || !shouldAutoFollowRef.current) {
            return;
        }

        element.scrollTop = element.scrollHeight;
    }, [turns]);

    // 视口/布局尺寸变化（非内容变化）时异步跟随一次
    useEffect(() => {
        const element = scrollRef.current;

        if (!element || typeof ResizeObserver === "undefined") {
            return;
        }

        let frameId = 0;

        const resizeObserver = new ResizeObserver(() => {
            if (!shouldAutoFollowRef.current) {
                return;
            }

            cancelAnimationFrame(frameId);
            frameId = window.requestAnimationFrame(() => {
                element.scrollTop = element.scrollHeight;
            });
        });

        resizeObserver.observe(element);

        return () => {
            cancelAnimationFrame(frameId);
            resizeObserver.disconnect();
        };
    }, []);

    function currentDraftKey() {
        return activeHistoryId ?? DRAFT_NEW_SESSION_KEY;
    }

    function switchDraftTo(nextKey: string) {
        draftsRef.current.set(currentDraftKey(), message);
        setMessage(draftsRef.current.get(nextKey) ?? "");
    }

    async function handleSend() {
        setSelectedEvidencePath(null);
        // 落笔回弹：发送瞬间输入栏轻微下沉再弹回，一点「落笔」的手感
        void composerControls.start({
            y: [0, 2.5, 0],
            transition: { duration: 0.32, times: [0, 0.4, 1], ease: "easeOut" },
        });
        // sendMessage 过程中 activeHistoryId 会切换到新会话，先记住草稿所属 key
        const draftKey = currentDraftKey();
        await sendMessage(message);
        draftsRef.current.delete(draftKey);
        setMessage("");
        shouldAutoFollowRef.current = true;
        window.requestAnimationFrame(scrollToThreadBottom);
    }

    // 失败轮次的重试：直接复用该轮的问题重新发送
    async function handleRetryTurn(question: string) {
        if (isLoading) {
            return;
        }

        setSelectedEvidencePath(null);
        shouldAutoFollowRef.current = true;
        window.requestAnimationFrame(scrollToThreadBottom);
        await sendMessage(question);
    }

    function handleSelectEvidence(filePath: string) {
        setSelectedEvidencePath((current) => (current === filePath ? null : filePath));
    }

    async function handleSelectHistory(item: ConversationHistoryItem) {
        setSelectedEvidencePath(null);
        switchDraftTo(item.id);
        await restoreHistory(item);
        window.requestAnimationFrame(scrollToThreadBottom);

        if (window.matchMedia(MOBILE_MEDIA_QUERY).matches) {
            setHistoryOpen(false);
        }
    }

    function handleStartNewSession() {
        setSelectedEvidencePath(null);
        switchDraftTo(DRAFT_NEW_SESSION_KEY);
        startNewSession();
    }

    return (
        <div className="app-shell">
            <span aria-live="polite" className="sr-only">
                {lampAnnouncement}
            </span>
            <header className="top-bar">
                {/* 灯是这页的精神图腾：hover 歪一歪，双击盖一枚「霁」字印章 */}
                <motion.span
                    className={["lamp", lampState].filter(Boolean).join(" ")}
                    aria-hidden="true"
                    style={{ cursor: "pointer" }}
                    whileHover={{ scale: 1.15, rotate: -8 }}
                    transition={{ type: "spring", stiffness: 400, damping: 15 }}
                    onDoubleClick={() => setLampSeal(true)}
                />
                <AnimatePresence>
                    {lampSeal ? (
                        <motion.span
                            className="lamp-seal"
                            initial={{ opacity: 0, scale: 1.5, rotate: -22 }}
                            animate={{ opacity: 1, scale: 1, rotate: -12 }}
                            exit={{ opacity: 0, transition: { duration: 0.5 } }}
                            transition={{ type: "spring", stiffness: 480, damping: 20 }}
                            onAnimationComplete={() => {
                                window.setTimeout(() => setLampSeal(false), 1600);
                            }}
                        >
                            霁
                        </motion.span>
                    ) : null}
                </AnimatePresence>
                <div className="top-actions">
                    <button className="ghost-btn" type="button" onClick={handleStartNewSession}>
                        <svg
                            width="15"
                            height="15"
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            aria-hidden="true"
                        >
                            <path d="M8 3.2v9.6M3.2 8h9.6" />
                        </svg>
                        新建会话
                    </button>
                    <button className="ghost-btn" type="button" onClick={() => setHistoryOpen(true)}>
                        <svg
                            width="15"
                            height="15"
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <circle cx="8" cy="8" r="5.6" />
                            <path d="M8 5V8l2.1 1.5" />
                        </svg>
                        最近会话
                        <span className="history-toggle-count">{historyItems.length}</span>
                    </button>
                </div>
                <div className="top-brand">
                    {/* 对话侧栏开关：仅当当前会话有两轮以上时出现 */}
                    {turns.length >= 2 ? (
                        <button
                            type="button"
                            className="top-icon-btn"
                            title={outlineOpen ? "收起对话栏" : "打开对话栏"}
                            aria-label={outlineOpen ? "收起对话栏" : "打开对话栏"}
                            aria-pressed={outlineOpen}
                            onClick={() => setOutlineOpen((value) => !value)}
                        >
                            <svg
                                width="16"
                                height="16"
                                viewBox="0 0 16 16"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <path d="M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v5a1.5 1.5 0 0 1-1.5 1.5H8.2L5 13.4v-2.9h-1A1.5 1.5 0 0 1 2.5 9z" />
                            </svg>
                            对话栏
                        </button>
                    ) : null}
                </div>
            </header>

            <main className="thread-scroll" ref={scrollRef}>
                {/* key 换绑会话时整体重挂载，触发 session-swap-in 动画（见 styles.css） */}
                <div className="session-view" key={activeHistoryId ?? DRAFT_NEW_SESSION_KEY}>
                    {turns.length === 0 ? (
                        <div className="welcome">
                            <h1>今晚，从哪一段代码读起？</h1>
                            <p className="welcome-subtitle">
                                Agent 会自己去读文件、执行检索，把每一步与每一处出处都摆在灯下——回答不是没有根据的一句话。
                            </p>
                            <div className="suggestion-grid">
                                {EXAMPLE_SUGGESTIONS.map((example) => (
                                    <button
                                        key={example.title}
                                        className="quick-item"
                                        type="button"
                                        onClick={() => setMessage(example.prompt)}
                                    >
                                        <strong>{example.title}</strong>
                                        <span>{example.description}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <MessageThread
                            turns={turns}
                            selectedEvidencePath={selectedEvidencePath}
                            onSelectEvidence={handleSelectEvidence}
                            onRetryTurn={(question) => {
                                void handleRetryTurn(question);
                            }}
                        />
                    )}
                </div>
            </main>

            {/* 对话记录侧栏：悬浮在右侧留白上，不占布局位，阅读栏保持窗口居中 */}
            <ConversationOutline
                turns={turns}
                activeTurnId={activeTurnId}
                open={outlineOpen}
                onClose={() => setOutlineOpen(false)}
                onSelectTurn={handleSelectTurn}
            />

            <motion.footer className="composer-bar" animate={composerControls}>
                <ChatInput
                    value={message}
                    onChange={setMessage}
                    onSend={() => {
                        void handleSend();
                    }}
                    onStop={stopGeneration}
                    isLoading={isLoading}
                    status={status}
                    activeSession={activeSession}
                />
                {/* 挂在 composer 内，按钮贴着输入区上缘，随输入区高度自适应（见 .jump-latest-btn） */}
                {!isNearBottom ? (
                    <button className="jump-latest-btn" type="button" onClick={scrollToThreadBottom}>
                        回到最新 ↓
                    </button>
                ) : null}
            </motion.footer>

            <HistorySidebar
                items={historyItems}
                activeHistoryId={activeHistoryId}
                disabled={isLoading}
                isOpen={historyOpen}
                onSelectHistory={(item) => {
                    void handleSelectHistory(item);
                }}
                onClose={() => setHistoryOpen(false)}
                onDeleteHistory={(sessionId) => {
                    void deleteHistoryItem(sessionId);
                }}
                onRenameHistory={(sessionId, title) => {
                    void renameHistoryItem(sessionId, title);
                }}
            />
        </div>
    );
}
