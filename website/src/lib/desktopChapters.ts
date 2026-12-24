import type { SiteLocale } from "./i18n";

export type ChapterId =
  | "project"
  | "drawing"
  | "metrology"
  | "measurement"
  | "ai-ready";
export type ChapterAccent = "emerald" | "blue" | "cyan" | "amber";
export type ChapterIconName =
  | "network"
  | "file-text"
  | "drafting-compass"
  | "ruler"
  | "sparkles"
  | "folder-kanban"
  | "users"
  | "shield-check";

export interface ChapterMediaAsset {
  kind: "image" | "video";
  src: string;
  poster?: string;
  filename: string;
  alt: string;
}

export interface ChapterBeat {
  id: string;
  badge: string;
  title: string;
  description: string;
  media: ChapterMediaAsset;
}

export interface MetrologyPillar {
  code: string;
  title: string;
  description: string;
}

export interface ShowcaseChapter {
  id: string;
  index: string;
  label: string;
  icon?: ChapterIconName;
  accent: ChapterAccent;
  tagline: string;
  summary: string;
  heroMedia?: ChapterMediaAsset;
  customVisual?: "ai-mcp-architecture";
  beats: ChapterBeat[];
  placeholder?: boolean;
  placeholderBadge?: string;
  placeholderPillars?: MetrologyPillar[];
}

export type DesktopChapter = ShowcaseChapter;

export interface DesktopShowcaseCopy {
  exploreLabel: string;
  scrollHint: string;
  backToTop: string;
  heroTickLabel: string;
  mediaPendingLabel: string;
  clickToFocusHint: string;
  playLabel: string;
  pauseLabel: string;
}

const SHOWCASE_COPY: Record<"en" | "zh-CN" | "zh-TW", DesktopShowcaseCopy> = {
  en: {
    exploreLabel: "Explore Modules",
    scrollHint: "Scroll to enter 01 Project",
    backToTop: "Top",
    heroTickLabel: "Desktop",
    mediaPendingLabel: "Framework Preview · Media in progress",
    clickToFocusHint: "Scroll continuously or click a step",
    playLabel: "Play",
    pauseLabel: "Pause",
  },
  "zh-CN": {
    exploreLabel: "点击章节了解详情",
    scrollHint: "向下滚动进入 01 Project",
    backToTop: "顶部",
    heroTickLabel: "首页",
    mediaPendingLabel: "框架预览 · 演示资料持续完善中",
    clickToFocusHint: "无级滚动浏览，或点击条目切换画面",
    playLabel: "播放",
    pauseLabel: "暂停",
  },
  "zh-TW": {
    exploreLabel: "點擊章節了解詳情",
    scrollHint: "向下捲動進入 01 Project",
    backToTop: "頂部",
    heroTickLabel: "首頁",
    mediaPendingLabel: "框架預覽 · 示範資料持續完善中",
    clickToFocusHint: "無級捲動瀏覽，或點擊項目切換畫面",
    playLabel: "播放",
    pauseLabel: "暫停",
  },
};

