# Guía de despliegue de Q-One Server

[← Volver a la documentación de Q-One](./README.md)

Aloja **Q-One Server** en tu red interna o VM en la nube con transporte RPC/WebSocket cifrado de extremo a extremo (`E2EE`), cifrado `.qone` opcional en el servidor con Server Keychain, equipos anidados y control de acceso por pieza.

> **Compatibilidad de versiones**: Para proteger al máximo la integridad de los datos del proyecto, **Q-One Desktop** requiere que coincida la versión **`major.minor`** de **Q-One Server** durante el handshake (p. ej., `0.1.x`; las versiones de parche pueden diferir).

---

## 1. Docker Compose (Recomendado — Imagen GHCR precompilada)

En cualquier equipo con Docker instalado (sin código fuente ni herramientas Rust/Node), descarga directamente la imagen multiarquitectura (`linux/amd64`, `linux/arm64`) desde GitHub Container Registry (`ghcr.io`):

### Canal Estable (`main` → `stable` / `latest`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=stable docker compose up -d
```

### Canal Dev / Pruebas (`dev` → `dev`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=dev docker compose up -d
```

Para conservar el canal elegido al ejecutar `docker compose pull && docker compose up -d`, crea un archivo `.env` junto a `docker-compose.yml`:

```env
# Usa `stable` (o `latest` / ej. `0.1.1`) en producción, o `dev` para pruebas
QONE_SERVER_TAG=stable
```

Si el paquete en GHCR es privado, inicia sesión primero con un PAT de GitHub (`read:packages`):

```bash
docker login ghcr.io -u <github-username>
```

Para compilar localmente desde el código fuente en lugar de usar GHCR:

```bash
docker compose -f deploy/qone-server/docker-compose.yml -f deploy/qone-server/docker-compose.build.yml up -d --build
```

---

## 2. Compilar desde el código fuente (Scripts en un clic)

Los binarios de Q-One Server ya no se adjuntan a GitHub Releases. Los scripts clonan la rama elegida (`main` para Estable, `dev` para Dev) y compilan localmente (requiere `git`, `cargo` y `npm`):

### Linux / macOS

- **Estable (`main`)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash
  ```
- **Dev / Pruebas (`dev`)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev
  ```

### Windows (PowerShell)

- **Estable (`main`)**:
  ```powershell
  irm https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.ps1 | iex
  ```
- **Dev / Pruebas (`dev`)**:
  ```powershell
  $env:QONE_SERVER_CHANNEL='dev'; irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
  ```

---

## Configuración inicial

Tras el inicio:

1. Abre `http://<server-ip>:8742/web/` en tu navegador.
2. Crea la cuenta inicial **Root Admin**.
3. Desbloquea **Server Keychain** (si el cifrado `.qone` en el servidor está habilitado).
4. Conéctate desde **Q-One Desktop** mediante **Server Manager**.

## Recursos de despliegue

Todos los scripts y definiciones de contenedores están en [`deploy/qone-server/`](../../../../deploy/qone-server/):

- [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) y [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) — Despliegue en contenedor vía GHCR (Recomendado)
- [`docker-compose.build.yml`](../../../../deploy/qone-server/docker-compose.build.yml) — Override de Compose para compilación local
- [`publish-ghcr.sh`](../../../../deploy/qone-server/publish-ghcr.sh) — Script multi-arch de compilación y publicación en GHCR
- [`install.sh`](../../../../deploy/qone-server/install.sh) — Instalador desde fuente para Linux / macOS (`main` / `dev`)
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Instalador desde fuente para Windows PowerShell (`main` / `dev`)
