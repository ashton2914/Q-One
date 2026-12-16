<div align="center">
  <img src="../../../../src-tauri/icons/q-one-icon.svg" alt="Q-One Logo" width="72" height="72" />

  <h1>Documentación de Q-One</h1>

  <p><strong>Guías de usuario públicas, referencias de despliegue y documentación de plataforma para el ecosistema Q-One</strong></p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="../zh-CN/README.md">简体中文</a> ·
    <a href="../zh-TW/README.md">繁體中文</a> ·
    <a href="../vi/README.md">Tiếng Việt</a> ·
    <a href="../ja/README.md">日本語</a> ·
    <a href="../ko/README.md">한국어</a> ·
    <a href="../fr/README.md">Français</a> ·
    <a href="../de/README.md">Deutsch</a> ·
    <strong>Español</strong>
  </p>
</div>

---

Bienvenido al centro de documentación pública de **Q-One**. Esta sección reúne guías para el usuario, instrucciones de despliegue y referencias de plataforma para los tres componentes principales de Q-One.

## Contenido

### Q-One Desktop

La aplicación de escritorio multiplataforma que funciona como estación de trabajo principal para planos de ingeniería, numeración de globos (ballooning) y conjuntos de anotaciones (Annotsets), diseño de metrología (MTD) y análisis de mediciones.

- **[Proyecto y árbol de piezas](./desktop/project.md)** — Estructura del archivo `.qone`, cifrado, bloqueos de escritor único y creación del árbol de piezas de la lista de materiales (BOM) del ensamblaje.
- **[Plano y anotaciones](./desktop/drawing.md)** — Ciclo de vida de versiones de plano, creación de Annotsets, edición por lotes en tabla, discusiones, bloqueo, copia y comparación.
- **[Diseño de metrología (MTD)](./desktop/metrology.md)** — Planes de medición para laboratorio y taller, figuras CAD, entrada de datos de verificación GRR/ARR y paneles de análisis MSA.
- **[Medición y análisis](./desktop/measurement.md)** — Conjuntos de datos FAI/CPK/General, alcance de medición no destructivo, gráficos de análisis estadístico e informes de resumen CPK.

### Q-One Server

El servidor autohospedado para almacenamiento de proyectos en la nube, colaboración multiusuario en tiempo real, transporte RPC/WebSocket con cifrado de extremo a extremo (`E2EE`), cifrado `.qone` opcional en el servidor con Llavero del servidor, equipos anidados y control de acceso a nivel de pieza.

- **[Guía de despliegue de Q-One Server](./qone-server-deployment.md)** — Scripts de instalación en un clic para Linux, macOS, Windows y Docker Compose, además de la configuración inicial en la interfaz web.

### Q-One SFC

El sistema de control de planta (SFC) para la ejecución de producción, seguimiento de calidad en proceso e integración de manufactura empresarial.

- *Las guías de despliegue e integración empresarial se publicarán aquí.*
