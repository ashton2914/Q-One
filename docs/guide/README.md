<div align="center">
  <img src="../../src-tauri/icons/q-one-icon.svg" alt="Q-One Logo" width="72" height="72" />

  <h1>Q-One Documentation</h1>

  <p><strong>Public user guides, deployment references, and platform documentation for the Q-One ecosystem</strong></p>

  <p>
    <strong>English</strong> ·
    <a href="./i18n/zh-CN/README.md">简体中文</a> ·
    <a href="./i18n/zh-TW/README.md">繁體中文</a> ·
    <a href="./i18n/vi/README.md">Tiếng Việt</a> ·
    <a href="./i18n/ja/README.md">日本語</a> ·
    <a href="./i18n/ko/README.md">한국어</a> ·
    <a href="./i18n/fr/README.md">Français</a> ·
    <a href="./i18n/de/README.md">Deutsch</a> ·
    <a href="./i18n/es/README.md">Español</a>
  </p>
</div>

---

Welcome to the **Q-One** public documentation hub. This area hosts user-facing guides, deployment instructions, and platform references for Q-One's three core components.

## Contents

### Q-One Desktop

The cross-platform desktop application serving as the primary workstation for engineering drawings, ballooning & annotation sets, metrology design (MTD), and measurement analysis.

- **[Project & Part Tree](./desktop/project.md)** — `.qone` archive structure, encryption, single-writer locks, and assembly BOM part-tree creation.
- **[Drawing & Annotations](./desktop/drawing.md)** — Drawing version lifecycle, annotset authoring, batch spreadsheet editing, discussions, locking, copying, and comparison.
- **[Draft Drawings & Q-One-Plugin](./desktop/draft-and-plugin.md)** — Draft drawing lifecycle (blank drafts, cloning Official → Draft, promoting Draft → Official), built-in MCP server setup, and installing `Q-One-Plugin` on Claude Code, Antigravity, GitHub Copilot, and OpenAI Codex.
- **[Metrology Design (MTD)](./desktop/metrology.md)** — Lab & Shop-Floor Gage measurement plans, CAD figures, GRR/ARR verification data entry, and MSA analysis dashboards.
- **[Measurement & Analysis](./desktop/measurement.md)** — FAI/CPK/General datasets, non-destructive Measurement Scope, statistical analysis charts, and CPK Summary reports.

### Q-One Server

The self-hosted server for cloud project storage, real-time multi-user collaboration, end-to-end encrypted RPC/WebSocket transport (`E2EE`), optional server-side `.qone` encryption with a Server Keychain, nested Teams, and part-level access control.

- **[Q-One Server Deployment Guide](./qone-server-deployment.md)** — One-click installation scripts for Linux, macOS, Windows, and Docker Compose, plus initial Web UI setup.

### Q-One SFC

The Shop-Floor Control (SFC) system for production execution, in-process quality tracking, and enterprise manufacturing integration.

- *Enterprise deployment and integration guides will be published here.*
