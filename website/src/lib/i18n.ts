import { GUIDE_LOCALES, type GuideLocale } from "./docs";
import type { ClientPlatform } from "./releases";

export const SITE_LOCALES = GUIDE_LOCALES;
export type SiteLocale = GuideLocale;

const SITE_LOCALE_STORAGE_KEY = "qone:website:locale";

export interface SiteMessages {
  navAbout: string;
  navDesktop: string;
  navServer: string;
  navSfc: string;
  navDoc: string;
  navPrimaryAria: string;
  languageAria: string;
  aboutHeadline: string;
  aboutSubheadline: string;
  aboutExploreDesktop: string;
  desktopDescription: string;
  serverDescription: string;
  sfcDescription: string;
  comingSoon: string;
  downloadMac: string;
  downloadWindows: string;
  downloadLinux: string;
  downloadDefault: string;
  downloadChannelsAria: string;
  channelStable: string;
  channelPrerelease: string;
  channelLatest: string;
  allReleases: string;
  installUnixHint: string;
  installWindowsHint: string;
  installDockerHint: string;
  copy: string;
  copied: string;
  deploymentGuide: string;
  docTitle: string;
  docSectionGuide: string;
  docSectionDesktop: string;
  docNoFiles: string;
  footerTagline: string;
  footerLicense: string;
}

