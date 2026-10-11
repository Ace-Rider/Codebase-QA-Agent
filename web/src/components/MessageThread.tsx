import { Suspense, lazy, useEffect, useRef, useState } from "react";
import type { ChatTurn, Step } from "../types/chat";
import { CitationsPanel } from "./CitationsPanel";
import { StepsPanel } from "./StepsPanel";

// Markdown 渲染链（react-markdown + highlight.js）体积大，按需加载
const MarkdownAnswer = lazy(() =>
    import("./MarkdownAnswer").then((module) => ({ default: module.MarkdownAnswer })),
);

type MessageThreadProps = {
    turns: ChatTurn[];
    selectedEvidencePath: string | null;
    onSelectEvidence: (filePath: string) => void;
    onRetryTurn: (question: string) => void;
};

const FOOTNOTE_FLASH_MS = 1800;

function formatTokenCount(value: number) {
    return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value);
}

/** 轮次时间戳：今天只显示时分，更早的日期带月日。长会话回翻时定位"这轮是什么时候问的"。 */
function formatTurnTime(iso?: string): string | null {
    if (!iso) return null;
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;

    const now = new Date();
    const hhmm = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
    const sameDay =
        date.getFullYear() === now.getFullYear() &&
        date.getMonth() === now.getMonth() &&
        date.getDate() === now.getDate();

    return sameDay ? hhmm : `${date.getMonth() + 1}月${date.getDate()}日 ${hhmm}`;
}

function UsageBadge({ usage }: { usage: { prompt_tokens: number; completion_tokens: number } }) {
    return (
        <span className="assistant-usage">
            上下文 {formatTokenCount(usage.prompt_tokens)} · 生成 {formatTokenCount(usage.completion_tokens)} tokens
        </span>
    );
}

function TypingIndicator() {
    return (
        <div className="typing-indicator">
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-text">Agent 正在灯下翻阅代码...</span>
        </div>
    );
}

/** 工具执行阶段的实时状态：让用户知道 Agent 正在干什么，而不是盯着空白等待 */
function ToolPhaseStatus({ steps }: { steps: Step[] }) {
    const lastStep = steps[steps.length - 1];
    const label = lastStep?.tool_label ?? "分析问题";
    const iteration = lastStep?.iteration ?? 1;

    return (
        <div className="tool-phase-status" aria-live="polite">
            <span className="status-dot" />
            第 {iteration} 轮 · 正在{label}（已执行 {steps.length} 步）
        </div>
    );
}

function TurnBlock({
    turn,
    selectedEvidencePath,
    onSelectEvidence,
    onRetryTurn,
}: {
    turn: ChatTurn;
    selectedEvidencePath: string | null;
    onSelectEvidence: (filePath: string) => void;
    onRetryTurn: (question: string) => void;
}) {
    // 被点击的脚注编号：滚动到对应出处条目并短暂高亮
    const [flashFootnote, setFlashFootnote] = useState<number | null>(null);
    const flashTimerRef = useRef<number | null>(null);
    // 依据出处默认收起；正文脚注点击时强制展开（收起状态下锚点不在 DOM 里，无法跳转）
    const [citationsOpen, setCitationsOpen] = useState(false);

    useEffect(() => {
        return () => {
            if (flashTimerRef.current !== null) {
                window.clearTimeout(flashTimerRef.current);
            }
        };
    }, []);

    function handleCitationRef(index: number) {
        // 展开与高亮在同一次提交里生效，滚动定位交给下面的 effect
        setCitationsOpen(true);
        setFlashFootnote(index);

        if (flashTimerRef.current !== null) {
            window.clearTimeout(flashTimerRef.current);
        }

        flashTimerRef.current = window.setTimeout(() => {
            setFlashFootnote(null);
            flashTimerRef.current = null;
        }, FOOTNOTE_FLASH_MS);
    }

    // 滚动定位放在 effect 里：等「展开 + 高亮」同帧渲染完成后，DOM 中才有目标条目
    useEffect(() => {
        if (flashFootnote === null) {
            return;
        }

        document.getElementById(`${turn.id}-fn-${flashFootnote}`)?.scrollIntoView({
            behavior: "smooth",
            block: "center",
        });
    }, [flashFootnote, citationsOpen, turn.id]);

    const timeText = formatTurnTime(turn.createdAt);

    return (
        <article className="turn">
            <div className="turn-row-user">
                <div className="bubble-user">{turn.question}</div>
            </div>

            <div className="bubble-assistant">
                <div className="assistant-head">
                    <span className="assistant-name">Agent</span>
                    {turn.isStreaming ? (
                        <span className="assistant-status">
                            <span className="status-dot" />
                            翻阅中
                        </span>
                    ) : turn.error ? (
                        <span className="assistant-status assistant-status-error">{turn.error}</span>
                    ) : (
                        <span className="assistant-status">
                            已读完 · {turn.steps.length} 次工具调用 · {turn.citations.length} 处出处
                        </span>
                    )}
                    {turn.token_usage && !turn.isStreaming ? <UsageBadge usage={turn.token_usage} /> : null}
                    {timeText ? <span className="turn-time">{timeText}</span> : null}
                </div>

                <div className="assistant-content">
                    {turn.answer ? (
                        <Suspense fallback={<div className="empty-state">排版载入中...</div>}>
                            <MarkdownAnswer content={turn.answer} onCitationRef={handleCitationRef} />
                        </Suspense>
                    ) : turn.isStreaming ? (
                        turn.steps.length > 0 ? (
                            <ToolPhaseStatus steps={turn.steps} />
                        ) : (
                            <TypingIndicator />
                        )
                    ) : turn.error ? (
                        <div className="turn-error-box">
                            <p className="empty-state">{turn.error}</p>
                            <button
                                type="button"
                                className="retry-btn"
                                onClick={() => onRetryTurn(turn.question)}
                            >
                                重试这一轮
                            </button>
                        </div>
                    ) : (
                        <div className="empty-state">这一轮没有生成回答。</div>
                    )}
                </div>

                <StepsPanel
                    steps={turn.steps}
                    isStreaming={Boolean(turn.isStreaming)}
                    selectedEvidencePath={selectedEvidencePath}
                />

                <CitationsPanel
                    citations={turn.citations}
                    expanded={citationsOpen}
                    onToggle={() => setCitationsOpen((value) => !value)}
                    selectedFilePath={selectedEvidencePath}
                    onSelectFilePath={onSelectEvidence}
                    footnoteBaseId={turn.id}
                    flashFootnote={flashFootnote}
                />
            </div>
        </article>
    );
}

export function MessageThread({
    turns,
    selectedEvidencePath,
    onSelectEvidence,
    onRetryTurn,
}: MessageThreadProps) {
    return (
        <div className="thread">
            {turns.map((turn) => (
                <TurnBlock
                    key={turn.id}
                    turn={turn}
                    selectedEvidencePath={selectedEvidencePath}
                    onSelectEvidence={onSelectEvidence}
                    onRetryTurn={onRetryTurn}
                />
            ))}
        </div>
    );
}