const CHAPTERS_EN: DesktopChapter[] = [
  {
    id: "project",
    index: "01",
    label: "Project",
    accent: "emerald",
    tagline: "Part BOM & Upstream-Downstream Graph",
    summary:
      "Organize assemblies, sub-parts, and revision trees in a visual node graph—keeping drawings, annotsets, and measurement plans anchored to every part.",
    heroMedia: {
      kind: "image",
      src: "./media/project.png",
      filename: "project.png",
      alt: "Q-One Project workspace showing assembly and part BOM graph",
    },
    beats: [
      {
        id: "project-bom",
        badge: "BOM Graph",
        title: "Create & Link Part Hierarchies",
        description:
          "Build multi-level BOM structures, connect upstream assemblies to downstream parts, and activate any node to inspect its drawings and dimensions.",
        media: {
          kind: "video",
          src: "./media/project-bom.mp4",
          poster: "./media/project.png",
          filename: "project-bom.mp4",
          alt: "Creating and linking BOM parts with upstream/downstream relationships",
        },
      },
    ],
  },
  {
    id: "drawing",
    index: "02",
    label: "Drawing",
    accent: "blue",
    tagline: "PDF Ballooning, Cross-Links & Revision Diff",
    summary:
      "Balloon engineering drawings with precision, jump across dimensions in milliseconds, link GD&T and datums, and compare drawing revisions side-by-side.",
    heroMedia: {
      kind: "image",
      src: "./media/drawing.png",
      filename: "drawing.png",
      alt: "Q-One Drawing workspace with PDF engineering drawing and ballooned dimensions",
    },
    beats: [
      {
        id: "drawing-jump-search",
        badge: "Navigation",
        title: "Instant Dimension Jump & Search",
        description:
          "Filter by ID, tolerance, or keyword and jump straight to the exact ballooned region on multi-page engineering PDFs.",
        media: {
          kind: "video",
          src: "./media/drawing-jump-search.mp4",
          poster: "./media/drawing.png",
          filename: "drawing-jump-search.mp4",
          alt: "Fast dimension search and jumping across PDF drawing pages",
        },
      },
      {
        id: "drawing-links-1",
        badge: "Relations I",
        title: "Bidirectional Annotation Links",
        description:
          "Connect GD&T feature control frames, datums, points, and notes so selecting one immediately highlights every related callout.",
        media: {
          kind: "video",
          src: "./media/drawing-links-1.mp4",
          poster: "./media/drawing.png",
          filename: "drawing-links-1.mp4",
          alt: "Linking related annotations on an engineering drawing",
        },
      },
      {
        id: "drawing-links-2",
        badge: "Relations II",
        title: "Structured List & Cross-Reference",
        description:
          "Switch seamlessly between visual PDF markup and the structured annotation table to audit linked points, notes, and tolerances.",
        media: {
          kind: "video",
          src: "./media/drawing-links-2.mp4",
          poster: "./media/drawing-listview.png",
          filename: "drawing-links-2.mp4",
          alt: "Cross-referencing linked annotations across drawing views",
        },
      },
      {
        id: "drawing-listview",
        badge: "Table View",
        title: "Full Dimension & GD&T Ledger",
        description:
          "Inspect Linear, GD&T, Requirement, Point, Datum, and Note entries in a unified monochrome table with batch editing.",
        media: {
          kind: "image",
          src: "./media/drawing-listview.png",
          filename: "drawing-listview.png",
          alt: "Q-One Drawing structured list view of Linear and GD&T annotations",
        },
      },
      {
        id: "drawing-compare",
        badge: "Diff Engine",
        title: "Side-by-Side Revision Comparison",
        description:
          "Diff any two annotsets or drawing versions with semantic +, ~, and - markers and synchronized PDF pan/zoom.",
        media: {
          kind: "video",
          src: "./media/drawing-compare.mp4",
          poster: "./media/drawing-compare.png",
          filename: "drawing-compare.mp4",
          alt: "Comparing two drawing versions side-by-side in Q-One",
        },
      },
      {
        id: "drawing-display",
        badge: "Viewport",
        title: "Flexible PDF Display Controls",
        description:
          "Tune contrast, inversion, balloon visibility, and layer overlays on the fly for comfortable inspection under any lighting.",
        media: {
          kind: "video",
          src: "./media/drawing-display.mp4",
          poster: "./media/drawing.png",
          filename: "drawing-display.mp4",
          alt: "Adjusting PDF drawing display effects and overlays",
        },
      },
    ],
  },
  {
    id: "metrology",
    index: "03",
    label: "Metrology",
    accent: "cyan",
    tagline: "Inspection Planning, Gaging & MTD Architecture",
    summary:
      "Bridge engineering intent with shop-floor execution—defining measurement methods, fixture assignments, and variable/attribute rules before data collection begins.",
    heroMedia: {
      kind: "image",
      src: "./media/metrology.png",
      filename: "metrology.png",
      alt: "Q-One Metrology workspace showing inspection planning and MTD figure definition",
    },
    beats: [],
    placeholderPillars: [
      {
        code: "MTD-01",
        title: "Inspection Plan & Sequence",
        description:
          "Map ballooned drawing dimensions directly into ordered metrology operations and sampling frequencies.",
      },
      {
        code: "MTD-02",
        title: "Gage & Fixture Assignment",
        description:
          "Pair each characteristic with CMM programs, optical scopes, calipers, or dedicated fixtures.",
      },
      {
        code: "MTD-03",
        title: "Variable & Attribute Rules",
        description:
          "Configure numeric tolerances, pass/fail criteria, and gage repeatability rules per inspection plan.",
      },
      {
        code: "MTD-04",
        title: "Shop-Floor Alignment",
        description:
          "Synchronize approved metrology plans with downstream Measurement workbooks and SFC stations.",
      },
    ],
  },
  {
    id: "measurement",
    index: "04",
    label: "Measurement",
    accent: "amber",
    tagline: "FAI, CPK & Live Statistical Control",
    summary:
      "Capture sample readings in a keyboard-first spreadsheet, scope characteristics dynamically, and track Cp, Cpk, yield, and bell curves alongside the original drawing.",
    heroMedia: {
      kind: "image",
      src: "./media/measurement.png",
      filename: "measurement.png",
      alt: "Q-One Measurement workspace with CPK statistics and drawing preview",
    },
    beats: [
      {
        id: "measurement-scope",
        badge: "Scope Filter",
        title: "Dynamic Characteristic Scoping",
        description:
          "Narrow inspection columns by kind (Linear, GD&T), type (CTQ, SPC, STD), or drawing page without losing recorded data.",
        media: {
          kind: "image",
          src: "./media/measurement-scope.png",
          filename: "measurement-scope.png",
          alt: "Measurement Scope tab filtering dimensions by kind, type, and page",
        },
      },
      {
        id: "measurement-cpk",
        badge: "SPC / CPK",
        title: "Real-Time CPK & Drawing Context",
        description:
          "Select any column to view LSL/USL limits, Cp/Cpk capability indices, yield estimates, and the exact drawing callout side-by-side.",
        media: {
          kind: "image",
          src: "./media/measurement.png",
          filename: "measurement.png",
          alt: "Measurement spreadsheet with live CPK statistics and drawing preview",
        },
      },
    ],
  },
  {
    id: "ai-ready",
    index: "05",
    label: "AI Ready",
    accent: "blue",
    tagline: "Native MCP Control for End-to-End Automation",
    summary:
      "Connect any MCP-compatible AI agent directly to Q-One Desktop to inspect drawings, manage annotsets, compare revisions, and automate quality workflows in real time.",
    customVisual: "ai-mcp-architecture",
    beats: [],
  },
];

