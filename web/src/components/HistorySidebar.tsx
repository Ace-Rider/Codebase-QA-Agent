import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { fetchConversationDetail } from "../services/chat";
import type { ConversationHistoryItem } from "../types/chat";
import { downloadConversationMarkdown } from "../utils/exportMarkdown";

type HistorySidebarProps = {
    items: ConversationHistoryItem[];
    activeHistoryId: string | null;
    disabled: boolean;
    isOpen: boolean;
    onSelectHistory: (item: ConversationHistoryItem) => void;
    onClose: () => void;
    onDeleteHistory: (sessionId: string) => void;
    onRenameHistory: (sessionId: string, title: string) => void;
};

function formatHistoryTime(isoString: string) {
    const date = new Date(isoString);

    if (Number.isNaN(date.getTime())) {
        return "";
    }

    return new Intl.DateTimeFormat("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    }).format(date);
}

function buildHistoryPreview(item: ConversationHistoryItem) {
    const compactMessage = item.message.trim().replace(/\s+/g, " ");

    if (!compactMessage) {
        return "这条会话还没有可展示的提问内容。";
    }

    return compactMessage;
}

function RenameInput({
    initialTitle,
    onCommit,
    onCancel,
}: {
    initialTitle: string;
    onCommit: (title: string) => void;
    onCancel: () => void;
}) {
    const [title, setTitle] = useState(initialTitle);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
    }, []);

    function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        event.stopPropagation();

        if (event.key === "Enter") {
            event.preventDefault();
            commit();
        } else if (event.key === "Escape") {
            event.preventDefault();
            onCancel();
        }
    }

    function commit() {
        const trimmed = title.trim();
        if (trimmed && trimmed !== initialTitle) onCommit(trimmed);
        else onCancel();
    }

    return (
        <input
            ref={inputRef}
            className="history-rename-input"
            value={title}
            maxLength={60}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={commit}
            onClick={(event) => event.stopPropagation()}
        />
    );
}

