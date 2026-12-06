import { useEffect, useRef, useState } from "react";
import { fetchFilePreview } from "../services/chat";
import type { Citation } from "../types/chat";

type EvidenceViewProps = {
    citations: Citation[];
    selectedFilePath: string | null;
    onSelectFilePath: (filePath: string) => void;
    /** 脚注锚点 id 前缀（一般传 turn.id），供正文 [n] 引用滚动定位 */
    footnoteBaseId?: string;
    /** 正文中刚被点击的脚注编号（从 1 开始），对应条目短暂高亮 */
    flashFootnote?: number | null;
    /** 剧场模式：透镜改为自适应高度、隐藏全屏入口 */
    lensFull?: boolean;
    /** 透镜「⤢ 全屏查看」回调（剧场模式下不传即不渲染） */
    onOpenTheater?: (filePath: string) => void;
};

const MAX_PREVIEW_LINES = 400;

/** 文件预览缓存：三视图切换会重挂 EvidenceView，避免每次闪「正在加载代码...」 */
const previewCache = new Map<string, string>();

type LensState = {
    loading: boolean;
    error: string | null;
    content: string | null;
};

/**
 * 行焦点透镜：固定高度的代码窗口，自动滚到被引用行并高亮引用区间。
 * 滚动条永远只有透镜自身高度，不会把整页撑长。
 */
function CodeLens({
    filePath,
    citedLines,
    focusLine,
    full,
}: {
    filePath: string;
    citedLines: number[];
    focusLine: number | null;
    full?: boolean;
}) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [state, setState] = useState<LensState>({ loading: true, error: null, content: null });

    useEffect(() => {
        let cancelled = false;

        const cached = previewCache.get(filePath);

        if (cached !== undefined) {
            setState({ loading: false, error: null, content: cached });
            return;
        }

        setState({ loading: true, error: null, content: null });

        fetchFilePreview(filePath)
            .then((file) => {
                previewCache.set(filePath, file.content);

                if (!cancelled) {
                    setState({ loading: false, error: null, content: file.content });
                }
            })
            .catch((error) => {
                if (!cancelled) {
                    setState({
                        loading: false,
                        error: error instanceof Error ? error.message : "读取文件失败",
                        content: null,
                    });
                }
            });

        return () => {
            cancelled = true;
        };
    }, [filePath]);

    // 代码就绪或切换定位行时，把透镜滚到目标行（留 40px 上文）
    useEffect(() => {
        if (state.content === null || focusLine === null) {
            return;
        }

        const container = containerRef.current;
        const target = container?.querySelector<HTMLElement>(`[data-line="${focusLine}"]`);

        if (container && target) {
            container.scrollTop = target.offsetTop - 40;
        }
    }, [state.content, focusLine]);

    if (state.loading) {
        return <div className="code-preview-loading">正在加载代码...</div>;
    }

    if (state.error || state.content === null) {
        return <div className="code-preview-error">{state.error || "读取文件失败"}</div>;
    }

    const lines = state.content.split(/\r?\n/);
    const visibleLines = lines.slice(0, MAX_PREVIEW_LINES);
    const citedSet = new Set(citedLines);

    return (
        <div ref={containerRef} className={full ? "code-lens code-lens-full" : "code-lens"}>
            {visibleLines.map((line, index) => {
                const lineNumber = index + 1;

                return (
                    <div
                        key={lineNumber}
                        data-line={lineNumber}
                        className={citedSet.has(lineNumber) ? "code-line code-line-hit" : "code-line"}
                    >
                        <span className="code-line-no">{lineNumber}</span>
                        <span className="code-line-text">{line || " "}</span>
                    </div>
                );
            })}
            {lines.length > MAX_PREVIEW_LINES ? (
                <div className="code-preview-more">...共 {lines.length} 行，仅展示前 {MAX_PREVIEW_LINES} 行</div>
            ) : null}
        </div>
    );
}

/** 依据出处视图：按文件分组的证据条目 + 行焦点透镜（纯展示，折叠与 Tab 由 ProcessEvidenceCard 负责） */
export function EvidenceView({
    citations,
    selectedFilePath,
    onSelectFilePath,
    footnoteBaseId,
    flashFootnote,
    lensFull,
    onOpenTheater,
}: EvidenceViewProps) {

    const groupedCitations = citations.reduce<Record<string, Citation[]>>((groups, citation) => {
        const key = citation.file_path;
        groups[key] ||= [];
        groups[key].push(citation);
        return groups;
    }, {});

    const citationGroups = Object.entries(groupedCitations);

    if (citationGroups.length === 0) {
        return <div className="empty-state">没有出处条目。</div>;
    }

    return (
        <div className="evidence-list">
            {citationGroups.map(([filePath, items], groupIndex) => {
                const isSelected = selectedFilePath === filePath;
                const citedLines = [
                    ...new Set(
                        items
                            .map((item) => item.line_number)
                            .filter((lineNumber): lineNumber is number => typeof lineNumber === "number"),
                    ),
                ].sort((a, b) => a - b);
                // 透镜自动定位到首个被引用行
                const focusLine = citedLines[0] ?? null;
                const sourceLabel = items.some((item) => item.source === "grep_files")
                    ? "搜索命中"
                    : "读取文件";

                return (
                    <article
                        key={filePath}
                        id={footnoteBaseId ? `${footnoteBaseId}-fn-${groupIndex + 1}` : undefined}
                        className={[
                            "evidence-card",
                            isSelected ? "evidence-card-selected" : "",
                            flashFootnote === groupIndex + 1 ? "evidence-card-flash" : "",
                        ]
                            .filter(Boolean)
                            .join(" ")}
                    >
                        <span className="evidence-no">[{groupIndex + 1}]</span>

                        <div className="evidence-main">
                            <div className="evidence-top">
                                <strong>{filePath}</strong>
                                <span className="evidence-source">
                                    {sourceLabel} · {items.length} 条
                                </span>
                            </div>
                            {isSelected ? <div className="evidence-linked-note">已在执行轨迹中定位相关步骤</div> : null}

                            <div className="evidence-body">
                                {items.map((citation) => (
                                    <div
                                        key={`${citation.source}:${citation.file_path}:${citation.line_number ?? "read"}`}
                                        className="evidence-entry"
                                    >
                                        {citation.reason ? <p>{citation.reason}</p> : null}
                                        {citation.line_number ? (
                                            <div className="evidence-meta">第 {citation.line_number} 行</div>
                                        ) : null}
                                    </div>
                                ))}
                            </div>

                            <div className="lens-bar">
                                <button
                                    className={["evidence-link-btn", isSelected ? "evidence-link-btn-selected" : ""]
                                        .filter(Boolean)
                                        .join(" ")}
                                    type="button"
                                    onClick={() => onSelectFilePath(filePath)}
                                >
                                    {isSelected ? "已定位，点击取消" : "定位相关步骤"}
                                </button>

                                {!lensFull && onOpenTheater ? (
                                    <button
                                        className="lens-expand"
                                        type="button"
                                        onClick={() => onOpenTheater(filePath)}
                                    >
                                        ⤢ 全屏查看
                                    </button>
                                ) : null}
                            </div>

                            <CodeLens filePath={filePath} citedLines={citedLines} focusLine={focusLine} full={lensFull} />
                        </div>
                    </article>
                );
            })}
        </div>
    );
}