const CHAPTERS_ZH_CN: DesktopChapter[] = [
  {
    id: "project",
    index: "01",
    label: "Project",
    accent: "emerald",
    tagline: "料件 BOM 与上下游关系图谱",
    summary:
      "以可视化节点图谱组织总成、子件与版本树，将图纸、标注集与测量计划牢牢锚定到每一个料件。",
    heroMedia: {
      kind: "image",
      src: "./media/project.png",
      filename: "project.png",
      alt: "Q-One Project 工作区展示总成与子件 BOM 节点关系图",
    },
    beats: [
      {
        id: "project-bom",
        badge: "BOM 图谱",
        title: "创建和管理料件 BOM 并构建上下游关系",
        description:
          "构建多层级 BOM 结构，连接上游总成与下游零件，双击或激活任意节点即可切换对应的图纸与尺寸空间。",
        media: {
          kind: "video",
          src: "./media/project-bom.mp4",
          poster: "./media/project.png",
          filename: "project-bom.mp4",
          alt: "创建和管理料件 BOM 并构建上下游关系演示视频",
        },
      },
    ],
  },
  {
    id: "drawing",
    index: "02",
    label: "Drawing",
    accent: "blue",
    tagline: "PDF 图纸标注、关联网络与版本对比",
    summary:
      "高精度完成工程图纸气泡标注，在海量尺寸间毫秒级检索与转跳，建立 GD&T 与基准关联，并支持跨版本并排对比。",
    heroMedia: {
      kind: "image",
      src: "./media/drawing.png",
      filename: "drawing.png",
      alt: "Q-One Drawing 工作区展示 PDF 工程图纸与气泡标注",
    },
    beats: [
      {
        id: "drawing-jump-search",
        badge: "快速检索",
        title: "在不同尺寸间快速转跳与搜索",
        description:
          "按编号、公差或关键字即时过滤，在多页 PDF 工程图纸中一键定位并聚焦到对应气泡区域。",
        media: {
          kind: "video",
          src: "./media/drawing-jump-search.mp4",
          poster: "./media/drawing.png",
          filename: "drawing-jump-search.mp4",
          alt: "在不同尺寸间快速转跳与搜索演示视频",
        },
      },
      {
        id: "drawing-links-1",
        badge: "关联网络 I",
        title: "标注之间的双向关联",
        description:
          "将形位公差、基准、测点与技术要求互相绑定，选中任一标注即可高亮其关联上下文。",
        media: {
          kind: "video",
          src: "./media/drawing-links-1.mp4",
          poster: "./media/drawing.png",
          filename: "drawing-links-1.mp4",
          alt: "标注之间存在相互关联演示视频 1",
        },
      },
      {
        id: "drawing-links-2",
        badge: "关联网络 II",
        title: "跨视图与结构化列表联动",
        description:
          "在图纸画布与结构化标注列表间无缝协同，清晰追踪关联测点、备注与公差要求。",
        media: {
          kind: "video",
          src: "./media/drawing-links-2.mp4",
          poster: "./media/drawing-listview.png",
          filename: "drawing-links-2.mp4",
          alt: "标注之间存在相互关联演示视频 2",
        },
      },
      {
        id: "drawing-listview",
        badge: "列表视图",
        title: "全量尺寸与 GD&T 结构化台账",
        description:
          "在统一的高对比度表格中集中检视 Linear、GD&T、Requirement、Point、Datum 与 Note，支持高效批量编辑。",
        media: {
          kind: "image",
          src: "./media/drawing-listview.png",
          filename: "drawing-listview.png",
          alt: "Q-One Drawing 结构化列表视图截图",
        },
      },
      {
        id: "drawing-compare",
        badge: "版本对比",
        title: "在不同版本之间进行并排对比",
        description:
          "以语义化的 + / ~ / - 标记直观呈现版本差异，并支持双侧 PDF 图纸同步平移与缩放。",
        media: {
          kind: "video",
          src: "./media/drawing-compare.mp4",
          poster: "./media/drawing-compare.png",
          filename: "drawing-compare.mp4",
          alt: "在不同版本之间进行对比演示视频",
        },
      },
      {
        id: "drawing-display",
        badge: "显示控制",
        title: "自由调整 PDF 图纸的显示效果",
        description:
          "随时调节反色、对比度、气泡可见性与图层叠加效果，适应不同图纸底色与审图环境。",
        media: {
          kind: "video",
          src: "./media/drawing-display.mp4",
          poster: "./media/drawing.png",
          filename: "drawing-display.mp4",
          alt: "自由调整 PDF 图纸显示效果演示视频",
        },
      },
    ],
  },
  {
    id: "metrology",
    index: "03",
    label: "Metrology",
    accent: "cyan",
    tagline: "检测规划、量具配置与 MTD 架构",
    summary:
      "连接工程设计意图与车间现场执行——在采集数据前完成测量方法、治具量具分配与变量/属性规则定义。",
    heroMedia: {
      kind: "image",
      src: "./media/metrology.png",
      filename: "metrology.png",
      alt: "Q-One Metrology 工作区展示检测规划与 MTD 图示定义",
    },
    beats: [],
    placeholderPillars: [
      {
        code: "MTD-01",
        title: "检测计划与工序编排",
        description:
          "将图纸气泡尺寸直接映射为有序的测量工序、抽检频次与检验规范。",
      },
      {
        code: "MTD-02",
        title: "量具与治具分配",
        description:
          "为每个特性项绑定三坐标程序、影像仪、卡尺或专用检具。",
      },
      {
        code: "MTD-03",
        title: "变量与属性判定规则",
        description:
          "按检测计划灵活配置数值公差、合格判定标准与重复性规则。",
      },
      {
        code: "MTD-04",
        title: "测量工作簿与现场对齐",
        description:
          "将确认后的测量方案无缝同步至下游 Measurement 数据表与 SFC 工位。",
      },
    ],
  },
  {
    id: "measurement",
    index: "04",
    label: "Measurement",
    accent: "amber",
    tagline: "FAI 首件、CPK 过程能力与实时统计",
    summary:
      "在键盘优先的电子表格中录入实测数据，按维度动态筛选测量范围，并结合原始图纸视图实时计算 Cp、Cpk 与良率分布。",
    heroMedia: {
      kind: "image",
      src: "./media/measurement.png",
      filename: "measurement.png",
      alt: "Q-One Measurement 工作区展示 CPK 统计与图纸联动预览",
    },
    beats: [
      {
        id: "measurement-scope",
        badge: "测量范围",
        title: "按类型与页码动态筛选 Scope",
        description:
          "按尺寸分类（Linear / GD&T）、重要度（CTQ / SPC / STD）或图纸页码快速勾选测量列，同时完整保留历史实测数据。",
        media: {
          kind: "image",
          src: "./media/measurement-scope.png",
          filename: "measurement-scope.png",
          alt: "Measurement Scope 筛选面板截图",
        },
      },
      {
        id: "measurement-cpk",
        badge: "SPC / CPK",
        title: "实时 CPK 统计与图纸联动预览",
        description:
          "选中任意尺寸列，右侧即时呈现 LSL/USL 上下限、Cp/Cpk 指标、良率预估与对应的图纸局部截图。",
        media: {
          kind: "image",
          src: "./media/measurement.png",
          filename: "measurement.png",
          alt: "Measurement 实测表格与 CPK 统计面板截图",
        },
      },
    ],
  },
  {
    id: "ai-ready",
    index: "05",
    label: "AI Ready",
    accent: "blue",
    tagline: "原生 MCP 协议，让 AI 直接操控 Q-One 实现自动化",
    summary:
      "通过内置 MCP 服务将任意兼容 AI 助手直接接入 Q-One Desktop，自动完成图纸标注、版本对比、检测规划与测量数据流转。",
    customVisual: "ai-mcp-architecture",
    beats: [],
  },
];