export function HistorySidebar({
    items,
    activeHistoryId,
    disabled,
    isOpen,
    onSelectHistory,
    onClose,
    onDeleteHistory,
    onRenameHistory,
}: HistorySidebarProps) {
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [searchText, setSearchText] = useState("");
    const [exportingId, setExportingId] = useState<string | null>(null);

    useEffect(() => {
        if (!isOpen) {
            setRenamingId(null);
        }
    }, [isOpen]);

    const normalizedQuery = searchText.trim().toLowerCase();
    const visibleItems = normalizedQuery
        ? items.filter(
              (item) =>
                  item.title.toLowerCase().includes(normalizedQuery) ||
                  item.message.toLowerCase().includes(normalizedQuery),
          )
        : items;

    function handleDelete(item: ConversationHistoryItem) {
        if (window.confirm(`删除会话「${item.title}」？该操作不可恢复。`)) {
            onDeleteHistory(item.id);
        }
    }

    async function handleExport(item: ConversationHistoryItem) {
        if (exportingId || item.isPending) {
            return;
        }

        setExportingId(item.id);

        try {
            const detail = await fetchConversationDetail(item.id);
            downloadConversationMarkdown(detail.title, detail.turns);
        } catch {
            window.alert("导出失败，请稍后重试。");
        } finally {
            setExportingId(null);
        }
    }

    return (
        <>
            <div
                className={["history-drawer-backdrop", isOpen ? "history-drawer-backdrop-open" : ""]
                    .filter(Boolean)
                    .join(" ")}
                onClick={onClose}
            />

            <aside
                className={["history-drawer", isOpen ? "history-drawer-open" : ""].filter(Boolean).join(" ")}
                aria-hidden={!isOpen}
            >
                <div className="history-drawer-head">
                    <div>
                        <div className="panel-kicker panel-kicker-quiet">History</div>
                        <h2>最近会话</h2>
                    </div>

                    <div className="history-drawer-actions">
                        <span className="panel-counter">
                            {normalizedQuery ? `${visibleItems.length}/${items.length} 条` : `${items.length} 条`}
                        </span>
                        <button className="history-close-btn" type="button" onClick={onClose}>
                            关闭
                        </button>
                    </div>
                </div>

                <div className="history-search">
                    <input
                        type="search"
                        value={searchText}
                        placeholder="搜索标题或提问内容…"
                        aria-label="搜索历史会话"
                        onChange={(event) => setSearchText(event.target.value)}
                        onClick={(event) => event.stopPropagation()}
                    />
                    {searchText ? (
                        <button
                            className="history-search-clear"
                            type="button"
                            aria-label="清空搜索"
                            onClick={() => setSearchText("")}
                        >
                            ✕
                        </button>
                    ) : null}
                </div>

                {items.length === 0 ? (
                    <div className="history-empty history-empty-drawer">
                        <div className="history-empty-copy">还没有历史会话，先发起一次分析吧。</div>
                    </div>
                ) : visibleItems.length === 0 ? (
                    <div className="history-empty history-empty-drawer">
                        <div className="history-empty-copy">没有匹配「{searchText.trim()}」的会话。</div>
                    </div>
                ) : (
                    <div className="history-drawer-list">
                        <AnimatePresence initial={false}>
                        {visibleItems.map((item) => {
                            const isActive = item.id === activeHistoryId;
                            const isRenaming = item.id === renamingId;

                            return (
                                <motion.div
                                    key={item.id}
                                    layout
                                    className={[
                                        "history-item",
                                        isActive ? "history-item-active" : "",
                                        item.isPending ? "history-item-pending" : "",
                                    ]
                                        .filter(Boolean)
                                        .join(" ")}
                                    role="button"
                                    tabIndex={disabled ? -1 : 0}
                                    aria-disabled={disabled}
                                    exit={{ opacity: 0, x: -28, transition: { duration: 0.22, ease: "easeOut" } }}
                                    onClick={() => {
                                        if (!disabled && !isRenaming) {
                                            onSelectHistory(item);
                                        }
                                    }}
                                    onKeyDown={(event) => {
                                        if (disabled || isRenaming) {
                                            return;
                                        }

                                        if (event.key === "Enter" || event.key === " ") {
                                            event.preventDefault();
                                            onSelectHistory(item);
                                        }
                                    }}
                                >
                                    <div className="history-item-top">
                                        {isRenaming ? (
                                            <RenameInput
                                                initialTitle={item.title}
                                                onCommit={(title) => {
                                                    setRenamingId(null);
                                                    onRenameHistory(item.id, title);
                                                }}
                                                onCancel={() => setRenamingId(null)}
                                            />
                                        ) : (
                                            <strong>{item.title}</strong>
                                        )}
                                        <span className="history-item-time">{formatHistoryTime(item.updatedAt)}</span>
                                    </div>
                                    <div className="history-item-preview">{buildHistoryPreview(item)}</div>
                                    <div className="history-item-footer">
                                        <div className="history-item-ops">
                                            {isActive && !item.isPending ? (
                                                <span className="history-item-badge">
                                                    {item.isPending ? "当前会话" : "已选中"}
                                                </span>
                                            ) : null}
                                            <span
                                                className="history-op-btn"
                                                role="button"
                                                tabIndex={disabled ? -1 : 0}
                                                title={item.isPending ? "生成中，完成后可导出" : "导出为 Markdown"}
                                                aria-label={`导出会话 ${item.title} 为 Markdown`}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    void handleExport(item);
                                                }}
                                                onKeyDown={(event) => {
                                                    if (event.key === "Enter" || event.key === " ") {
                                                        event.stopPropagation();
                                                        void handleExport(item);
                                                    }
                                                }}
                                            >
                                                {exportingId === item.id ? (
                                                    "…"
                                                ) : (
                                                    <svg
                                                        width="14"
                                                        height="14"
                                                        viewBox="0 0 16 16"
                                                        fill="none"
                                                        stroke="currentColor"
                                                        strokeWidth="1.5"
                                                        strokeLinecap="round"
                                                        strokeLinejoin="round"
                                                        aria-hidden="true"
                                                    >
                                                        <path d="M8 2.5v7.5" />
                                                        <path d="M5 7.2 8 10.2l3-3" />
                                                        <path d="M3 11.5v1.5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1.5" />
                                                    </svg>
                                                )}
                                            </span>
                                            <span
                                                className="history-op-btn"
                                                role="button"
                                                tabIndex={disabled ? -1 : 0}
                                                title="重命名"
                                                aria-label={`重命名会话 ${item.title}`}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    setRenamingId(item.id);
                                                }}
                                                onKeyDown={(event) => {
                                                    if (event.key === "Enter" || event.key === " ") {
                                                        event.stopPropagation();
                                                        setRenamingId(item.id);
                                                    }
                                                }}
                                            >
                                                <svg
                                                    width="14"
                                                    height="14"
                                                    viewBox="0 0 16 16"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    strokeWidth="1.5"
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    aria-hidden="true"
                                                >
                                                    <path d="M11.3 2.5a1.5 1.5 0 0 1 2.2 2.2L5.2 13l-2.7.5.5-2.7 8.3-8.3Z" />
                                                </svg>
                                            </span>
                                            <span
                                                className="history-op-btn history-op-danger"
                                                role="button"
                                                tabIndex={disabled ? -1 : 0}
                                                title="删除"
                                                aria-label={`删除会话 ${item.title}`}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    handleDelete(item);
                                                }}
                                                onKeyDown={(event) => {
                                                    if (event.key === "Enter" || event.key === " ") {
                                                        event.stopPropagation();
                                                        handleDelete(item);
                                                    }
                                                }}
                                            >
                                                <svg
                                                    width="14"
                                                    height="14"
                                                    viewBox="0 0 16 16"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    strokeWidth="1.5"
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    aria-hidden="true"
                                                >
                                                    <path d="M2.5 4.2h11" />
                                                    <path d="M6 4.2V2.8a.8.8 0 0 1 .8-.8h2.4a.8.8 0 0 1 .8.8v1.4" />
                                                    <path d="M4 4.2l.7 8.8a1.1 1.1 0 0 0 1.1 1h4.4a1.1 1.1 0 0 0 1.1-1l.7-8.8" />
                                                    <path d="M6.7 7v4" />
                                                    <path d="M9.3 7v4" />
                                                </svg>
                                            </span>
                                        </div>
                                    </div>
                                </motion.div>
                            );
                        })}
                        </AnimatePresence>
                    </div>
                )}
            </aside>
        </>
    );
}
