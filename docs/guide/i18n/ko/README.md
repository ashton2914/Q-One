<div align="center">
  <img src="../../../../src-tauri/icons/q-one-icon.svg" alt="Q-One Logo" width="72" height="72" />

  <h1>Q-One 문서</h1>

  <p><strong>Q-One 생태계를 위한 공개 사용자 가이드, 배포 참조 및 플랫폼 문서</strong></p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="../zh-CN/README.md">简体中文</a> ·
    <a href="../zh-TW/README.md">繁體中文</a> ·
    <a href="../vi/README.md">Tiếng Việt</a> ·
    <a href="../ja/README.md">日本語</a> ·
    <strong>한국어</strong> ·
    <a href="../fr/README.md">Français</a> ·
    <a href="../de/README.md">Deutsch</a> ·
    <a href="../es/README.md">Español</a>
  </p>
</div>

---

**Q-One** 공개 문서 허브에 오신 것을 환영합니다. 이 공간에서는 Q-One의 세 가지 핵심 구성 요소에 대한 사용자 가이드, 배포 지침 및 플랫폼 참조 문서를 제공합니다.

## 목차

### Q-One Desktop

엔지니어링 도면, 벌룬 및 주석 세트(Annotset), 측정 설계(MTD), 측정 분석을 위한 기본 워크스테이션 역할을 하는 크로스 플랫폼 데스크톱 애플리케이션입니다.

- **[프로젝트 및 부품 트리](./desktop/project.md)** — `.qone` 아카이브 구조, 암호화, 단일 작성자 잠금 및 어셈블리 BOM 부품 트리 생성.
- **[도면 및 주석](./desktop/drawing.md)** — 도면 버전 수명 주기, 주석 세트(Annotset) 작성, 스프레드시트 일괄 편집, 토론, 잠금, 복사 및 비교.
- **[측정 설계 (MTD)](./desktop/metrology.md)** — 실험실 및 현장 게이지 측정 계획, CAD 도형, GRR/ARR 검증 데이터 입력 및 MSA 분석 대시보드.
- **[측정 및 분석](./desktop/measurement.md)** — FAI/CPK/일반 데이터세트, 비파괴 측정 범위(Scope), 통계 분석 차트 및 CPK 요약 보고서.

### Q-One Server

클라우드 프로젝트 저장, 실시간 다중 사용자 협업, 종단간 암호화 RPC/WebSocket 전송(`E2EE`), Server Keychain을 통한 선택적 서버 측 `.qone` 암호화, 중첩 팀(Teams) 및 부품 수준 액세스 제어를 지원하는 자체 호스팅 서버입니다.

- **[Q-One Server 배포 가이드](./qone-server-deployment.md)** — Linux, macOS, Windows 및 Docker Compose용 원클릭 설치 스크립트와 초기 웹 UI 설정.

### Q-One SFC

생산 실행, 공정 내 품질 추적 및 엔터프라이즈 제조 통합을 위한 현장 제어(SFC) 시스템입니다.

- *엔터프라이즈 배포 및 통합 가이드가 여기에 게시될 예정입니다.*
