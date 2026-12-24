# Q-One Server 배포 가이드

[← Q-One 문서로 돌아가기](./README.md)

종단간 암호화(`E2EE`) RPC/WebSocket 전송, Server Keychain 기반 서버 측 `.qone` 암호화(선택), 중첩 팀 및 부품별 접근 제어를 지원하는 **Q-One Server**를 사내 네트워크 또는 클라우드 VM에 호스팅합니다.

> **버전 호환성**: 프로젝트 데이터 무결성을 최대한 보호하기 위해 **Q-One Desktop**은 핸드셰이크 시 **Q-One Server**의 **`major.minor` 버전**이 일치할 것을 요구합니다(예: `0.1.x`, 패치 버전은 다를 수 있음).

---

## 1. Docker Compose 배포 (권장 — 사전 빌드된 GHCR 이미지)

Docker가 설치된 모든 대상 머신에서(소스 체크아웃이나 Rust/Node 툴체인 불필요) GitHub Container Registry(`ghcr.io`)의 공식 멀티아키텍처(`linux/amd64`, `linux/arm64`) 이미지를 바로 가져올 수 있습니다:

### 안정 버전 (`main` 빌드 → `stable` / `latest`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=stable docker compose up -d
```

### 테스트 버전 (`dev` 빌드 → `dev`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=dev docker compose up -d
```

`docker compose pull && docker compose up -d` 실행 시 채널 선택을 유지하려면 `docker-compose.yml` 옆에 `.env` 파일을 생성하세요:

```env
# 운영 환경은 `stable` (또는 `latest` / `0.1.1` 등 고정 버전), 테스트 환경은 `dev`
QONE_SERVER_TAG=stable
```

GHCR 패키지가 비공개(Private)인 경우 `read:packages` 권한이 있는 GitHub PAT로 먼저 로그인하세요:

```bash
docker login ghcr.io -u <github-username>
```

로컬 소스에서 직접 빌드하여 실행하려면:

```bash
docker compose -f deploy/qone-server/docker-compose.yml -f deploy/qone-server/docker-compose.build.yml up -d --build
```

---

## 2. 소스에서 빌드 및 설치 (원클릭 스크립트)

Q-One Server 바이너리는 더 이상 GitHub Releases에 포함되지 않습니다. 원클릭 스크립트는 선택한 브랜치(안정 버전 `main` / 테스트 버전 `dev`)를 복제하여 로컬에서 컴파일합니다(`git`, `cargo`, `npm` 필요):

### Linux / macOS

- **안정 버전 (`main`)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash
  ```
- **테스트 버전 (`dev`)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev
  ```

### Windows (PowerShell)

- **안정 버전 (`main`)**:
  ```powershell
  irm https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.ps1 | iex
  ```
- **테스트 버전 (`dev`)**:
  ```powershell
  $env:QONE_SERVER_CHANNEL='dev'; irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
  ```

---

## 초기 실행 설정

시작 후:

1. 브라우저에서 `http://<server-ip>:8742/web/`을 엽니다.
2. 초기 **Root Admin** 계정을 생성합니다.
3. **Server Keychain** 잠금을 해제합니다(서버 측 `.qone` 암호화 모드를 사용하는 경우).
4. **Q-One Desktop**의 **Server Manager**에서 연결합니다.

## 배포 자산

모든 배포 스크립트와 컨테이너 정의는 [`deploy/qone-server/`](../../../../deploy/qone-server/)에 있습니다:

- [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) & [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) — GHCR 기반 컨테이너 배포 (권장)
- [`docker-compose.build.yml`](../../../../deploy/qone-server/docker-compose.build.yml) — 로컬 소스 빌드용 Compose 오버라이드
- [`publish-ghcr.sh`](../../../../deploy/qone-server/publish-ghcr.sh) — 멀티아키텍처 GHCR 빌드 및 푸시 스크립트
- [`install.sh`](../../../../deploy/qone-server/install.sh) — Linux / macOS 소스 빌드 설치 프로그램 (`main` / `dev`)
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Windows PowerShell 소스 빌드 설치 프로그램 (`main` / `dev`)
