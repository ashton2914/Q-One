FROM node:22-alpine AS webui-builder
WORKDIR /app
COPY webui/package.json webui/package-lock.json ./webui/
RUN npm --prefix webui ci
COPY webui ./webui
COPY src ./src
RUN npm --prefix webui run build

FROM rust:1.85-bookworm AS server-builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY --from=webui-builder /app/webui/dist ./webui/dist
RUN cargo build --release --bin q-one-server

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=server-builder /app/target/release/q-one-server /usr/local/bin/q-one-server
VOLUME ["/data"]
EXPOSE 8742
ENTRYPOINT ["/usr/local/bin/q-one-server", "serve", "--data-dir", "/data", "--host", "0.0.0.0", "--port", "8742"]
