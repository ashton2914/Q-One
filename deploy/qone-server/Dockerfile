# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM node:22-alpine AS webui-builder
WORKDIR /app
COPY webui/package.json webui/package-lock.json ./webui/
RUN --mount=type=cache,target=/root/.npm \
    npm --prefix webui ci
COPY webui ./webui
COPY src ./src
RUN npm --prefix webui run build

FROM rust:1-bookworm AS server-builder
ARG TARGETARCH
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
RUN sed -i 's/"src-tauri", *//g' Cargo.toml
COPY crates ./crates
COPY --from=webui-builder /app/webui/dist ./webui/dist
RUN --mount=type=cache,id=cargo-registry-${TARGETARCH},target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,id=cargo-git-${TARGETARCH},target=/usr/local/cargo/git,sharing=locked \
    --mount=type=cache,id=cargo-target-${TARGETARCH},target=/app/target,sharing=locked \
    cargo build --release --bin q-one-server && \
    cp /app/target/release/q-one-server /usr/local/bin/q-one-server

FROM debian:bookworm-slim
LABEL org.opencontainers.image.source="https://github.com/ashton2914/Q-One" \
      org.opencontainers.image.description="Q-One Collaboration Server" \
      org.opencontainers.image.licenses="MIT"
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=server-builder /usr/local/bin/q-one-server /usr/local/bin/q-one-server
VOLUME ["/data"]
EXPOSE 8742
ENTRYPOINT ["/usr/local/bin/q-one-server", "serve", "--data-dir", "/data", "--host", "0.0.0.0", "--port", "8742"]
