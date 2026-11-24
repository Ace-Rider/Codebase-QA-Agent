import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MouseEvent } from "react";
import type { ChatTurn } from "../types/chat";

type ConversationOutlineProps = {
    turns: ChatTurn[];
    activeTurnId: string | null;
    open: boolean;
    onClose: () => void;
    onSelectTurn: (turnId: string) => void;
};

type TipState = { text: string; top: number; left: number } | null;

function XIcon() {
    return (
        <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
        >
            <path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6" />
        </svg>
    );
}

/**
 * 对话侧栏：悬浮在右侧，列出当前会话的每一轮提问，点击平滑滚动到对应轮次，
 * 滚动时高亮当前轮次。单行截断显示省略号；确有截断时悬浮展示自绘提示。
 * 开关由顶栏的对话图标按钮控制（App.tsx），✕ 仅负责关闭。
 * 轮数 ≥2 才渲染；移动端（≤760px）由样式隐藏。
 */
export function ConversationOutline({ turns, activeTurnId, open, onClose, onSelectTurn }: ConversationOutlineProps) {
    const [tip, setTip] = useState<TipState>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const tiltFrameRef = useRef(0);

    // 鼠标视差：面板随光标位置轻微 3D 转动（±3° 内），
    // 配合三层光影营造「悬浮在三维空间的玻璃板」质感；触屏设备跳过
    useEffect(() => {
        if (!window.matchMedia("(pointer: fine)").matches) {
            return;
        }

        function onMove(event: globalThis.MouseEvent) {
            const panel = panelRef.current;

            if (!panel) {
                return;
            }

            const rect = panel.getBoundingClientRect();
            // 光标相对面板中心的归一化偏移，夹在 -0.5 ~ 0.5
            const dx = Math.max(-0.5, Math.min(0.5, (event.clientX - rect.left - rect.width / 2) / rect.width));
            const dy = Math.max(-0.5, Math.min(0.5, (event.clientY - rect.top - rect.height / 2) / rect.height));

            if (tiltFrameRef.current) {
                return;
            }

            tiltFrameRef.current = window.requestAnimationFrame(() => {
                tiltFrameRef.current = 0;
                // 在默认基角（-3°, 1°）上按光标位置微调 ±2.5°，静止时也保持侧向
                panel.style.setProperty("--tilt-y", `${(-3 - dx * 5).toFixed(2)}deg`);
                panel.style.setProperty("--tilt-x", `${(1 + dy * 5).toFixed(2)}deg`);
            });
        }

        window.addEventListener("mousemove", onMove);

        return () => {
            window.removeEventListener("mousemove", onMove);

            if (tiltFrameRef.current) {
                window.cancelAnimationFrame(tiltFrameRef.current);
                tiltFrameRef.current = 0;
            }
        };
    }, []);

    if (turns.length < 2 || !open) {
        return null;
    }

    // 只有问题文本真的被截断（出现省略号）时才弹提示
    function handleItemEnter(event: MouseEvent<HTMLButtonElement>, text: string) {
        const question = event.currentTarget.querySelector<HTMLElement>(".outline-question");

        if (!question || question.scrollWidth <= question.clientWidth + 1) {
            return;
        }

        const rect = event.currentTarget.getBoundingClientRect();
        setTip({ text, top: rect.top + 8, left: rect.left - 10 });
    }

    return (
        <>
            {/* wrapper 承载 3D 倾斜与外圈流光，面板本体填满 wrapper */}
            <div ref={panelRef} className="conversation-outline-wrap">
                <aside className="conversation-outline" aria-label="当前会话的对话导航">
                <div className="outline-head">
                    <span className="outline-title">对话</span>
                    <span className="outline-count">{turns.length} 轮</span>
                    <button
                        type="button"
                        className="outline-collapse-btn"
                        title="收起对话栏"
                        aria-label="收起对话栏"
                        onClick={() => {
                            setTip(null);
                            onClose();
                        }}
                    >
                        <XIcon />
                    </button>
                </div>
                <ul className="outline-list">
                    {turns.map((turn, index) => (
                        <li key={turn.id}>
                            <button
                                type="button"
                                aria-label={turn.question}
                                className={["outline-item", turn.id === activeTurnId ? "outline-item-active" : ""]
                                    .filter(Boolean)
                                    .join(" ")}
                                aria-current={turn.id === activeTurnId ? "true" : undefined}
                                onMouseEnter={(event) => handleItemEnter(event, turn.question)}
                                onMouseLeave={() => setTip(null)}
                                onClick={() => {
                                    setTip(null);
                                    onSelectTurn(turn.id);
                                }}
                            >
                                <span className="outline-index">{index + 1}</span>
                                <span className="outline-question">{turn.question}</span>
                            </button>
                        </li>
                    ))}
                </ul>
                </aside>
            </div>
            {tip
                ? createPortal(
                      <div className="outline-tip" style={{ top: tip.top, left: tip.left }}>
                          {tip.text}
                      </div>,
                      document.body,
                  )
                : null}
        </>
    );
}
