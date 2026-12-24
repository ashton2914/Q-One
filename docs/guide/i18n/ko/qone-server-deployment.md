# Q-One Server — 배포 가이드

[← Q-One 문서로 돌아가기](./README.md)

종단간 암호화 RPC/WebSocket 전송(`E2EE`), Server Keychain을 통한 선택적 서버 측 `.qone` 암호화, 중첩 팀(Teams) 및 부품 수준 액세스 제어를 갖춘 **Q-One Server**를 사내 네트워크 또는 클라우드 VM에 호스팅하세요.

## 원클릭 배포

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash
```

사용자 지정 호스트/포트/데이터 디렉터리 또는 소스 빌드:

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --host 0.0.0.0 --port 8742 --from-source
```

### Windows (PowerShell)

```powershell
irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
```

### Docker Compose

```bash
docker compose -f deploy/qone-server/docker-compose.yml up -d --build
```

## 최초 실행 설정

시작 후:

1. 브라우저에서 `http://<server-ip>:8742/web/`을 엽니다.
2. 초기 **Root Admin** 계정을 생성합니다.
3. **Server Keychain**을 잠금 해제합니다(서버 측 `.qone` 암호화 모드가 활성화된 경우).
4. **Q-One Desktop**에서 **서버 관리자(Server Manager)**를 통해 연결합니다.

## 배포 자산

모든 배포 스크립트와 컨테이너 정의는 [`deploy/qone-server/`](../../../../deploy/qone-server/)에 있습니다:

- [`install.sh`](../../../../deploy/qone-server/install.sh) — Linux / macOS 설치 프로그램
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Windows PowerShell 설치 프로그램
- [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) & [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) — 컨테이너화 배포
