# Q-One Desktop — Plano y anotaciones

[← Volver a la documentación de Q-One](../README.md)

Los módulos **Plano** y **Anotaciones** conforman el espacio de trabajo principal de inspección de ingeniería en Q-One Desktop, transformando planos PDF 2D estáticos en **Annotsets** (conjuntos de anotaciones) estructurados y con seguimiento de revisiones.

---

## 1. Flujo de trabajo integral de planos

Q-One está diseñado en torno a un ciclo de vida de revisiones repetible:

1. **Subir versión del plano**: Adjunta un plano PDF 2D a la pieza activa y asígnale su etiqueta de versión (p. ej., `A`, `B`, `C`).
2. **Configurar cuadrícula (opcional)**: Define zonas de borde por página (`A1`, `B3`, etc.) en el modo **Cuadrícula** para que las discusiones y ubicaciones puedan hacer referencia a coordenadas estándar del plano.
3. **Crear y poblar un Annotset**: Numera con globos y captura todas las cotas, marcos GD&T, requisitos, notas, datums y puntos de inspección, ya sea de forma interactiva en el lienzo PDF o por lotes mediante **Vista de tabla** (módulo **Anotaciones**).
4. **Revisar y debatir incidencias**: Usa **Revisar (`K`)** para contrastar las anotaciones con el texto del PDF y el modo **Discusión** para registrar preguntas con menciones `@` y darles seguimiento de `Abierto` a `Resuelto`.
5. **Seleccionar y bloquear el Annotset**: Marca el Annotset oficial como **Seleccionado** y **Bloquéalo** para crear una instantánea inmutable para los conjuntos de datos de **Diseño de metrología (MTD)** y **Medición**.
6. **Iterar sobre nuevas revisiones**: Cuando llegue una nueva revisión de plano PDF, sube la nueva versión, **Copia** el Annotset anterior y **Pégalo** en el nuevo plano, **Mueve (`M`)** los globos desplazados, **Compara (`L`)** lado a lado, **Revisa (`K`)** frente al nuevo texto del PDF, actualiza y **Bloquea** el nuevo Annotset.

### Modos del espacio de trabajo y visualización de PDF

Dentro de **Plano**, el selector de modo superior ofrece cuatro vistas para el Annotset activo:

- **Páginas**: Visor de páginas PDF limpio y sin distracciones (`Clean PDF`).
- **Cuadrícula**: Configura zonas de borde de filas/columnas por página (`+ Línea X`, `+ Línea Y`, `Cuadrícula automática`, `Todo automático`, `Copiar cuadrícula` / `Pegar cuadrícula`, dirección de etiquetas de fila/columna y nombres personalizados).
- **Anotación**: Lienzo PDF interactivo con superposiciones de globos, panel lateral derecho **Anotaciones** y herramientas de creación y edición.
- **Discusión**: Hilos de incidencias vinculados al Annotset. Escribe `@` para mencionar una página (`@P1`), zona de cuadrícula (`@P1-A1`) o anotación (`@#1`), haz clic en cualquier etiqueta de mención para saltar y resaltarla en el PDF, y cambia el estado de los hilos entre **Abierto** y **Resuelto**.

Usa el menú emergente **Visualización** en la barra de herramientas de Plano para ajustar **Tema de fondo** (`Claro` / `Oscuro`), **Grosor de línea** (`Original` / `Línea fina` / `Personalizado`), **Alto contraste** (líneas e imágenes monocromáticas) y **Mostrar cuadrícula**.

---

## 2. Subida y gestión de versiones de plano

Abre la barra lateral **Planos** a la izquierda del módulo **Plano** (cambia entre **Planos** y **Anotaciones** mediante el encabezado de la barra lateral):

- **Subir**: Haz clic en **Subir plano PDF** para importar un archivo `.pdf` para la pieza activa. Cada archivo subido recibe su propia tarjeta de versión con el número de páginas y de Annotsets.
- **Editar etiqueta de versión**: Haz doble clic en la insignia `Versión:` (o abre el menú `⋯` de la versión → **Editar versión**) para establecer un código de revisión como `A`, `B`, `Rev 02`.
- **Ordenar versiones**: Cambia entre **Personalizado** (arrastrar para reordenar), **A → Z** y **Z → A**.
- **Marcar como más reciente**: Haz clic en **Fijar como más reciente** (o **Marcar como más reciente** en el menú `⋯`) para designar la revisión oficial actual con la insignia **Más reciente**.
- **Eliminar plano**: Abre el menú `⋯` de la versión → **Eliminar plano**. Los planos referenciados por algún conjunto de datos de medición no se pueden eliminar.