const CHAPTERS_ZH_TW: DesktopChapter[] = [
  {
    id: "project",
    index: "01",
    label: "Project",
    accent: "emerald",
    tagline: "料件 BOM 與上下游關係圖譜",
    summary:
      "以視覺化節點圖譜組織總成、子件與版本樹，將圖紙、標註集與量測計畫牢牢錨定到每一個料件。",
    heroMedia: {
      kind: "image",
      src: "./media/project.png",
      filename: "project.png",
      alt: "Q-One Project 工作區展示總成與子件 BOM 節點關係圖",
    },
    beats: [
      {
        id: "project-bom",
        badge: "BOM 圖譜",
        title: "建立與管理料件 BOM 並構建上下游關係",
        description:
          "建構多層級 BOM 結構，連接上游總成與下游零件，雙擊或啟用任意節點即可切換對應的圖紙與尺寸空間。",
        media: {
          kind: "video",
          src: "./media/project-bom.mp4",
          poster: "./media/project.png",
          filename: "project-bom.mp4",
          alt: "建立與管理料件 BOM 並構建上下游關係示範影片",
        },
      },
    ],
  },
  {
    id: "drawing",
    index: "02",
    label: "Drawing",
    accent: "blue",
    tagline: "PDF 圖紙標註、關聯網路與版本對比",
    summary:
      "高精度完成工程圖紙氣泡標註，在海量尺寸間毫秒級檢索與跳轉，建立 GD&T 與基準關聯，並支援跨版本並排對比。",
    heroMedia: {
      kind: "image",
      src: "./media/drawing.png",
      filename: "drawing.png",
      alt: "Q-One Drawing 工作區展示 PDF 工程圖紙與氣泡標註",
    },
    beats: [
      {
        id: "drawing-jump-search",
        badge: "快速檢索",
        title: "在不同尺寸間快速跳轉與搜尋",
        description:
          "依編號、公差或關鍵字即時過濾，在多頁 PDF 工程圖紙中一鍵定位並聚焦到對應氣泡區域。",
        media: {
          kind: "video",
          src: "./media/drawing-jump-search.mp4",
          poster: "./media/drawing.png",
          filename: "drawing-jump-search.mp4",
          alt: "在不同尺寸間快速跳轉與搜尋示範影片",
        },
      },
      {
        id: "drawing-links-1",
        badge: "關聯網路 I",
        title: "標註之間的雙向關聯",
        description:
          "將幾何公差、基準、測點與技術要求互相綁定，選取任一標註即可高亮其關聯上下文。",
        media: {
          kind: "video",
          src: "./media/drawing-links-1.mp4",
          poster: "./media/drawing.png",
          filename: "drawing-links-1.mp4",
          alt: "標註之間存在相互關聯示範影片 1",
        },
      },
      {
        id: "drawing-links-2",
        badge: "關聯網路 II",
        title: "跨視圖與結構化列表聯動",
        description:
          "在圖紙畫布與結構化標註列表間無縫協同，清晰追蹤關聯測點、備註與公差要求。",
        media: {
          kind: "video",
          src: "./media/drawing-links-2.mp4",
          poster: "./media/drawing-listview.png",
          filename: "drawing-links-2.mp4",
          alt: "標註之間存在相互關聯示範影片 2",
        },
      },
      {
        id: "drawing-listview",
        badge: "列表視圖",
        title: "全量尺寸與 GD&T 結構化台帳",
        description:
          "在統一的高對比表格中集中檢視 Linear、GD&T、Requirement、Point、Datum 與 Note，支援高效批次編輯。",
        media: {
          kind: "image",
          src: "./media/drawing-listview.png",
          filename: "drawing-listview.png",
          alt: "Q-One Drawing 結構化列表視圖截圖",
        },
      },
      {
        id: "drawing-compare",
        badge: "版本對比",
        title: "在不同版本之間進行並排對比",
        description:
          "以語意化的 + / ~ / - 標記直覺呈現版本差異，並支援雙側 PDF 圖紙同步平移與縮放。",
        media: {
          kind: "video",
          src: "./media/drawing-compare.mp4",
          poster: "./media/drawing-compare.png",
          filename: "drawing-compare.mp4",
          alt: "在不同版本之間進行對比示範影片",
        },
      },
      {
        id: "drawing-display",
        badge: "顯示控制",
        title: "自由調整 PDF 圖紙的顯示效果",
        description:
          "隨時調節反色、對比度、氣泡可見性與圖層疊加效果，適應不同圖紙底色與審圖環境。",
        media: {
          kind: "video",
          src: "./media/drawing-display.mp4",
          poster: "./media/drawing.png",
          filename: "drawing-display.mp4",
          alt: "自由調整 PDF 圖紙顯示效果示範影片",
        },
      },
    ],
  },
  {
    id: "metrology",
    index: "03",
    label: "Metrology",
    accent: "cyan",
    tagline: "量測規劃、量具配置與 MTD 架構",
    summary:
      "連接工程設計意圖與現場執行——在採集數據前完成量測方法、治具量具分配與變數/屬性規則定義。",
    heroMedia: {
      kind: "image",
      src: "./media/metrology.png",
      filename: "metrology.png",
      alt: "Q-One Metrology 工作區展示量測規劃與 MTD 圖示定義",
    },
    beats: [],
    placeholderPillars: [
      {
        code: "MTD-01",
        title: "量測計畫與工序編排",
        description:
          "將圖紙氣泡尺寸直接映射為有序的量測工序、抽檢頻次與檢驗規範。",
      },
      {
        code: "MTD-02",
        title: "量具與治具分配",
        description:
          "為每個特性項綁定三次元程式、影像儀、卡尺或專用檢具。",
      },
      {
        code: "MTD-03",
        title: "變數與屬性判定規則",
        description:
          "依量測計畫靈活配置數值公差、合格判定標準與重複性規則。",
      },
      {
        code: "MTD-04",
        title: "量測工作簿與現場對齊",
        description:
          "將確認後的量測方案無縫同步至下游 Measurement 數據表與 SFC 工位。",
      },
    ],
  },
  {
    id: "measurement",
    index: "04",
    label: "Measurement",
    accent: "amber",
    tagline: "FAI 首件、CPK 製程能力與即時統計",
    summary:
      "在鍵盤優先的試算表中錄入實測數據，依維度動態篩選量測範圍，並結合原始圖紙視圖即時計算 Cp、Cpk 與良率分佈。",
    heroMedia: {
      kind: "image",
      src: "./media/measurement.png",
      filename: "measurement.png",
      alt: "Q-One Measurement 工作區展示 CPK 統計與圖紙聯動預覽",
    },
    beats: [
      {
        id: "measurement-scope",
        badge: "量測範圍",
        title: "依類型與頁碼動態篩選 Scope",
        description:
          "依尺寸分類（Linear / GD&T）、重要度（CTQ / SPC / STD）或圖紙頁碼快速勾選量測欄，同時完整保留歷史實測數據。",
        media: {
          kind: "image",
          src: "./media/measurement-scope.png",
          filename: "measurement-scope.png",
          alt: "Measurement Scope 篩選面板截圖",
        },
      },
      {
        id: "measurement-cpk",
        badge: "SPC / CPK",
        title: "即時 CPK 統計與圖紙聯動預覽",
        description:
          "選取任意尺寸欄，右側即時呈現 LSL/USL 上下限、Cp/Cpk 指標、良率預估與對應的圖紙局部截圖。",
        media: {
          kind: "image",
          src: "./media/measurement.png",
          filename: "measurement.png",
          alt: "Measurement 實測表格與 CPK 統計面板截圖",
        },
      },
    ],
  },
  {
    id: "ai-ready",
    index: "05",
    label: "AI Ready",
    accent: "blue",
    tagline: "原生 MCP 協議，讓 AI 直接操控 Q-One 實現自動化",
    summary:
      "透過內建 MCP 服務將任意相容 AI 助手直接接入 Q-One Desktop，自動完成圖紙標註、版本對比、量測規劃與量測數據流轉。",
    customVisual: "ai-mcp-architecture",
    beats: [],
  },
];

