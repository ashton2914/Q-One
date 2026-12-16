# Q-One Desktop — Proyecto y árbol de piezas

[← Volver a la documentación de Q-One](../README.md)

El módulo **Proyecto** es la base de cada espacio de trabajo de Q-One Desktop. Gestiona tu archivo de proyecto `.qone`, la seguridad y los bloqueos, y el **árbol de piezas (BOM de ensamblaje)** que organiza las piezas y sus planos de ingeniería 2D.

---

## 1. Estructura y persistencia del archivo de proyecto `.qone`

Cada proyecto de Q-One se almacena como un único archivo **`.qone`** portátil: un archivo ZIP autónomo que agrupa los metadatos de ingeniería junto con todos los planos y figuras adjuntos.

### Contenido de un archivo `.qone`

| Entrada | Contenido |
| --- | --- |
| `project.json` | Metadatos estructurados del proyecto: `parts`, `drawings`, `dimensions`, `pointGroups`, `measurements`, `metrologyDesigns`, `assets` y `workspaceState` (para que al reabrir se restauren el módulo activo, la pieza, el plano, el zoom y la posición de desplazamiento). |
| `drawings/` | Archivos PDF de planos de ingeniería incrustados y adjuntos a las piezas. |
| `assets/` | Recursos de imagen incrustados (`PNG`, `JPEG`, `WebP`, `GIF`) importados o pegados en figuras de Diseño de metrología (MTD). |

### Guardado y autoguardado en tiempo real

- **Escrituras atómicas**: Al guardar se escribe en un archivo temporal y se reemplaza atómicamente el archivo `.qone` de destino, de modo que un fallo o corte de energía no pueda corromper un archivo existente.
- **Autoguardado en tiempo real**: Habilitado de forma predeterminada en **Archivo > Preferencias… > Guardado**. Cuando está activo en un archivo `.qone` ya guardado, las ediciones se guardan automáticamente en tiempo real.
- **Guardado inicial**: Los proyectos nuevos sin guardar requieren un **Archivo > Guardar** (`⌘/Ctrl+S`) o **Archivo > Guardar como…** inicial para elegir una ruta `.qone` en disco.

### Protección de bloqueo de escritor único

Para evitar sobrescrituras silenciosas cuando el mismo archivo `.qone` se abre en dos ventanas de Q-One o mediante una carpeta sincronizada:

- Al abrir un archivo `.qone` se adquiere un bloqueo exclusivo que registra el usuario, el equipo, el ID de proceso y la marca de tiempo.
- Si otro proceso mantiene el bloqueo, Q-One muestra el diálogo **El archivo del proyecto está bloqueado** con los detalles del titular.
- Puedes cancelar o elegir **Forzar desbloqueo y abrir** para tomar el control del bloqueo (si el proceso anterior sigue en ejecución, su siguiente guardado será bloqueado y deberá usar **Guardar como…**).

### Cifrado opcional del archivo

Puedes proteger con contraseña los archivos `.qone` sensibles mediante derivación de claves **Argon2id** y cifrado autenticado **XChaCha20-Poly1305**:

1. Abre **Archivo > Contraseña del proyecto…**.
2. Elige **Establecer contraseña**, **Cambiar contraseña** o **Eliminar contraseña**.
3. Los archivos `.qone` cifrados muestran una insignia **Cifrado** y solicitan la contraseña cada vez que se abren.

### Preferencias locales frente a datos del proyecto

Q-One separa estrictamente las **preferencias del usuario** de los **datos del proyecto**:

- **Datos del proyecto (`.qone`)**: Piezas, planos, anotaciones, diseños de metrología, conjuntos de datos de medición y estado de vista del espacio de trabajo.
- **Preferencias del usuario (`~/.config/qone/settings.json`)**: Idioma de la interfaz (`Automático` o idioma explícito), interruptor de autoguardado, modo de ordenación de la lista de planos, valores predeterminados de visualización de PDF (tema claro/oscuro, grosor de línea, alto contraste, superposición de cuadrícula), zoom de interfaz (`50%–200%`, `⌘/Ctrl + / - / 0`), configuración del servidor MCP y canal de actualización (`Stable` frente a `Pre-release`).

