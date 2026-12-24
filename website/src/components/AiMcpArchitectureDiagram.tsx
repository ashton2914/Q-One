import {
  Bot,
  Cpu,
  DraftingCompass,
  FileText,
  Network,
  Ruler,
  Terminal,
} from "lucide-react";
import type { SiteLocale } from "../lib/i18n";

interface DiagramCopy {
  clientsLabel: string;
  clientsSub: string;
  clientsTags: string[];
  protocolLabel: string;
  protocolSub: string;
  protocolBadge: string;
  engineLabel: string;
  engineSub: string;
  engineTags: string[];
  modulesLabel: string;
  modulesSub: string;
  feedbackLabel: string;
}

const DIAGRAM_COPY: Record<"en" | "zh-CN" | "zh-TW", DiagramCopy> = {
  en: {
    clientsLabel: "AI Clients",
    clientsSub: "Natural-language tasks & automation scripts",
    clientsTags: ["Claude", "Cursor", "Antigravity", "Custom Agents"],
    protocolLabel: "MCP Protocol",
    protocolSub: "Schema-validated tool calls & transactional ACK",
    protocolBadge: "JSON-RPC / Local HTTP",
    engineLabel: "Q-One MCP Engine",
    engineSub: "Multi-window routing, live UI sync & .qone persistence",
    engineTags: ["tools", "validation", "compare", "grid"],
    modulesLabel: "Q-One Desktop",
    modulesSub: "Direct execution across every module",
    feedbackLabel:
      "Live UI state, validation results & visual verification feedback",
  },
  "zh-CN": {
    clientsLabel: "AI 客户端",
    clientsSub: "自然语言指令与自动化工作流",
    clientsTags: ["Claude", "Cursor", "Antigravity", "自定义 Agent"],
    protocolLabel: "MCP 协议层",
    protocolSub: "强类型工具调用与事务级回执确认",
    protocolBadge: "JSON-RPC / Local HTTP",
    engineLabel: "Q-One MCP 引擎",
    engineSub: "多窗口路由、界面实时同步与 .qone 持久化",
    engineTags: ["tools", "validation", "compare", "grid"],
    modulesLabel: "Q-One Desktop",
    modulesSub: "跨模块直接操控与执行",
    feedbackLabel: "实时界面状态、校验结果与可视化验证反馈回传",
  },
  "zh-TW": {
    clientsLabel: "AI 用戶端",
    clientsSub: "自然語言指令與自動化工作流程",
    clientsTags: ["Claude", "Cursor", "Antigravity", "自訂 Agent"],
    protocolLabel: "MCP 協定層",
    protocolSub: "強型別工具呼叫與交易級回執確認",
    protocolBadge: "JSON-RPC / Local HTTP",
    engineLabel: "Q-One MCP 引擎",
    engineSub: "多視窗路由、介面即時同步與 .qone 持久化",
    engineTags: ["tools", "validation", "compare", "grid"],
    modulesLabel: "Q-One Desktop",
    modulesSub: "跨模組直接操控與執行",
    feedbackLabel: "即時介面狀態、校驗結果與視覺化驗證回饋回傳",
  },
};

const TARGET_MODULES = [
  { label: "Project", Icon: Network },
  { label: "Drawing", Icon: FileText },
  { label: "Metrology", Icon: DraftingCompass },
  { label: "Measurement", Icon: Ruler },
];

