import { Suspense, lazy, useEffect, useRef, useState } from "react";
import type { ChatTurn, Step } from "../types/chat";
import { ProcessEvidenceCard } from "./ProcessEvidenceCard";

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

function formatDurationMs(ms: number) {
    return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function UsageBadge({ usage }: { usage: { prompt_tokens: number; completion_tokens: number } }) {
    return (
        <span className="assistant-usage">
            上下文 {formatTokenCount(usage.prompt_tokens)} · 生成 {formatTokenCount(usage.completion_tokens)} tokens
        </span>
    );
}

function LatencyBadge({ latency }: { latency: { ttft_ms?: number; total_ms?: number } }) {
    const parts: string[] = [];
    if (latency.ttft_ms !== undefined) {
        parts.push(`首字 ${formatDurationMs(latency.ttft_ms)}`);
    }
    if (latency.total_ms !== undefined) {
        parts.push(`共 ${formatDurationMs(latency.total_ms)}`);
    }
    if (parts.length === 0) return null;

    return <span className="assistant-usage">{parts.join(" · ")}</span>;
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
    // 被点击的脚注编号：ProcessEvidenceCard 会展开并切到依据 Tab 定位条目，此处只负责计时
    const [flashFootnote, setFlashFootnote] = useState<number | null>(null);
    const flashTimerRef = useRef<number | null>(null);

    useEffect(() => {
        return () => {
            if (flashTimerRef.current !== null) {
                window.clearTimeout(flashTimerRef.current);
            }
        };
    }, []);

    function handleCitationRef(index: number) {
        setFlashFootnote(index);

        if (flashTimerRef.current !== null) {
            window.clearTimeout(flashTimerRef.current);
        }

        flashTimerRef.current = window.setTimeout(() => {
            setFlashFootnote(null);
            flashTimerRef.current = null;
        }, FOOTNOTE_FLASH_MS);
    }

    const timeText = formatTurnTime(turn.createdAt);

    // 墨迹光标：本会话流式过的回答才带收笔动画（历史会话直接是成品，无笔迹）
    const wasStreamingRef = useRef(false);
    if (turn.isStreaming) {
        wasStreamingRef.current = true;
    }

    const caretClass = turn.isStreaming
        ? "answer-caret-streaming"
        : wasStreamingRef.current
          ? "answer-caret-finished"
          : "";

    // 回答视图的内容：由 ProcessEvidenceCard 按当前视图决定是否展示
    const answerContent = turn.answer ? (
        <div className={caretClass}>
            <Suspense fallback={<div className="empty-state">排版载入中...</div>}>
                <MarkdownAnswer content={turn.answer} onCitationRef={handleCitationRef} />
            </Suspense>
        </div>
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
    );

    return (
        <article className="turn" id={`turn-${turn.id}`} data-turn-id={turn.id}>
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
                            已读完 · {turn.stepsCount ?? turn.steps.length} 次工具调用 · {turn.citations.length} 处出处
                        </span>
                    )}
                    {turn.token_usage && !turn.isStreaming ? <UsageBadge usage={turn.token_usage} /> : null}
                    {turn.latency && !turn.isStreaming ? <LatencyBadge latency={turn.latency} /> : null}
                    {timeText ? <span className="turn-time">{timeText}</span> : null}
                </div>

                <ProcessEvidenceCard
                    steps={turn.steps}
                    citations={turn.citations}
                    isStreaming={Boolean(turn.isStreaming)}
                    answer={turn.answer}
                    selectedEvidencePath={selectedEvidencePath}
                    onSelectEvidence={onSelectEvidence}
                    footnoteBaseId={turn.id}
                    flashFootnote={flashFootnote}
                    answerContent={answerContent}
                    stepsCount={turn.stepsCount}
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