export function getDesktopChapters(locale: SiteLocale): DesktopChapter[] {
  if (locale === "zh-CN") return CHAPTERS_ZH_CN;
  if (locale === "zh-TW") return CHAPTERS_ZH_TW;
  return CHAPTERS_EN;
}

export function getDesktopShowcaseCopy(
  locale: SiteLocale,
): DesktopShowcaseCopy {
  if (locale === "zh-CN") return SHOWCASE_COPY["zh-CN"];
  if (locale === "zh-TW") return SHOWCASE_COPY["zh-TW"];
  return SHOWCASE_COPY.en;
}

export function getDesktopTeamCard(locale: SiteLocale): {
  label: string;
  tagline: string;
} {
  if (locale === "zh-CN") {
    return {
      label: "团队协作",
      tagline: "前往 Q-One Server，了解云端项目托管与多人协作",
    };
  }
  if (locale === "zh-TW") {
    return {
      label: "團隊協作",
      tagline: "前往 Q-One Server，了解雲端專案託管與多人協作",
    };
  }
  return {
    label: "Team Collaboration",
    tagline: "Explore Q-One Server for cloud hosting & multi-user access",
  };
}

const SERVER_CHAPTERS_EN: ShowcaseChapter[] = [
  {
    id: "server-projects",
    index: "01",
    label: "Project Management",
    icon: "folder-kanban",
    accent: "blue",
    tagline: "Hosted .qone Projects & Granular Part RBAC",
    summary:
      "Create new cloud workspaces or import existing .qone archives, then assign read-only access or per-module admin roles down to individual BOM parts.",
    heroMedia: {
      kind: "image",
      src: "./media/server-project-upload.png",
      filename: "server-project-upload.png",
      alt: "Q-One Server Projects page with New Project and Import .qone actions",
    },
    beats: [
      {
        id: "server-project-upload",
        badge: "Projects",
        title: "Create or Upload .qone Archives",
        description:
          "Manage hosted projects with live storage footprints, member counts, and one-click .qone import/export.",
        media: {
          kind: "image",
          src: "./media/server-project-upload.png",
          filename: "server-project-upload.png",
          alt: "Q-One Server hosted projects list",
        },
      },
      {
        id: "server-project-permissions",
        badge: "Permissions",
        title: "Per-Part & Per-Module Access Control",
        description:
          "Grant Part Access, Part Admin, Drawing, Annotset, Metrology, or Measurement Admin permissions with optional downstream inheritance.",
        media: {
          kind: "image",
          src: "./media/server-project-permissions.png",
          filename: "server-project-permissions.png",
          alt: "Q-One Server Part Tree & Access granular permission panel",
        },
      },
    ],
  },
  {
    id: "server-users-teams",
    index: "02",
    label: "User & Team Management",
    icon: "users",
    accent: "emerald",
    tagline: "Directory, Roles & Nested Organizational Teams",
    summary:
      "Provision accounts with clear role badges and organize engineers into nested teams that mirror real-world manufacturing departments.",
    heroMedia: {
      kind: "image",
      src: "./media/server-users.png",
      filename: "server-users.png",
      alt: "Q-One Server Users management view",
    },
    beats: [
      {
        id: "server-users",
        badge: "Users",
        title: "Intuitive User Directory",
        description:
          "Create, inspect, and manage user accounts, server roles, and active status in a single clean directory.",
        media: {
          kind: "image",
          src: "./media/server-users.png",
          filename: "server-users.png",
          alt: "Q-One Server user management interface",
        },
      },
      {
        id: "server-teams",
        badge: "Teams",
        title: "Nested Teams & Sub-Teams",
        description:
          "Build hierarchical organizational teams (e.g. Dev Team → QE / PD / PM) and assign members in seconds.",
        media: {
          kind: "image",
          src: "./media/server-teams.png",
          filename: "server-teams.png",
          alt: "Q-One Server hierarchical team management interface",
        },
      },
    ],
  },
  {
    id: "server-security",
    index: "03",
    label: "Server & Security",
    icon: "shield-check",
    accent: "amber",
    tagline: "E2EE Identity, Live Sessions & System Controls",
    summary:
      "Monitor CPU, memory, disk, and Ed25519 identity fingerprints in real time, audit active client sessions, and enforce server security policies.",
    heroMedia: {
      kind: "image",
      src: "./media/server-status.png",
      filename: "server-status.png",
      alt: "Q-One Server status, resource metrics, and E2EE identity fingerprint",
    },
    beats: [
      {
        id: "server-status",
        badge: "Status",
        title: "Live Health & E2EE Identity",
        description:
          "Track runtime uptime, CPU/memory/disk usage, listening endpoints, and the server's Ed25519 identity fingerprint.",
        media: {
          kind: "image",
          src: "./media/server-status.png",
          filename: "server-status.png",
          alt: "Q-One Server Status page",
        },
      },
      {
        id: "server-sessions",
        badge: "Sessions",
        title: "Active Session Management",
        description:
          "Inspect connected desktop and web sessions with device metadata and revoke access immediately when needed.",
        media: {
          kind: "image",
          src: "./media/server-sessions.png",
          filename: "server-sessions.png",
          alt: "Q-One Server Session Management page",
        },
      },
      {
        id: "server-settings",
        badge: "Settings",
        title: "Security & Server Configuration",
        description:
          "Configure encryption, authentication, and server runtime policies from a centralized control panel.",
        media: {
          kind: "image",
          src: "./media/server-settings.png",
          filename: "server-settings.png",
          alt: "Q-One Server Settings page",
        },
      },
    ],
  },
];

