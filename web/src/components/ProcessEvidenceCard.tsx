import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { fetchTurnSteps } from "../services/chat";
import type { Citation, Step } from "../types/chat";
import { EvidenceView } from "./CitationsPanel";
import { EvidenceTheater } from "./EvidenceTheater";
import { findFirstRelatedStepIndex, TraceView } from "./StepsPanel";

type ProcessEvidenceCardProps = {
    steps: Step[];
    citations: Citation[];
    isStreaming: boolean;
    /** 流式中的答案文本：有文本时自动切回回答视图，工具阶段看轨迹 */
    answer: string;
    selectedEvidencePath: string | null;
    onSelectEvidence: (filePath: string) => void;
    /** 脚注锚点 id 前缀（一般传 turn.id），供正文 [n] 引用滚动定位 */
    footnoteBaseId?: string;
    /** 正文中刚被点击的脚注编号（从 1 开始），对应条目短暂高亮 */
    flashFootnote?: number | null;
    /** 回答视图的内容（由 TurnBlock 组装：Markdown / 等待态 / 错误态） */
    answerContent: ReactNode;
    /** 骨架轮次（历史会话回放）的真实步数；steps 为空且步数大于 0 时轨迹按需懒加载 */
    stepsCount?: number;
};

type TurnView = "answer" | "trace" | "evidence";

/** 轨迹懒加载缓存：turnId → 全量 steps（视图切换重挂载后不重复请求） */
const stepsCache = new Map<string, Step[]>();

/**
 * 过程与依据：回答 / 执行轨迹 / 依据出处 三视图切换。
 * 回答区和依据区共用同一块内容区（切换而非堆叠）；
 * 依据条目用行焦点透镜展示代码，⤢ 升级到全屏剧场。
 */