### Apertura y colaboración remota

- **Abrir proyecto local**: Usa **Archivo > Abrir proyecto…** o arrastra y suelta un archivo `.qone` directamente sobre la ventana de Q-One.
- **Proyectos en servidor remoto**: Usa **Archivo > Administrador de Q-One Server** para conectarte a un **Q-One Server** autohospedado mediante transporte cifrado de extremo a extremo (`E2EE`), colaborar con miembros del equipo con control de acceso por pieza y, opcionalmente, **Exportar `.qone` sin conexión**.

---

## 2. Árbol de piezas (BOM de ensamblaje)

El lienzo de **Proyecto** te permite construir una jerarquía visual de **BOM de ensamblaje** donde cada nodo representa una pieza o un subensamblaje.

### Creación y edición de piezas

1. En un proyecto vacío, haz clic en **Añadir primera pieza** (o en **Añadir pieza** en la barra de herramientas superior).
2. **Edición directa**: Haz doble clic en cualquier tarjeta de pieza o haz clic en **Editar** para configurar:
   - **Nombre de pieza** (p. ej., `Metal C-Cover`)
   - **Número de pieza** (p. ej., `M1292339`)
   - **Revisión** (p. ej., `Rev B`)
   - **Notas** (notas de material, proceso o proveedor)
   - **Planos**: Haz clic en **Adjuntar PDF** para adjuntar uno o más planos PDF 2D directamente a la pieza, haz clic en **Abrir en Plano** para ir directamente a un plano o elimina un plano.
3. Haz clic en **Listo** para finalizar la edición de la tarjeta.

### Construcción de jerarquías padre–hijo

Cada tarjeta de pieza tiene un **puerto izquierdo** (conexión padre) y un **puerto derecho** (conexión de subpieza):

- **Adjuntar una subpieza**: Arrastra un cable desde el **puerto derecho** de una tarjeta padre hasta otra tarjeta de pieza para convertir el destino en una subpieza.
- **Reasignar padre o promover a raíz**: Arrastra el **puerto izquierdo** de una tarjeta hija hacia otra tarjeta padre diferente, o suéltalo en un espacio vacío del lienzo para desvincularla y promoverla a **Pieza raíz**. También puedes hacer clic en **Desvincular** en la tarjeta o hacer clic en el cable de conexión para desconectar.
- **Eliminar una pieza padre**: Eliminar una pieza elimina esa pieza (y sus planos/cotas adjuntos tras confirmación), mientras que sus piezas hijas directas se **desvinculan y promueven a piezas raíz**; no se eliminan.

### Navegación del lienzo

- Usa los controles de la esquina inferior derecha para **Alejar**, **Acercar** o **Ajustar** todo el árbol BOM al área visible.
- Arrastra sobre un espacio vacío del lienzo para desplazarte por ensamblajes grandes.

### Activación de piezas y flujos multiventana

Módulos como **Plano**, **Anotaciones**, **Metrología (MTD)** y **Medición** operan sobre la pieza actualmente **Activa**:

- **Activar en esta ventana**: Haz clic en **Activar** en una tarjeta de pieza para cargar esa pieza en los módulos de la ventana principal.
- **Activar en nueva ventana / Enfocar ventana de pieza**: Desde las opciones de activación de la tarjeta, abre una pieza en su propia ventana independiente para inspeccionar o editar varias piezas en paralelo.
- **Módulos y pestañas desacoplables**: En proyectos locales también puedes abrir módulos o pestañas individuales en ventanas separadas (**Abrir en ventana independiente** / **Acoplar a la ventana principal**); todas las ediciones se sincronizan en vivo con la ventana principal del proyecto.

---

**Siguiente**: [Plano y anotaciones →](./drawing.md)