const SERVER_CHAPTERS_ZH_CN: ShowcaseChapter[] = [
  {
    id: "server-projects",
    index: "01",
    label: "项目管理",
    icon: "folder-kanban",
    accent: "blue",
    tagline: "云端 .qone 项目托管与精细化权限控制",
    summary:
      "支持新建云端项目或直接导入现有 .qone 工程包，并可沿 BOM 结构逐级配置零件可见性与各模块管理员权限。",
    heroMedia: {
      kind: "image",
      src: "./media/server-project-upload.png",
      filename: "server-project-upload.png",
      alt: "Q-One Server 项目列表与新建/导入 .qone 界面",
    },
    beats: [
      {
        id: "server-project-upload",
        badge: "项目托管",
        title: "创建项目或导入 .qone 工程包",
        description:
          "集中查看托管项目、存储占用与成员数量，支持一键导入 .qone 文件或导出离线归档。",
        media: {
          kind: "image",
          src: "./media/server-project-upload.png",
          filename: "server-project-upload.png",
          alt: "Q-One Server 项目列表界面",
        },
      },
      {
        id: "server-project-permissions",
        badge: "权限控制",
        title: "面向零件与模块的细致权限管理",
        description:
          "围绕 Part Tree 精细分配 Part Access、Part Admin、Drawing、Annotset、Metrology 与 Measurement 管理权限，并支持一键向下游继承。",
        media: {
          kind: "image",
          src: "./media/server-project-permissions.png",
          filename: "server-project-permissions.png",
          alt: "Q-One Server 零件树与精细权限控制面板",
        },
      },
    ],
  },
  {
    id: "server-users-teams",
    index: "02",
    label: "用户与团队管理",
    icon: "users",
    accent: "emerald",
    tagline: "直观的用户目录与多层级组织团队",
    summary:
      "清晰管理成员账号与服务端角色，并按真实研发与制造组织架构创建可嵌套的团队与子团队。",
    heroMedia: {
      kind: "image",
      src: "./media/server-users.png",
      filename: "server-users.png",
      alt: "Q-One Server 用户管理界面",
    },
    beats: [
      {
        id: "server-users",
        badge: "用户管理",
        title: "直观的用户管理",
        description:
          "在一个简洁列表中完成成员创建、角色分配与账号状态维护。",
        media: {
          kind: "image",
          src: "./media/server-users.png",
          filename: "server-users.png",
          alt: "Q-One Server 用户目录界面",
        },
      },
      {
        id: "server-teams",
        badge: "团队管理",
        title: "创建和管理多层级团队",
        description:
          "支持父子级团队嵌套（如 Dev Team → QE / PD / PM），快速将成员编入对应业务小组。",
        media: {
          kind: "image",
          src: "./media/server-teams.png",
          filename: "server-teams.png",
          alt: "Q-One Server 团队与子团队管理界面",
        },
      },
    ],
  },
  {
    id: "server-security",
    index: "03",
    label: "服务状态与安全",
    icon: "shield-check",
    accent: "amber",
    tagline: "E2EE 身份指纹、会话审计与系统配置",
    summary:
      "实时掌握服务端 CPU、内存、磁盘与 Ed25519 身份指纹，审计并管理在线会话，统一配置安全策略。",
    heroMedia: {
      kind: "image",
      src: "./media/server-status.png",
      filename: "server-status.png",
      alt: "Q-One Server 运行状态与 E2EE 身份指纹界面",
    },
    beats: [
      {
        id: "server-status",
        badge: "状态监控",
        title: "实时状态检查与 E2EE 身份校验",
        description:
          "实时展示服务运行时间、CPU / 内存 / 磁盘占用、监听端口以及 Ed25519 公钥指纹，方便客户端安全核验。",
        media: {
          kind: "image",
          src: "./media/server-status.png",
          filename: "server-status.png",
          alt: "Q-One Server Status 状态页",
        },
      },
      {
        id: "server-sessions",
        badge: "会话管理",
        title: "活跃会话审计与控制",
        description:
          "随时查看当前已连接的桌面端与 Web 端会话，必要时可即时吊销指定会话。",
        media: {
          kind: "image",
          src: "./media/server-sessions.png",
          filename: "server-sessions.png",
          alt: "Q-One Server Session Management 界面",
        },
      },
      {
        id: "server-settings",
        badge: "安全设置",
        title: "服务端安全与系统配置",
        description:
          "集中管理端到端加密、认证策略与服务运行参数，保障企业数据安全。",
        media: {
          kind: "image",
          src: "./media/server-settings.png",
          filename: "server-settings.png",
          alt: "Q-One Server Settings 配置界面",
        },
      },
    ],
  },
];

