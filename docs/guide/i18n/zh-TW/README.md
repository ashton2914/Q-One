<div align="center">
  <img src="../../../../src-tauri/icons/q-one-icon.svg" alt="Q-One Logo" width="72" height="72" />

  <h1>Q-One 文件中心</h1>

  <p><strong>Q-One 生態系的公開使用者指南、部署參考與平台文件</strong></p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="../zh-CN/README.md">简体中文</a> ·
    <strong>繁體中文</strong> ·
    <a href="../vi/README.md">Tiếng Việt</a> ·
    <a href="../ja/README.md">日本語</a> ·
    <a href="../ko/README.md">한국어</a> ·
    <a href="../fr/README.md">Français</a> ·
    <a href="../de/README.md">Deutsch</a> ·
    <a href="../es/README.md">Español</a>
  </p>
</div>

---

歡迎來到 **Q-One** 公開文件中心。本區提供面向使用者的指南、部署說明以及 Q-One 三大核心元件的平台參考資料。

## 目錄

### Q-One Desktop

跨平台桌面應用程式，作為工程圖面管理、氣泡標註與標註集編輯、量測設計（MTD）以及量測分析的核心工作站。

- **[專案與零件樹](./desktop/project.md)** — `.qone` 封裝結構、加密、單寫入鎖定以及裝配 BOM 零件樹建立。
- **[圖面與標註](./desktop/drawing.md)** — 圖面版本生命週期、標註集編寫、表格批次編輯、討論、鎖定、複製與比對。
- **[量測設計 (MTD)](./desktop/metrology.md)** — 實驗室（Lab）與現場檢具（Gage）量測方案、CAD 圖框、GRR/ARR 驗證資料輸入與 MSA 分析儀表板。
- **[量測與分析](./desktop/measurement.md)** — FAI/CPK/通用資料集、非破壞性量測範圍、統計分析圖表與 CPK 彙總報告。

### Q-One Server

用於雲端專案儲存、即時多人協作、端對端加密 RPC/WebSocket 傳輸（`E2EE`）、可選的伺服器端 `.qone` 加密與伺服器金鑰鏈、巢狀團隊以及零件級存取控制的自託管伺服器。

- **[Q-One Server 部署指南](./qone-server-deployment.md)** — 適用於 Linux、macOS、Windows 與 Docker Compose 的一鍵安裝腳本，以及初始 Web UI 設定。

### Q-One SFC

面向生產執行、製程品質追蹤與企業製造整合的車間控制（SFC）系統。

- *企業級部署與整合指南將在此處發布。*