---

## 3. Creación y edición de Annotsets y edición por lotes en modo tabla

### Gestión de Annotsets

Cada versión de plano puede contener varios **Annotsets** (por ejemplo, un borrador en curso, un borrador generado por IA y una versión bloqueada):

- **Nuevo Annotset**: Haz clic en **Nuevo Annotset** en la tarjeta de un plano para crear un Annotset en blanco.
- **Renombrar / Duplicar / Eliminar**: Haz doble clic en el nombre de un Annotset para renombrarlo, o usa su menú de acciones `⋯` para **Duplicar Annotset**, **Cambiar nombre** o **Eliminar Annotset**. (No se puede eliminar el único Annotset restante de un plano, un Annotset bloqueado ni un Annotset referenciado por un conjunto de datos de medición.)

### Seis clases de anotación

| Clase | Insignia / Color | Campos principales |
| --- | --- | --- |
| **Lineal** | `LINEAR` (esmeralda) | ID de globo, Tipo (p. ej., `CTF`), Cant. (`Qty`), Nominal, `+Tol`, `-Tol`, Unidad (`mm`/`in`/`deg`), Descripción, Puntos y Notas vinculados |
| **GD&T** | `GD&T` (cian) | 14 características ISO/ASME (Forma, Perfil, Orientación, Posición, Oscilación), zona cilíndrica `⌀`, Tolerancia, Condición de material (`MMC`/`LMC`/`RFS`), Datums 1.º/2.º/3.º, Puntos y Notas vinculados |
| **Requisito** | `REQ` (ámbar) | Especificaciones no lineales (p. ej., Peso, Par, Ángulo) con **Tipo de entrada** configurable (`Numérico`, `Texto`, `PASS / FAIL`) para Medición |
| **Nota** | `NOTE` (azul cielo) | N.º de nota (p. ej., `N1`) y Texto de nota; puede vincularse a cotas |
| **Datum** | `DATUM` (ámbar) | Identificador global de datum (p. ej., `A`, `B`, `C`) y descripción; seleccionable en ranuras de datum de GD&T y Puntos |
| **Punto** | `POINT` (púrpura) | N.º de punto (p. ej., `P1`), coordenadas `X / Y / Z`, Datums de coordenadas; agrupables en **Grupos de puntos** |

### Herramientas interactivas del lienzo y atajos de teclado

- **Desplazar (`C`) y Texto (`V`)**: Desplázate arrastrando o con `WASD`, haz zoom con `Q` / `E`, ajusta al área visible con `R`, o cambia a **Texto (`V`)** para seleccionar y copiar texto del PDF.
- **Marcar área / Marcar punto y Reconocimiento automático (`G`)**: Arrastra sobre el PDF para encuadrar una cota (**Marcar área** / **Redibujar**) o haz clic para situar un punto (**Marcar punto** / **Reubicar**), luego pulsa **`G`** (**Auto**) para extraer el texto del PDF y autocompletar Nominal, Tolerancias, GD&T o coordenadas del Punto. Los campos numéricos también admiten evaluación `=fórmula` (p. ej., `=50/2` + `Enter`).
- **Entrada de puntos (`P`)**: Captura rápidamente puntos de coordenadas en una página:
  1. Marca la línea vertical **`X = 0`**, la línea horizontal **`Y = 0`** y un **Punto de anclaje** distante con sus valores reales `Ref X` y `Ref Y`.
  2. Haz clic en **Colocar** y haz clic secuencialmente sobre el plano; Q-One autoincrementa los IDs de punto y calcula las coordenadas reales.
  3. Usa **Copiar / Pegar** calibración entre páginas o **Recalcular** para regenerar las coordenadas de un Grupo de puntos existente.
