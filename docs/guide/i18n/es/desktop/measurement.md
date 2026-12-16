# Q-One Desktop — Medición y análisis

[← Volver a la documentación de Q-One](../README.md)

El módulo **Medición** registra los resultados reales de inspección —Inspección de Primer Artículo (**FAI**), Capacidad de Proceso (**CPK**) y mediciones **Generales**— anclados a un **Annotset bloqueado** inmutable, y ofrece análisis estadístico en tiempo real, gráficos de distribución y resúmenes de capacidad.

---

## 1. Adición y gestión de informes de medición (conjuntos de datos)

### Requisitos previos y creación de un conjunto de datos

- Asegúrate de tener una **Pieza activa** con al menos un **Annotset bloqueado** en **Plano**.
- Abre **Medición** en la barra de actividad y haz clic en **Nuevo** (**Nueva medición**).
- Configura:
  - **Tipo de conjunto de datos**: `FAI`, `CPK` o `General` (determina qué estadísticas y vistas de resumen se habilitan).
  - **Nombre del conjunto de datos**: p. ej., `T1 FAI — 5 pcs` o `MP CPK — 32 pcs`.
  - **Annotset bloqueado anclado**: La instantánea inmutable del plano/anotaciones contra la que mide este conjunto de datos.

### Personalización de atributos y entrada de datos de muestra

- **Columnas de atributos**: Haz clic en **Añadir atributo** para agregar columnas iniciales de metadatos (como `Cavity`, `Lot`, `Operator`, `Date`). Arrastra los encabezados de columna para reordenar, haz doble clic para cambiar el nombre o elimina una columna desde su menú.
- **Filas de muestra**: Haz clic en **Añadir fila** para agregar muestras, duplicar filas o eliminar filas (siempre se conserva al menos una fila). Puedes copiar y pegar bloques TSV directamente desde Excel o informes de CMM.
- **Modos de entrada de requisitos**: Para las anotaciones de tipo `Requisito`, haz clic en la insignia de modo de columna para alternar entre **Numérico (`NUM`)**, **Texto (`TXT`)** y **PASS / FAIL (`P/F`)**.

### Gestión y revinculación de conjuntos de datos

Desde el menú de acciones `⋯` de un conjunto de datos:

- **Duplicar conjunto de datos**: Clona el conjunto de datos (incluidos atributos, alcance y valores de muestra).
- **Cambiar tipo**: Cambia un conjunto de datos existente entre `FAI`, `CPK` y `General`.
- **Revincular Annotset…**: Cuando se publica un Annotset bloqueado más reciente, crea una **copia revinculada no destructiva** anclada al nuevo Annotset. Q-One muestra una **Vista previa de impacto de revinculación** que detalla las columnas **Añadidas**, **Modificadas** y **Eliminadas**, junto con el recuento de celdas conservadas, afectadas y eliminadas antes de crear la nueva copia.
- **Eliminar conjunto de datos**: Elimina permanentemente el conjunto de datos tras confirmación.

---

## 2. Configuración del alcance de medición (pestaña `Alcance de medición`)

Los planos grandes suelen contener decenas o cientos de anotaciones, mientras que un informe de inspección específico puede cubrir solo un subconjunto (por ejemplo, cotas `CTF` o características de la página 2). Usa la pestaña **Alcance de medición** para controlar qué anotaciones aparecen como columnas sin perder ningún dato registrado:

- **Facetas de filtro**: Filtra la lista por **Clase** (`Lineal`, `GD&T`, `Requisito`), **Tipo** (tipo de cota como `CTF`, o `Sin tipo`), **Página**, **Estado** (`En alcance`, `Oculto`, `Con datos`) o búsqueda de texto libre.
- **Acciones por lotes y por fila**:
  - Activa o desactiva casillas individuales de anotación, o usa **Seleccionar todo** / **Limpiar todo**.
  - Usa **Fijar como alcance** (incluir solo las anotaciones coincidentes actuales y ocultar el resto), **Incluir coincidentes** o **Excluir coincidentes**.
- **Garantía no destructiva**: Excluir una anotación oculta sus columnas de la tabla y del Resumen sin eliminar ninguno de los valores ya almacenados en `rows[].values`.
- **Puntos adicionales**: Las columnas de puntos vinculados en la pestaña **Adicional** siguen automáticamente a las anotaciones GD&T incluidas en el alcance.
- Haz clic en **Abrir tabla** para volver directamente a la tabla **Dimensiones**.