function HorizontalConnector() {
  return (
    <div
      aria-hidden="true"
      className="hidden items-center justify-center lg:flex"
    >
      <svg
        width="44"
        height="16"
        viewBox="0 0 44 16"
        fill="none"
        className="text-border-focus"
      >
        <line
          x1="2"
          y1="8"
          x2="38"
          y2="8"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeDasharray="4 4"
          className="qone-flow-dash"
        />
        <path
          d="M34 3.5L39.5 8L34 12.5"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function VerticalConnector() {
  return (
    <div
      aria-hidden="true"
      className="flex items-center justify-center py-1 lg:hidden"
    >
      <svg
        width="16"
        height="28"
        viewBox="0 0 16 28"
        fill="none"
        className="text-border-focus"
      >
        <line
          x1="8"
          y1="2"
          x2="8"
          y2="23"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeDasharray="4 4"
          className="qone-flow-dash"
        />
        <path
          d="M3.5 19L8 24.5L12.5 19"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export function AiMcpArchitectureDiagram({ locale }: { locale: SiteLocale }) {
  const copy =
    locale === "zh-CN"
      ? DIAGRAM_COPY["zh-CN"]
      : locale === "zh-TW"
        ? DIAGRAM_COPY["zh-TW"]
        : DIAGRAM_COPY.en;

  return (
    <div className="w-full rounded-2xl border border-border-subtle bg-surface-chrome/80 p-5 backdrop-blur-sm sm:p-8">
      {/* Main 4-stage pipeline */}
      <div className="grid grid-cols-1 items-stretch gap-2 lg:grid-cols-[1fr_44px_0.9fr_44px_1.05fr_44px_1fr] lg:gap-0">
        {/* Stage 1: AI Clients */}
        <div className="flex flex-col justify-between rounded-xl border border-border-control bg-surface-canvas p-5">
          <div>
            <div className="flex items-center gap-2 text-ink-primary">
              <Bot className="h-4 w-4 text-ink-muted" />
              <span className="text-sm font-semibold">{copy.clientsLabel}</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              {copy.clientsSub}
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {copy.clientsTags.map((tag) => (
              <span
                key={tag}
                className="rounded border border-border-subtle bg-surface-chrome px-2 py-0.5 font-mono text-[10px] text-ink-secondary"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>

        <HorizontalConnector />
        <VerticalConnector />

        {/* Stage 2: MCP Protocol */}
        <div className="flex flex-col justify-between rounded-xl border border-border-control bg-surface-canvas p-5">
          <div>
            <div className="flex items-center gap-2 text-ink-primary">
              <Terminal className="h-4 w-4 text-ink-muted" />
              <span className="text-sm font-semibold">{copy.protocolLabel}</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              {copy.protocolSub}
            </p>
          </div>
          <div className="mt-4">
            <span className="inline-block rounded border border-border-subtle bg-surface-chrome px-2.5 py-1 font-mono text-[10px] text-ink-primary">
              {copy.protocolBadge}
            </span>
          </div>
        </div>

        <HorizontalConnector />
        <VerticalConnector />

        {/* Stage 3: Q-One MCP Engine */}
        <div className="flex flex-col justify-between rounded-xl border border-border-control bg-surface-canvas p-5">
          <div>
            <div className="flex items-center gap-2 text-ink-primary">
              <Cpu className="h-4 w-4 text-ink-muted" />
              <span className="text-sm font-semibold">{copy.engineLabel}</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              {copy.engineSub}
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {copy.engineTags.map((tag) => (
              <span
                key={tag}
                className="rounded border border-border-subtle bg-surface-chrome px-2 py-0.5 font-mono text-[10px] text-ink-secondary"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>

        <HorizontalConnector />
        <VerticalConnector />

        {/* Stage 4: Q-One Desktop Modules */}
        <div className="flex flex-col justify-between rounded-xl border border-border-control bg-surface-canvas p-5">
          <div>
            <span className="text-sm font-semibold text-ink-primary">
              {copy.modulesLabel}
            </span>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
              {copy.modulesSub}
            </p>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-1.5">
            {TARGET_MODULES.map(({ label, Icon }) => (
              <div
                key={label}
                className="flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-chrome px-2.5 py-1.5 text-[11px] font-medium text-ink-primary"
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                <span className="truncate">{label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bidirectional return feedback loop */}
      <div className="mt-5 flex items-center gap-3 rounded-xl border border-dashed border-border-subtle bg-surface-canvas/50 px-4 py-2.5">
        <svg
          aria-hidden="true"
          width="28"
          height="12"
          viewBox="0 0 28 12"
          fill="none"
          className="shrink-0 text-ink-subtle"
        >
          <path
            d="M7 2L2 6L7 10"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1="3"
            y1="6"
            x2="26"
            y2="6"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeDasharray="3 3"
            className="qone-flow-dash"
          />
        </svg>
        <span className="font-mono text-[11px] text-ink-muted">
          {copy.feedbackLabel}
        </span>
      </div>
    </div>
  );
}