const MESSAGES: Record<SiteLocale, SiteMessages> = {
  en: {
    navAbout: "About",
    navDesktop: "Desktop",
    navServer: "Server",
    navSfc: "SFC",
    navDoc: "Doc",
    navPrimaryAria: "Primary navigation",
    languageAria: "Select website language",
    aboutHeadline: "The digital thread from design to manufacturing.",
    aboutSubheadline:
      "Every specification traceable—built to unlock unprecedented value in the AI era.",
    aboutExploreDesktop: "Explore Q-One Desktop",
    desktopDescription:
      "The all-in-one quality management desktop app—unifying end-to-end quality workflows in a single workspace.",
    serverDescription:
      "Cloud project hosting, multi-user collaboration, and permission management for Q-One teams.",
    sfcDescription:
      "Shop-Floor Control system developed by Q-One for enterprise manufacturing.",
    comingSoon: "Coming soon...",
    downloadMac: "Download for macOS",
    downloadWindows: "Download for Windows",
    downloadLinux: "Download for Linux",
    downloadDefault: "Download Q-One",
    downloadChannelsAria: "Download channels",
    channelStable: "Stable",
    channelPrerelease: "Pre-release",
    channelLatest: "Latest",
    allReleases: "All Releases",
    installUnixHint: "Supports custom --host, --port, and --from-source flags.",
    installWindowsHint: "Run in an elevated PowerShell session on Windows.",
    installDockerHint: "Run from the repository root with Docker Engine installed.",
    copy: "Copy",
    copied: "Copied",
    deploymentGuide: "Deployment Guide",
    docTitle: "Documentation",
    docSectionGuide: "Guide",
    docSectionDesktop: "Desktop",
    docNoFiles: "No documentation files found.",
    footerTagline: "Q-One — Quality in One",
    footerLicense: "MIT License",
  },
  "zh-CN": {
    navAbout: "关于",
    navDesktop: "Desktop",
    navServer: "Server",
    navSfc: "SFC",
    navDoc: "文档",
    navPrimaryAria: "主导航",
    languageAria: "选择网站语言",
    aboutHeadline: "贯通设计与制造的数字主线。",
    aboutSubheadline: "让每一项规格完整可溯，在 AI 时代释放前所未有的价值。",
    aboutExploreDesktop: "探索 Q-One Desktop",
    desktopDescription:
      "一体化的质量管理桌面应用——在单一工作台内打通端到端质量工作流。",
    serverDescription:
      "面向 Q-One 团队的云端项目托管、多人实时协作与权限管理服务。",
    sfcDescription: "Q-One 专为企业制造场景打造的车间现场控制系统（SFC）。",
    comingSoon: "敬请期待…",
    downloadMac: "下载 macOS 版",
    downloadWindows: "下载 Windows 版",
    downloadLinux: "下载 Linux 版",
    downloadDefault: "下载 Q-One",
    downloadChannelsAria: "下载通道",
    channelStable: "稳定版",
    channelPrerelease: "预览版",
    channelLatest: "最新",
    allReleases: "全部版本",
    installUnixHint: "支持自定义 --host、--port 与 --from-source 参数。",
    installWindowsHint: "请在 Windows 管理员权限的 PowerShell 中运行。",
    installDockerHint: "请在已安装 Docker Engine 的仓库根目录运行。",
    copy: "复制",
    copied: "已复制",
    deploymentGuide: "部署指南",
    docTitle: "文档",
    docSectionGuide: "指南",
    docSectionDesktop: "Desktop",
    docNoFiles: "未找到文档文件。",
    footerTagline: "Q-One — Quality in One",
    footerLicense: "MIT 许可证",
  },
  "zh-TW": {
    navAbout: "關於",
    navDesktop: "Desktop",
    navServer: "Server",
    navSfc: "SFC",
    navDoc: "文件",
    navPrimaryAria: "主導覽",
    languageAria: "選擇網站語言",
    aboutHeadline: "貫通設計與製造的數位主線。",
    aboutSubheadline: "讓每一項規格完整可溯，在 AI 時代釋放前所未有的價值。",
    aboutExploreDesktop: "探索 Q-One Desktop",
    desktopDescription:
      "一體化的品質管理桌面應用程式——在單一工作台內串聯端到端品質工作流程。",
    serverDescription:
      "面向 Q-One 團隊的雲端專案託管、多人即時協作與權限管理服務。",
    sfcDescription: "Q-One 專為企業製造場景打造的現場製程控制系統（SFC）。",
    comingSoon: "敬請期待…",
    downloadMac: "下載 macOS 版",
    downloadWindows: "下載 Windows 版",
    downloadLinux: "下載 Linux 版",
    downloadDefault: "下載 Q-One",
    downloadChannelsAria: "下載通道",
    channelStable: "穩定版",
    channelPrerelease: "搶先體驗版",
    channelLatest: "最新",
    allReleases: "所有版本",
    installUnixHint: "支援自訂 --host、--port 與 --from-source 參數。",
    installWindowsHint: "請在 Windows 系統管理員 PowerShell 中執行。",
    installDockerHint: "請在已安裝 Docker Engine 的儲存庫根目錄執行。",
    copy: "複製",
    copied: "已複製",
    deploymentGuide: "部署指南",
    docTitle: "文件",
    docSectionGuide: "指南",
    docSectionDesktop: "Desktop",
    docNoFiles: "找不到文件檔案。",
    footerTagline: "Q-One — Quality in One",
    footerLicense: "MIT 授權條款",
  },
  vi: {
    navAbout: "Giới thiệu",
    navDesktop: "Desktop",
    navServer: "Server",
    navSfc: "SFC",
    navDoc: "Tài liệu",
    navPrimaryAria: "Điều hướng chính",
    languageAria: "Chọn ngôn ngữ trang web",
    aboutHeadline: "Chuỗi dữ liệu số từ thiết kế đến sản xuất.",
    aboutSubheadline:
      "Mọi thông số đều có thể truy xuất—giải phóng giá trị vượt bậc trong kỷ nguyên AI.",
    aboutExploreDesktop: "Khám phá Q-One Desktop",
    desktopDescription:
      "Ứng dụng desktop quản lý chất lượng toàn diện—thống nhất quy trình chất lượng đầu-cuối trong một không gian làm việc.",
    serverDescription:
      "Lưu trữ dự án đám mây, cộng tác nhiều người dùng và quản lý phân quyền cho đội ngũ Q-One.",
    sfcDescription:
      "Hệ thống Kiểm soát Sàn xưởng (SFC) do Q-One phát triển cho sản xuất doanh nghiệp.",
    comingSoon: "Sắp ra mắt…",
    downloadMac: "Tải xuống cho macOS",
    downloadWindows: "Tải xuống cho Windows",
    downloadLinux: "Tải xuống cho Linux",
    downloadDefault: "Tải xuống Q-One",
    downloadChannelsAria: "Kênh tải xuống",
    channelStable: "Ổn định",
    channelPrerelease: "Thử nghiệm",
    channelLatest: "Mới nhất",
    allReleases: "Tất cả phiên bản",
    installUnixHint: "Hỗ trợ các cờ tùy chỉnh --host, --port và --from-source.",
    installWindowsHint: "Chạy trong PowerShell với quyền quản trị trên Windows.",
    installDockerHint: "Chạy từ thư mục gốc kho mã nguồn khi đã cài Docker Engine.",
    copy: "Sao chép",
    copied: "Đã sao chép",
    deploymentGuide: "Hướng dẫn triển khai",
    docTitle: "Tài liệu",
    docSectionGuide: "Hướng dẫn",
    docSectionDesktop: "Desktop",
    docNoFiles: "Không tìm thấy tệp tài liệu.",
    footerTagline: "Q-One — Quality in One",
    footerLicense: "Giấy phép MIT",
  },
  ja: {
    navAbout: "概要",
    navDesktop: "Desktop",
    navServer: "Server",
    navSfc: "SFC",
    navDoc: "ドキュメント",
    navPrimaryAria: "メインナビゲーション",
    languageAria: "サイトの言語を選択",
    aboutHeadline: "設計から製造を貫くデジタルスレッド。",
    aboutSubheadline:
      "あらゆる仕様を追跡可能にし、AI時代にこれまでにない価値を解き放つ。",
    aboutExploreDesktop: "Q-One Desktop を見る",
    desktopDescription:
      "エンドツーエンドの品質ワークフローを単一ワークスペースに統合する、オールインワン品質管理デスクトップアプリ。",
    serverDescription:
      "Q-One チーム向けのクラウドプロジェクト保管、リアルタイム共同作業、権限管理サーバー。",
    sfcDescription:
      "エンタープライズ製造向けに Q-One が開発した製造現場管理システム（SFC）。",
    comingSoon: "近日公開…",
    downloadMac: "macOS 版をダウンロード",
    downloadWindows: "Windows 版をダウンロード",
    downloadLinux: "Linux 版をダウンロード",
    downloadDefault: "Q-One をダウンロード",
    downloadChannelsAria: "ダウンロードチャネル",
    channelStable: "安定版",
    channelPrerelease: "プレリリース",
    channelLatest: "最新",
    allReleases: "すべてのリリース",
    installUnixHint: "--host、--port、--from-source オプションに対応しています。",
    installWindowsHint: "Windows の管理者権限 PowerShell で実行してください。",
    installDockerHint: "Docker Engine 導入済みのリポジトリルートから実行してください。",
    copy: "コピー",
    copied: "コピー済み",
    deploymentGuide: "デプロイガイド",
    docTitle: "ドキュメント",
    docSectionGuide: "ガイド",
    docSectionDesktop: "Desktop",
    docNoFiles: "ドキュメントが見つかりません。",
    footerTagline: "Q-One — Quality in One",
    footerLicense: "MIT ライセンス",
  },
  ko: {
    navAbout: "소개",
    navDesktop: "Desktop",
    navServer: "Server",
    navSfc: "SFC",
    navDoc: "문서",
    navPrimaryAria: "기본 탐색",
    languageAria: "웹사이트 언어 선택",
    aboutHeadline: "설계에서 제조를 잇는 디지털 스레드.",
    aboutSubheadline:
      "모든 사양을 완벽히 추적해 AI 시대에 전례 없는 가치를 창출합니다.",
    aboutExploreDesktop: "Q-One Desktop 살펴보기",
    desktopDescription:
      "단일 작업 공간에서 엔드투엔드 품질 워크플로를 통합하는 올인원 품질 관리 데스크톱 앱.",
    serverDescription:
      "Q-One 팀을 위한 클라우드 프로젝트 호스팅, 다중 사용자 협업 및 권한 관리 서버.",
    sfcDescription:
      "엔터프라이즈 제조 환경을 위해 Q-One이 개발한 현장 공정 제어(SFC) 시스템.",
    comingSoon: "출시 예정…",
    downloadMac: "macOS용 다운로드",
    downloadWindows: "Windows용 다운로드",
    downloadLinux: "Linux용 다운로드",
    downloadDefault: "Q-One 다운로드",
    downloadChannelsAria: "다운로드 채널",
    channelStable: "안정 버전",
    channelPrerelease: "프리릴리스",
    channelLatest: "최신",
    allReleases: "모든 릴리스",
    installUnixHint: "사용자 지정 --host, --port, --from-source 옵션을 지원합니다.",
    installWindowsHint: "Windows의 관리자 권한 PowerShell에서 실행하세요.",
    installDockerHint: "Docker Engine이 설치된 저장소 루트에서 실행하세요.",
    copy: "복사",
    copied: "복사됨",
    deploymentGuide: "배포 가이드",
    docTitle: "문서",
    docSectionGuide: "가이드",
    docSectionDesktop: "Desktop",
    docNoFiles: "문서 파일을 찾을 수 없습니다.",
    footerTagline: "Q-One — Quality in One",
    footerLicense: "MIT 라이선스",
  },
  fr: {
    navAbout: "À propos",
    navDesktop: "Desktop",
    navServer: "Server",
    navSfc: "SFC",
    navDoc: "Docs",
    navPrimaryAria: "Navigation principale",
    languageAria: "Choisir la langue du site",
    aboutHeadline: "Le fil numérique de la conception à la fabrication.",
    aboutSubheadline:
      "Chaque spécification traçable—pour libérer une valeur inédite à l'ère de l'IA.",
    aboutExploreDesktop: "Découvrir Q-One Desktop",
    desktopDescription:
      "L'application desktop tout-en-un de gestion de la qualité—unifiant vos workflows qualité de bout en bout dans un seul espace.",
    serverDescription:
      "Hébergement cloud de projets, collaboration multi-utilisateurs et gestion des accès pour les équipes Q-One.",
    sfcDescription:
      "Système de pilotage d'atelier (SFC) conçu par Q-One pour l'industrie.",
    comingSoon: "Bientôt disponible…",
    downloadMac: "Télécharger pour macOS",
    downloadWindows: "Télécharger pour Windows",
    downloadLinux: "Télécharger pour Linux",
    downloadDefault: "Télécharger Q-One",
    downloadChannelsAria: "Canaux de téléchargement",
    channelStable: "Stable",
    channelPrerelease: "Pré-version",
    channelLatest: "Dernière",
    allReleases: "Toutes les versions",
    installUnixHint: "Prend en charge les options --host, --port et --from-source.",
    installWindowsHint: "Exécutez dans PowerShell en tant qu'administrateur sous Windows.",
    installDockerHint: "Exécutez depuis la racine du dépôt avec Docker Engine installé.",
    copy: "Copier",
    copied: "Copié",
    deploymentGuide: "Guide de déploiement",
    docTitle: "Documentation",
    docSectionGuide: "Guide",
    docSectionDesktop: "Desktop",
    docNoFiles: "Aucun fichier de documentation trouvé.",
    footerTagline: "Q-One — Quality in One",
    footerLicense: "Licence MIT",
  },
  de: {
    navAbout: "Über",
    navDesktop: "Desktop",
    navServer: "Server",
    navSfc: "SFC",
    navDoc: "Doku",
    navPrimaryAria: "Hauptnavigation",
    languageAria: "Website-Sprache wählen",
    aboutHeadline: "Der Digital Thread von der Konstruktion bis zur Fertigung.",
    aboutSubheadline:
      "Jede Spezifikation rückverfolgbar—für beispiellose Wertschöpfung im KI-Zeitalter.",
    aboutExploreDesktop: "Q-One Desktop entdecken",
    desktopDescription:
      "Die All-in-One-Desktop-App für Qualitätsmanagement—vereint durchgängige Qualitäts-Workflows in einem einzigen Arbeitsbereich.",
    serverDescription:
      "Cloud-Projekt-Hosting, Mehrbenutzer-Kollaboration und Berechtigungsverwaltung für Q-One-Teams.",
    sfcDescription:
      "Von Q-One entwickeltes Shop-Floor-Control-System (SFC) für die industrielle Fertigung.",
    comingSoon: "Demnächst verfügbar…",
    downloadMac: "Für macOS herunterladen",
    downloadWindows: "Für Windows herunterladen",
    downloadLinux: "Für Linux herunterladen",
    downloadDefault: "Q-One herunterladen",
    downloadChannelsAria: "Download-Kanäle",
    channelStable: "Stabil",
    channelPrerelease: "Vorabversion",
    channelLatest: "Aktuell",
    allReleases: "Alle Releases",
    installUnixHint: "Unterstützt benutzerdefinierte --host-, --port- und --from-source-Flags.",
    installWindowsHint: "Unter Windows in einer PowerShell mit Administratorrechten ausführen.",
    installDockerHint: "Im Repository-Stammverzeichnis mit installiertem Docker Engine ausführen.",
    copy: "Kopieren",
    copied: "Kopiert",
    deploymentGuide: "Bereitstellungshandbuch",
    docTitle: "Dokumentation",
    docSectionGuide: "Leitfaden",
    docSectionDesktop: "Desktop",
    docNoFiles: "Keine Dokumentationsdateien gefunden.",
    footerTagline: "Q-One — Quality in One",
    footerLicense: "MIT-Lizenz",
  },
  es: {
    navAbout: "Acerca de",
    navDesktop: "Desktop",
    navServer: "Server",
    navSfc: "SFC",
    navDoc: "Docs",
    navPrimaryAria: "Navegación principal",
    languageAria: "Seleccionar idioma del sitio",
    aboutHeadline: "El hilo digital del diseño a la manufactura.",
    aboutSubheadline:
      "Cada especificación trazable—diseñado para liberar un valor sin precedentes en la era de la IA.",
    aboutExploreDesktop: "Explorar Q-One Desktop",
    desktopDescription:
      "La aplicación de escritorio todo en uno para gestión de calidad—unificando flujos de extremo a extremo en un solo espacio de trabajo.",
    serverDescription:
      "Alojamiento en la nube de proyectos, colaboración multiusuario y gestión de permisos para equipos Q-One.",
    sfcDescription:
      "Sistema de Control de Planta (SFC) desarrollado por Q-One para manufactura empresarial.",
    comingSoon: "Próximamente…",
    downloadMac: "Descargar para macOS",
    downloadWindows: "Descargar para Windows",
    downloadLinux: "Descargar para Linux",
    downloadDefault: "Descargar Q-One",
    downloadChannelsAria: "Canales de descarga",
    channelStable: "Estable",
    channelPrerelease: "Preliminar",
    channelLatest: "Última",
    allReleases: "Todas las versiones",
    installUnixHint: "Admite las opciones --host, --port y --from-source.",
    installWindowsHint: "Ejecute en PowerShell como administrador en Windows.",
    installDockerHint: "Ejecute desde la raíz del repositorio con Docker Engine instalado.",
    copy: "Copiar",
    copied: "Copiado",
    deploymentGuide: "Guía de despliegue",
    docTitle: "Documentación",
    docSectionGuide: "Guía",
    docSectionDesktop: "Desktop",
    docNoFiles: "No se encontraron archivos de documentación.",
    footerTagline: "Q-One — Quality in One",
    footerLicense: "Licencia MIT",
  },
};

