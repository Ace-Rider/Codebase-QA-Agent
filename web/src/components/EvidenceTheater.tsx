import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Step } from "../types/chat";
import { EvidenceView } from "./CitationsPanel";
import { findFirstRelatedStepIndex, TraceView } from "./StepsPanel";

type EvidenceTheaterProps = {
    open: boolean;
    /** 从透镜全屏进入时聚焦的文件（剧场依据视图只展示该文件的条目） */
    filePath: string | null;
    steps: Step[];
    citations: Parameters<typeof EvidenceView>[0]["citations"];
    isStreaming: boolean;
    selectedEvidencePath: string | null;
    onSelectEvidence: (filePath: string) => void;
    onClose: () => void;
};

/**
 * 全屏剧场：大代码的最大舞台（90vw × 90vh）。
 * 头部 [轨迹|依据] 切换 + 文件路径 + ✕；Esc / 点击遮罩关闭。
 * 只聚焦一个文件的透镜，拿到几乎整个屏幕的宽高。
 */
export function EvidenceTheater({
    open,
    filePath,
    steps,
    citations,
    isStreaming,
    selectedEvidencePath,
    onSelectEvidence,
    onClose,
}: EvidenceTheaterProps) {
    const [tab, setTab] = useState<"trace" | "evidence">("evidence");
    const [stepRefs] = useState<{ current: Array<HTMLDivElement | null> }>(() => ({ current: [] }));
    const lastScrolledPathRef = useRef<string | null>(null);

    const relatedStepIndex = useMemo(
        () => findFirstRelatedStepIndex(steps, selectedEvidencePath),
        [steps, selectedEvidencePath],
    );

    // 每次从透镜打开都回到依据视图
    useEffect(() => {
        if (open) {
            setTab("evidence");
        }
    }, [open, filePath]);

    // 剧场内点「定位相关步骤」：切到剧场内的轨迹视图并定位高亮，
    // 否则只会看到依据条目自己被选中（真正的定位发生在被遮挡的页面上）
    useEffect(() => {
        if (!selectedEvidencePath) {
            lastScrolledPathRef.current = null;
            return;
        }

        if (!open || lastScrolledPathRef.current === selectedEvidencePath || relatedStepIndex === -1) {
            return;
        }

        setTab("trace");

        const timeout = window.setTimeout(() => {
            stepRefs.current[relatedStepIndex]?.scrollIntoView({
                behavior: "smooth",
                block: "center",
            });
        }, 80);

        lastScrolledPathRef.current = selectedEvidencePath;

        return () => {
            window.clearTimeout(timeout);
        };
    }, [open, relatedStepIndex, selectedEvidencePath]);

    useEffect(() => {
        if (!open) {
            return;
        }

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                onClose();
            }
        };

        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [open, onClose]);

    if (!open || !filePath) {
        return null;
    }

    const focusedCitations = citations.filter((citation) => citation.file_path === filePath);

    return createPortal(
        <div
            className="theater-overlay"
            onClick={(event) => {
                if (event.target === event.currentTarget) {
                    onClose();
                }
            }}
        >
            <div className="theater" role="dialog" aria-modal="true" aria-label="过程与依据剧场">
                <div className="theater-head">
                    <div className="seg">
                        <button
                            type="button"
                            className={tab === "trace" ? "on" : ""}
                            onClick={() => setTab("trace")}
                        >
                            执行轨迹
                        </button>
                        <button
                            type="button"
                            className={tab === "evidence" ? "on" : ""}
                            onClick={() => setTab("evidence")}
                        >
                            依据出处
                        </button>
                    </div>
                    <span className="theater-file">{filePath}</span>
                    <button className="theater-close" type="button" aria-label="关闭剧场" onClick={onClose}>
                        ✕
                    </button>
                </div>

                <div className="theater-body">
                    {tab === "trace" ? (
                        <TraceView steps={steps} isStreaming={isStreaming} relatedStepIndex={relatedStepIndex} stepRefs={stepRefs} />
                    ) : (
                        <EvidenceView
                            citations={focusedCitations}
                            selectedFilePath={selectedEvidencePath}
                            onSelectFilePath={onSelectEvidence}
                            lensFull
                        />
                    )}
                </div>
            </div>
        </div>,
        document.body,
    );
}