export function ProcessEvidenceCard({
    steps,
    citations,
    isStreaming,
    answer,
    selectedEvidencePath,
    onSelectEvidence,
    footnoteBaseId,
    flashFootnote,
    answerContent,
    stepsCount,
}: ProcessEvidenceCardProps) {
    const [view, setView] = useState<TurnView>(() => (isStreaming && !answer ? "trace" : "answer"));
    const [theaterFile, setTheaterFile] = useState<string | null>(null);
    const stepRefs = useRef<Array<HTMLDivElement | null>>([]);
    const lastScrolledPathRef = useRef<string | null>(null);
    const phaseRef = useRef<"tools" | "answer" | "done" | null>(null);
    // 骨架轮次的懒加载轨迹（历史会话回放：steps 为空、stepsCount > 0）
    const [lazySteps, setLazySteps] = useState<Step[] | null>(null);
    const [lazyError, setLazyError] = useState<string | null>(null);

    const traceCount = stepsCount ?? steps.length;
    const isLazyTrace = steps.length === 0 && traceCount > 0;
    const shownSteps = isLazyTrace ? (lazySteps ?? []) : steps;

    const relatedStepIndex = useMemo(
        () => findFirstRelatedStepIndex(shownSteps, selectedEvidencePath),
        [shownSteps, selectedEvidencePath],
    );

    // 轨迹被需要时（切到轨迹视图 / 打开剧场）才拉全量 steps
    const traceNeeded = view === "trace" || theaterFile !== null;
    const turnId = footnoteBaseId ?? "";

    useEffect(() => {
        if (!traceNeeded || !isLazyTrace || lazySteps || lazyError || !turnId) {
            return;
        }

        const cached = stepsCache.get(turnId);

        if (cached) {
            setLazySteps(cached);
            return;
        }

        let cancelled = false;

        fetchTurnSteps(turnId)
            .then((loaded) => {
                stepsCache.set(turnId, loaded);

                if (!cancelled) {
                    setLazySteps(loaded);
                }
            })
            .catch((error) => {
                if (!cancelled) {
                    setLazyError(error instanceof Error ? error.message : "读取执行轨迹失败");
                }
            });

        return () => {
            cancelled = true;
        };
    }, [traceNeeded, isLazyTrace, lazySteps, lazyError, turnId]);

    // 流式阶段自动跟随：工具阶段看轨迹，出答案文本回回答视图，结束回回答视图
    useEffect(() => {
        const phase = !isStreaming ? "done" : answer ? "answer" : "tools";

        if (phaseRef.current === phase) {
            return;
        }

        phaseRef.current = phase;
        setView(phase === "tools" ? "trace" : "answer");
    }, [isStreaming, answer]);

    // 正文脚注点击：切到依据视图（滚动定位交给下面的 effect）
    useEffect(() => {
        if (flashFootnote === null) {
            return;
        }

        setView("evidence");
    }, [flashFootnote]);

    // 等视图切换（含 AnimatePresence 退出动画）渲染完成后，DOM 中才有目标条目
    useEffect(() => {
        if (flashFootnote === null || view !== "evidence" || !footnoteBaseId) {
            return;
        }

        const timeout = window.setTimeout(() => {
            document.getElementById(`${footnoteBaseId}-fn-${flashFootnote}`)?.scrollIntoView({
                behavior: "smooth",
                block: "center",
            });
        }, 240);

        return () => {
            window.clearTimeout(timeout);
        };
    }, [flashFootnote, view, footnoteBaseId]);

    // 「定位相关步骤」：切到轨迹视图并滚动到关联步骤
    useEffect(() => {
        if (!selectedEvidencePath) {
            lastScrolledPathRef.current = null;
            return;
        }

        if (lastScrolledPathRef.current === selectedEvidencePath) {
            return;
        }

        if (relatedStepIndex === -1) {
            return;
        }

        setView("trace");

        const timeout = window.setTimeout(() => {
            stepRefs.current[relatedStepIndex]?.scrollIntoView({
                behavior: "smooth",
                block: "center",
            });
        }, 240);

        lastScrolledPathRef.current = selectedEvidencePath;

        return () => {
            window.clearTimeout(timeout);
        };
    }, [relatedStepIndex, selectedEvidencePath]);

    // 没有任何过程数据：只有回答，不渲染切换器
    if (traceCount === 0 && citations.length === 0 && !isStreaming) {
        return <div className="assistant-content">{answerContent}</div>;
    }

    // 骨架轮次的轨迹视图：拉取中 / 失败的占位
    const traceView =
        isLazyTrace && !lazySteps ? (
            <div className="empty-state">
                {lazyError ?? "正在载入执行轨迹..."}
            </div>
        ) : (
            <TraceView
                steps={shownSteps}
                isStreaming={isStreaming}
                relatedStepIndex={relatedStepIndex}
                stepRefs={stepRefs}
            />
        );

    return (
        <>
            <div className="seg" role="tablist" aria-label="回答视图切换">
                <button
                    type="button"
                    role="tab"
                    aria-selected={view === "answer"}
                    className={view === "answer" ? "on" : ""}
                    onClick={() => setView("answer")}
                >
                    回答
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={view === "trace"}
                    className={view === "trace" ? "on" : ""}
                    onClick={() => setView("trace")}
                >
                    执行轨迹{traceCount > 0 ? ` · ${traceCount}` : ""}
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={view === "evidence"}
                    className={view === "evidence" ? "on" : ""}
                    onClick={() => setView("evidence")}
                >
                    依据出处{citations.length > 0 ? ` · ${citations.length}` : ""}
                </button>
            </div>

            <AnimatePresence mode="wait" initial={false}>
                <motion.div
                    key={view}
                    className="assistant-content pe-view"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: "easeOut" }}
                >
                    {view === "trace" ? (
                        traceView
                    ) : view === "evidence" ? (
                        <EvidenceView
                            citations={citations}
                            selectedFilePath={selectedEvidencePath}
                            onSelectFilePath={onSelectEvidence}
                            footnoteBaseId={footnoteBaseId}
                            flashFootnote={flashFootnote}
                            onOpenTheater={setTheaterFile}
                        />
                    ) : (
                        answerContent
                    )}
                </motion.div>
            </AnimatePresence>

            <EvidenceTheater
                open={theaterFile !== null}
                filePath={theaterFile}
                steps={shownSteps}
                citations={citations}
                isStreaming={isStreaming}
                selectedEvidencePath={selectedEvidencePath}
                onSelectEvidence={onSelectEvidence}
                onClose={() => setTheaterFile(null)}
            />
        </>
    );
}