---

## 3. Análisis de datos de medición (`Dimensiones`, `Adicional` y `Detalles de dimensión`)

### Tablas de datos y estadísticas fijadas

Alterna entre la pestaña **Dimensiones** (cotas medibles principales) y la pestaña **Adicional** (puntos individuales vinculados para características GD&T):

- **Acciones de columna**: Abre el menú de cualquier columna para **Ver en Plano**, **Ver en Anotaciones** o **Ver puntos adicionales**.
- **Filas de estadísticas fijadas**: Fija o desfija filas estadísticas directamente debajo del encabezado de especificación para verlas al instante en todas las columnas:
  - **General**: `Max`, `Min`, `Mean`, `Std Dev`.
  - **FAI**: `Max`, `Min`, `Mean`, `Std Dev`, `Max % Tol`, `Min % Tol` y **`Judgment`** (`PASS`, `ALERT` cuando la utilización de tolerancia alcanza ≥ 65%, o `REJECT`).
  - **CPK**: `Max`, `Min`, `Mean`, `Std Dev`, `Cp`, `CpkU`, `CpkL`, `Cpk`, `Actual Yield` y `Est. Yield`.

### Barra lateral derecha «Detalles de dimensión»

Selecciona una o más columnas de dimensión en la tabla para inspeccionarlas en la barra lateral plegable y redimensionable **Detalles de dimensión**:

- **Vista previa del plano**: Vista previa PDF recortada en vivo centrada en el marcador de la cota seleccionada. Acerca/aleja, restablece la vista o alterna el enfoque entre la cota, sus puntos vinculados y sus notas vinculadas.
- **Tarjeta de estadísticas**: Muestra las estadísticas completas de CPK, FAI o Generales para la columna activa.
- **Distribución y campana de Gauss**: Traza un histograma de muestras superpuesto con una curva normal y marcadores de Nominal / LSL / USL (la curva normal requiere al menos 2 valores de muestra numéricos distintos con `σ > 0`).
- **Diagrama de caja (Box Plot)**: Muestra cuartiles, mediana y bigotes. Activa **Normalizar** para convertir los valores a `% de tolerancia de especificación` (`-100%` LSL a `+100%` USL), lo que facilita comparar cotas con distintos tamaños nominales en la misma escala.
- **Comparación multicolumna**: Selecciona varias columnas (o haz clic en **Expandir todo** en cotas de múltiples instancias como `4X` o conjuntos de puntos vinculados) para comparar sus diagramas de caja y estadísticas lado a lado; haz clic en cualquier elemento de la lista de comparación para inspeccionarlo en solitario.

---

## 4. Visualización de informes de resumen (pestaña `Resumen`)

Para conjuntos de datos **CPK**, la pestaña **Resumen** agrega la capacidad del proceso en todas las columnas de dimensión incluidas en el alcance:

- **Resumen de capacidad CPK**:
  - Muestra la **cobertura evaluada** (`evaluated / total`) y una insignia **N/A** (las columnas sin un `Cpk` válido —como columnas no numéricas o con datos insuficientes— se excluyen de los denominadores de porcentaje de capacidad).
  - Muestra cuatro tarjetas interactivas de nivel de capacidad:
    - **`≥ 1.33 (4σ)`** — Capaz
    - **`1.00 – 1.33`** — Marginal
    - **`< 1.00`** — Incapaz
    - **`N/A`** — No evaluado / No numérico
- **Tabla «Resumen de capacidad por dimensión»**:
  - Haz clic en cualquier tarjeta de nivel superior para filtrar la tabla a ese nivel de capacidad (o haz clic en **Mostrar todo**).
  - Ordena columnas por `ID`, `Cpk`, `Cp`, `Mean`, `Std Dev`, `Actual Yield`, `Est. Yield` o número de muestras (`n`).
  - Haz **clic simple** en cualquier fila para inspeccionar su vista previa de plano y gráficos de distribución en la barra lateral **Detalles de dimensión**, o **doble clic** / clic en el botón **Ir (`↗`)** para saltar directamente a esa columna en la tabla **Dimensiones**.

---

**Anterior**: [← Diseño de metrología (MTD)](./metrology.md) · [Volver al centro de documentación ↑](../README.md)
