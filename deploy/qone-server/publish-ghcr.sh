#!/usr/bin/env bash
set -euo pipefail

# Build and push multi-arch q-one-server Docker image to GitHub Container Registry (GHCR).
# Requires: docker login ghcr.io -u <github-username>

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

DEFAULT_VERSION="$(grep -m1 '^version = ' "${REPO_ROOT}/crates/qone-server/Cargo.toml" | cut -d'"' -f2)"
TAG="${DEFAULT_VERSION}"
PLATFORMS="linux/amd64,linux/arm64"
IMAGE="ghcr.io/ashton2914/q-one-server"
PUSH_LATEST="1"
DRY_RUN="0"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --tag)
      TAG="$2"
      shift 2
      ;;
    --platforms)
      PLATFORMS="$2"
      shift 2
      ;;
    --image)
      IMAGE="$2"
      shift 2
      ;;
    --no-latest)
      PUSH_LATEST="0"
      shift
      ;;
    --dry-run)
      DRY_RUN="1"
      shift
      ;;
    -h|--help)
      cat <<'EOF'
Build and push multi-arch q-one-server image to GHCR.

Options:
  --tag <tag>          Image tag (default: version from crates/qone-server/Cargo.toml)
  --platforms <list>   Target platforms (default: linux/amd64,linux/arm64)
  --image <name>       Target image name (default: ghcr.io/ashton2914/q-one-server)
  --no-latest          Do not tag/push :latest
  --dry-run            Print the docker buildx command without executing
  -h, --help           Show this help message
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

BUILDER="qone-multiarch"
CMD=(
  docker buildx build
  --builder "$BUILDER"
  --platform "$PLATFORMS"
  -f "${REPO_ROOT}/deploy/qone-server/Dockerfile"
  -t "${IMAGE}:${TAG}"
)

if [[ "$PUSH_LATEST" == "1" && "$TAG" != "latest" ]]; then
  CMD+=(-t "${IMAGE}:latest")
fi

CMD+=(--push "$REPO_ROOT")

if [[ "$DRY_RUN" == "1" ]]; then
  printf '%q ' "${CMD[@]}"
  printf '\n'
  exit 0
fi

if ! docker info >/dev/null 2>&1; then
  echo "Docker daemon is not running. Start Docker Desktop / dockerd and retry." >&2
  exit 1
fi

if ! docker buildx inspect "$BUILDER" >/dev/null 2>&1; then
  echo "Creating multi-arch buildx builder '${BUILDER}'..."
  docker buildx create --name "$BUILDER" --driver docker-container --bootstrap
fi

echo "Building and pushing ${IMAGE}:${TAG} (${PLATFORMS})..."
exec "${CMD[@]}"