export function matchSiteLocale(tag: string): SiteLocale | null {
  const normalized = tag.trim().toLowerCase().replace(/_/g, "-");
  if (!normalized) return null;
  const parts = normalized.split("-").filter(Boolean);
  const primary = parts[0];
  if (!primary) return null;

  if (primary === "zh") {
    const isTraditional = parts.some(
      (part) =>
        part === "hant" || part === "tw" || part === "hk" || part === "mo",
    );
    return isTraditional ? "zh-TW" : "zh-CN";
  }

  switch (primary) {
    case "en":
      return "en";
    case "vi":
      return "vi";
    case "ja":
      return "ja";
    case "ko":
      return "ko";
    case "fr":
      return "fr";
    case "de":
      return "de";
    case "es":
      return "es";
    default:
      return null;
  }
}

export function detectInitialSiteLocale(routeLocale?: SiteLocale | null): SiteLocale {
  if (routeLocale) return routeLocale;
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(SITE_LOCALE_STORAGE_KEY);
      if (saved) {
        const matched = matchSiteLocale(saved);
        if (matched) return matched;
      }
    } catch {
      // Ignore storage access errors
    }
    const candidates =
      navigator.languages && navigator.languages.length > 0
        ? navigator.languages
        : [navigator.language];
    for (const lang of candidates) {
      const matched = matchSiteLocale(lang ?? "");
      if (matched) return matched;
    }
  }
  return "en";
}

export function saveSiteLocale(locale: SiteLocale): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SITE_LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage access errors
  }
}

export function getSiteMessages(locale: SiteLocale): SiteMessages {
  return MESSAGES[locale] ?? MESSAGES.en;
}

export function getLocalizedPlatformButtonLabel(
  platform: ClientPlatform,
  messages: SiteMessages,
): string {
  switch (platform) {
    case "macos":
      return messages.downloadMac;
    case "windows":
      return messages.downloadWindows;
    default:
      return messages.downloadDefault;
  }
}