const SERVER_CHAPTERS_ZH_TW: ShowcaseChapter[] = [
  {
    id: "server-projects",
    index: "01",
    label: "專案管理",
    icon: "folder-kanban",
    accent: "blue",
    tagline: "雲端 .qone 專案託管與精細化權限控制",
    summary:
      "支援新建雲端專案或直接匯入現有 .qone 工程包，並可沿 BOM 結構逐級配置零件可見性與各模組管理員權限。",
    heroMedia: {
      kind: "image",
      src: "./media/server-project-upload.png",
      filename: "server-project-upload.png",
      alt: "Q-One Server 專案列表與新建/匯入 .qone 介面",
    },
    beats: [
      {
        id: "server-project-upload",
        badge: "專案託管",
        title: "建立專案或匯入 .qone 工程包",
        description:
          "集中檢視託管專案、儲存空間佔用與成員數量，支援一鍵匯入 .qone 檔案或匯出離線封存。",
        media: {
          kind: "image",
          src: "./media/server-project-upload.png",
          filename: "server-project-upload.png",
          alt: "Q-One Server 專案列表介面",
        },
      },
      {
        id: "server-project-permissions",
        badge: "權限控制",
        title: "面向零件與模組的細緻權限管理",
        description:
          "圍繞 Part Tree 精細分配 Part Access、Part Admin、Drawing、Annotset、Metrology 與 Measurement 管理權限，並支援一鍵向下游繼承。",
        media: {
          kind: "image",
          src: "./media/server-project-permissions.png",
          filename: "server-project-permissions.png",
          alt: "Q-One Server 零件樹與精細權限控制面板",
        },
      },
    ],
  },
  {
    id: "server-users-teams",
    index: "02",
    label: "使用者與團隊管理",
    icon: "users",
    accent: "emerald",
    tagline: "直覺的使用者目錄與多層級組織團隊",
    summary:
      "清晰管理成員帳號與伺服器角色，並依實際研發與製造組織架構建立可巢狀的團隊與子團隊。",
    heroMedia: {
      kind: "image",
      src: "./media/server-users.png",
      filename: "server-users.png",
      alt: "Q-One Server 使用者管理介面",
    },
    beats: [
      {
        id: "server-users",
        badge: "使用者管理",
        title: "直覺的使用者管理",
        description:
          "在簡潔的列表中完成成員建立、角色分配與帳號狀態維護。",
        media: {
          kind: "image",
          src: "./media/server-users.png",
          filename: "server-users.png",
          alt: "Q-One Server 使用者目錄介面",
        },
      },
      {
        id: "server-teams",
        badge: "團隊管理",
        title: "建立與管理多層級團隊",
        description:
          "支援父子級團隊巢狀結構（如 Dev Team → QE / PD / PM），快速將成員編入對應業務小組。",
        media: {
          kind: "image",
          src: "./media/server-teams.png",
          filename: "server-teams.png",
          alt: "Q-One Server 團隊與子團隊管理介面",
        },
      },
    ],
  },
  {
    id: "server-security",
    index: "03",
    label: "服務狀態與安全",
    icon: "shield-check",
    accent: "amber",
    tagline: "E2EE 身分指紋、工作階段稽核與系統設定",
    summary:
      "即時掌握伺服器 CPU、記憶體、磁碟與 Ed25519 身分指紋，稽核並管理線上工作階段，統一設定安全策略。",
    heroMedia: {
      kind: "image",
      src: "./media/server-status.png",
      filename: "server-status.png",
      alt: "Q-One Server 執行狀態與 E2EE 身分指紋介面",
    },
    beats: [
      {
        id: "server-status",
        badge: "狀態監控",
        title: "即時狀態檢查與 E2EE 身分校驗",
        description:
          "即時展示服務運行時間、CPU / 記憶體 / 磁碟佔用、監聽連接埠以及 Ed25519 公鑰指紋，方便用戶端安全核驗。",
        media: {
          kind: "image",
          src: "./media/server-status.png",
          filename: "server-status.png",
          alt: "Q-One Server Status 狀態頁",
        },
      },
      {
        id: "server-sessions",
        badge: "工作階段管理",
        title: "活躍工作階段稽核與控制",
        description:
          "隨時檢視目前已連線的桌面端與 Web 端工作階段，必要時可即時撤銷指定工作階段。",
        media: {
          kind: "image",
          src: "./media/server-sessions.png",
          filename: "server-sessions.png",
          alt: "Q-One Server Session Management 介面",
        },
      },
      {
        id: "server-settings",
        badge: "安全設定",
        title: "伺服器安全與系統設定",
        description:
          "集中管理端到端加密、驗證策略與服務運行參數，保障企業資料安全。",
        media: {
          kind: "image",
          src: "./media/server-settings.png",
          filename: "server-settings.png",
          alt: "Q-One Server Settings 設定介面",
        },
      },
    ],
  },
];

export function getServerChapters(locale: SiteLocale): ShowcaseChapter[] {
  if (locale === "zh-CN") return SERVER_CHAPTERS_ZH_CN;
  if (locale === "zh-TW") return SERVER_CHAPTERS_ZH_TW;
  return SERVER_CHAPTERS_EN;
}