- **Puntos vinculados y Conjuntos de definición conjunta**: Dentro de un editor Lineal o GD&T, vincula Puntos y Notas de la misma página. Cuando varios puntos definen conjuntamente una única característica (p. ej., 15 puntos que definen 1 plano de Planicidad), crea un **Conjunto de definición conjunta** (**Nuevo conjunto**) y arrastra los puntos dentro para que todo el conjunto cuente como `1` en `Qty`.
- **Movimiento por lotes (`M`)**: Haz clic o arrastra un cuadro para seleccionar múltiples marcadores, pulsa `Space` para confirmar la selección, arrastra el grupo en conjunto y pulsa `Enter` para finalizar.
- **Revisar (`K`)**: Ejecuta **Revisión automática** (elementos seleccionados o **Revisar todo automáticamente**) para comparar las especificaciones guardadas con el texto subyacente del PDF, marcando elementos como `Verificado`, `Sospechoso` o `Marcado`, o adjunta notas de **Revisión manual**.
- **Creación asistida por IA (MCP)**: Cuando está habilitado en **Archivo > Preferencias… > MCP**, los clientes de IA externos pueden leer Annotsets existentes y crear nuevos Annotsets `AI Generate - ` sin modificar ni eliminar nunca los existentes.

### Edición por lotes en modo tabla (`Anotaciones` / `Vista de tabla`)

Haz clic en **Vista de tabla** en la barra lateral de Anotaciones —o cambia al módulo **Anotaciones** en la barra de actividad— para inspeccionar y editar anotaciones por lotes en una cuadrícula de hoja de cálculo:

- **Modo Vista frente a Edición**: Explora de forma segura en modo **Vista** o cambia a modo **Edición** para modificar celdas directamente.
- **Pestañas de categoría y búsqueda**: Filtra por `Todo`, `Lineal`, `GD&T`, `Requisito`, `Nota`, `Datum` o `Punto`, además de búsqueda de texto completo por ID, valor o notas.
- **Operaciones de hoja de cálculo**:
  - `Enter` o `F2` para editar una celda; `⌘/Ctrl+Z` y `⌘/Ctrl+⇧+Z` para Deshacer/Rehacer.
  - `⌘/Ctrl+C` / `X` / `V` para copiar/cortar/pegar TSV con Excel u hojas externas (el menú contextual también ofrece **Copiar con encabezados** y **Copiar con encabezados y especificaciones**).
  - `⌘/Ctrl+D` (**Rellenar hacia abajo**) o arrastra el controlador de la esquina de la celda para rellenar valores hacia abajo.
  - **Añadir fila**, **Insertar fila arriba/abajo**, **Duplicar filas**, **Eliminar filas** y **Localizar en el plano** (salta de vuelta al globo en el PDF).
  - **Protección contra IDs duplicados**: Si los IDs pegados o editados colisionan con anotaciones existentes, Q-One te pedirá elegir entre **Rechazar entrada** o **Renombrar automáticamente** a IDs únicos.

---

## 4. Selección, bloqueo y copia de Annotsets entre versiones de plano

### Marcar como Seleccionado

Cada versión de plano puede tener un Annotset **Seleccionado** (mostrado con una insignia **Seleccionado**), que representa el conjunto de anotaciones oficial para esa versión del plano. Abre el menú `⋯` del Annotset y haz clic en **Marcar como seleccionado**.

### Bloquear un Annotset

Haz clic en **Bloquear** (o **Bloquear Annotset** en el menú `⋯`) para congelar permanentemente un Annotset:

- Los Annotsets bloqueados muestran un banner **Bloqueado (Solo lectura)** y no se pueden editar ni eliminar.
- **¿Por qué bloquear?** Tanto los **Diseños de metrología (MTD)** como los **Conjuntos de datos de medición** se anclan exclusivamente a **Annotsets bloqueados**, garantizando que las especificaciones de medición y los IDs de globo nunca cambien después de iniciar la inspección o el MSA.
- **¿Necesitas cambios más adelante?** Haz clic en **Duplicar para editar** en un Annotset bloqueado para crear una copia editable.

### Copiar un Annotset a otra versión de plano

Cuando se sube una nueva revisión de plano (`Rev B`):

1. En la versión de plano anterior (`Rev A`), abre el menú `⋯` del Annotset de origen y elige **Copiar Annotset**.
2. Cambia a la versión de plano de destino (`Rev B`) y haz clic en **Pegar** (o `⋯` → **Pegar "<nombre>"**).
3. Usa **Mover (`M`)** para ajustar cualquier posición de globo desplazada, **Comparar (`L`)** para ver un diff lado a lado estilo Git (`Sincronizar PDF` / `PDF libre`, filtro `Todo` / `Cambios`) y **Revisar (`K`)** para verificar cada cota frente al nuevo texto del PDF antes de bloquear.

---

**Anterior**: [← Proyecto y árbol de piezas](./project.md) · **Siguiente**: [Diseño de metrología (MTD) →](./metrology.md)
