# Q-One Server — Guía de despliegue

[← Volver a la documentación de Q-One](./README.md)

Aloja **Q-One Server** en tu red interna o en una máquina virtual en la nube con transporte RPC/WebSocket cifrado de extremo a extremo (`E2EE`), cifrado `.qone` opcional en el servidor con un Llavero del servidor, equipos anidados y control de acceso a nivel de pieza.

## Despliegue en un clic

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash
```

Host, puerto, directorio de datos personalizado o compilación desde el código fuente:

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

## Configuración inicial

Después del arranque:

1. Abre `http://<server-ip>:8742/web/` en tu navegador.
2. Crea la cuenta inicial de **Root Admin**.
3. Desbloquea el **Llavero del servidor** (si el modo de cifrado `.qone` en el servidor está habilitado).
4. Conéctate desde **Q-One Desktop** a través del **Administrador de Q-One Server**.

## Archivos de despliegue

Todos los scripts de despliegue y definiciones de contenedor se encuentran en [`deploy/qone-server/`](../../../../deploy/qone-server/):

- [`install.sh`](../../../../deploy/qone-server/install.sh) — Instalador para Linux / macOS
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Instalador para Windows PowerShell
- [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) y [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) — Despliegue en contenedores
