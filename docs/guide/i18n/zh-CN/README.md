<div align="center">
  <img src="../../../../src-tauri/icons/q-one-icon.svg" alt="Q-One Logo" width="72" height="72" />

  <h1>Q-One 文档中心</h1>

  <p><strong>Q-One 生态系统的公开用户指南、部署参考与平台文档</strong></p>

  <p>
    <a href="../../README.md">English</a> ·
    <strong>简体中文</strong> ·
    <a href="../zh-TW/README.md">繁體中文</a> ·
    <a href="../vi/README.md">Tiếng Việt</a> ·
    <a href="../ja/README.md">日本語</a> ·
    <a href="../ko/README.md">한국어</a> ·
    <a href="../fr/README.md">Français</a> ·
    <a href="../de/README.md">Deutsch</a> ·
    <a href="../es/README.md">Español</a>
  </p>
</div>

---

欢迎来到 **Q-One** 公开文档中心。本区域提供面向用户的指南、部署说明以及 Q-One 三大核心组件的平台参考资料。

## 目录

### Q-One Desktop

跨平台桌面应用程序，作为工程图纸管理、气泡标注与标注集编辑、量测设计（MTD）以及量测分析的核心工作站。

- **[项目与零件树](./desktop/project.md)** — `.qone` 归档结构、加密、单写入锁以及装配 BOM 零件树创建。
- **[图纸与标注](./desktop/drawing.md)** — 图纸版本生命周期、标注集编写、表格批量编辑、讨论、锁定、复制与对比。
- **[量测设计 (MTD)](./desktop/metrology.md)** — Lab 与现场检具量测方案、CAD 图框、GRR/ARR 验证数据录入与 MSA 分析仪表盘。
- **[量测与分析](./desktop/measurement.md)** — FAI/CPK/通用数据集、非破坏性测量范围、统计分析图表与 CPK 汇总报告。

### Q-One Server

用于云端项目存储、实时多用户协作、端到端加密 RPC/WebSocket 传输（`E2EE`）、可选的服务端 `.qone` 加密与服务器密钥链、嵌套团队以及零件级访问控制的自托管服务器。

- **[Q-One Server 部署指南](./qone-server-deployment.md)** — 适用于 Linux、macOS、Windows 和 Docker Compose 的一键安装脚本，以及初始 Web UI 配置。

### Q-One SFC

面向生产执行、制程质量追踪与企业制造集成的车间控制（SFC）系统。

- *企业级部署与集成指南将在此处发布。*
