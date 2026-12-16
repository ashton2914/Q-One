# Q-One Desktop — Diseño de metrología (MTD)

[← Volver a la documentación de Q-One](../README.md)

El módulo **Metrología (MTD)** conecta los planos de ingeniería con los datos de calidad de producción. Te permite diseñar cómo se medirá cada cota en el laboratorio y en el taller, validar la capacidad del sistema de medición mediante **Análisis del Sistema de Medición (MSA)** y revisar diagnósticos estadísticos antes de confiar en las mediciones de producción.

---

## 1. Qué es MTD y cómo verificar y analizar un sistema de medición

### Propósito del Diseño de metrología (MTD)

Un plano define *cuáles* son las tolerancias de la pieza; el **Diseño de metrología** define *cómo* medirlas de forma consistente a través de dos canales complementarios:

- **Proceso de medición de laboratorio (`Lab`)**: Métodos de laboratorio de alta precisión (p. ej., CMM, proyector óptico, utillaje dedicado).
- **Calibre de taller (`Gage`)**: Herramientas de inspección en línea de producción (p. ej., galga de pasador, calibre pasa/no pasa, micrómetro) con frecuencia de inspección definida.

### Dos metodologías de verificación MSA

Antes de utilizar un sistema de medición en producción, **Verificar** y **Analizar** validan su repetibilidad, reproducibilidad y exactitud:

| Estudio | Aplica a | Método | Métricas clave |
| --- | --- | --- | --- |
| **GRR** (Gage R&R) | **Variable** (salidas numéricas continuas) | ANOVA de dos factores | GR&R total `% Tol`, Gage R&R total `% SV`, Categorías distintas (`ndc`), Variación de Repetibilidad frente a Reproducibilidad frente a Pieza a pieza |
| **ARR** (Concordancia de atributos) | **Atributo** (salidas pasa/falla `OK` / `NG`) | Análisis de concordancia y Kappa de Fleiss | % Dentro del evaluador, % Entre evaluadores, % Todos frente al estándar, `κ` de Fleiss, Tasa de omisión (`β`), Tasa de falsa alarma (`α`), además de Zona gris y %GRR analítico cuando se proporcionan valores de referencia numéricos |

### Ciclo de vida del módulo

MTD sigue un flujo de trabajo controlado en tres etapas:

1. **Diseño de metrología**: Redacta planes de Lab y Gage, figuras CAD geométricas y pasos de medición; luego haz clic en **Bloquear diseño**.
2. **Verificar**: Una vez bloqueado, introduce o importa los ensayos del estudio GRR / ARR.
3. **Analizar**: Inspecciona KPIs automatizados, veredictos (`PASS`, `MARGINAL`, `FAIL`) y gráficos de diagnóstico por cota.

---

## 2. Creación de un diseño de metrología en Q-One

### Requisitos previos y creación de un diseño

- Asegúrate de tener una **Pieza activa** con al menos un **Annotset bloqueado** en **Plano**.
- Abre **Metrología** en la barra de actividad y haz clic en **Nuevo diseño**.
- Introduce un **Nombre de diseño** y selecciona el **Annotset bloqueado** al que vincularlo.

### Selección de cotas

Los nuevos informes MTD comienzan vacíos para que puedas definir su alcance con claridad:

1. Haz clic en **Añadir cotas** en la lista de Cotas.
2. Selecciona cotas manualmente o usa filtros para selección por lotes: **Página**, **Clase** de anotación, rango de **N.º de globo** (p. ej., `1-10, 15`) y **Ocultar ya añadidas**.
3. Haz clic en **Añadir seleccionadas** para incluirlas. Eliminar una cota más adelante la oculta del informe sin perder los datos de diseño de medición que ya hayas redactado si vuelves a añadirla.

### Redacción de planes de laboratorio y calibre de taller

Para cada cota seleccionada, redacta las especificaciones en los cuadrantes **Proceso de medición de laboratorio** y **Calibre de taller**:

- **Múltiples planes (`+ Plan`)**: Añade varios planes candidatos por canal, alterna qué planes están activos/seleccionados (al menos uno debe permanecer seleccionado), renombra o elimina planes.
- **Metadatos del canal**:
  - *Lab*: **Nombre del equipo** (p. ej., `Zeiss Contura CMM`) y **Nombre del utillaje** (p. ej., `Datum A-B Nest`).
  - *Gage*: **Nombre del calibre** (p. ej., `Pin Gage 25.00`) y **Frecuencia de inspección** (p. ej., `100%`, `5 pcs / shift`).
- **Tipo de salida**: Elige **Variable** (dirige a **GRR** en Verificar/Analizar) o **Atributo** (dirige a **ARR**).
- **Estado de restricción**: Selecciona `Libre`, `Restringido` o `Restricción`.
- **Pasos de medición**: Escribe un paso y pulsa `⌘/Ctrl+Enter` (o haz clic en **Añadir**). Reordena los pasos arriba/abajo y escribe `@` para vincular **Elementos MTD** (`P1`, `L1`, círculos, elipses) o **Cotas / Puntos de anotación** directamente dentro de las instrucciones del paso.

### Creación de figuras de Lab y Gage

Usa los cuadrantes **Figuras de Lab** y **Figuras de Gage** para ilustrar la configuración, los datums y las trayectorias de palpado:

- **Añadir fuentes**: Haz clic en **Añadir plano vinculado** para traer el plano PDF vinculado, **Añadir imagen** para importar una foto o captura CAD, o pega directamente desde el portapapeles (`⌘/Ctrl+V`).
- **Herramientas de superposición de geometría CAD**:
  - **Seleccionar / Marco** y **Mano / Desplazar** (`Acercar/Alejar`, `Restablecer vista`, **Enfocar cota**).
  - **Colocar punto (`P1…`)**: Haz clic para colocar puntos, o escribe `@` para referenciar un punto de otra figura o una anotación `POINT` del Plano.
  - **Dibujar línea auxiliar (`L1…`)**: Conecta puntos o ejecuta **Ajustar línea**.
  - Herramientas de construcción de **Círculo (3+ ptos.)**, **Elipse (4+ ptos.)** y **Línea media (2 líneas o 2 ptos.)**.
  - **Mover y escalar** para ajustar superposiciones, y **Bloquear / Desbloquear figura** para proteger figuras terminadas.

### Revinculación y bloqueo del diseño

- **Revincular**: Cuando se publique un Annotset bloqueado más reciente, abre el menú `⋯` del diseño → **Revincular** para crear una nueva copia vinculada al Annotset bloqueado de destino. Los pasos de Lab/Gage migran directamente, mientras que las figuras PDF se desbloquean con un aviso `Revinculado: revisar alineación`.
- **Bloquear diseño**: Cuando tus planes y figuras de metrología estén completos, haz clic en **Bloquear diseño**. El bloqueo congela permanentemente todas las especificaciones y figuras del diseño (usa **Duplicar para editar** si necesitas cambios más adelante) y habilita **Verificar** y **Analizar**.

---

## 3. Adición de datos de verificación del sistema de medición (`Verificar`)

Cambia el selector superior de submódulo a **Verificar** (requiere un Diseño bloqueado):

1. **Elegir estudio y canal**: Selecciona **GRR** (Variable) o **ARR** (Atributo) y alterna entre **Lab** y **Gage**. Solo aparecen como columnas las cotas cuyo Tipo de salida del canal coincide con el estudio elegido.
2. **Configurar ajustes del estudio**: Haz clic en **Ajustes del estudio** para definir:
   - *Valores predeterminados de GRR*: `10` Piezas × `3` Operadores × `3` Ensayos, variación del estudio `6σ`, Aprobado `≤ 10%`, Marginal `≤ 30%`.
   - *Valores predeterminados de ARR*: `30` Piezas × `3` Evaluadores × `3` Ensayos, Concordancia aprobada `≥ 90%`, Fleiss' `κ` mín. `≥ 0.75`, Tasa de omisión máx. `β ≤ 2%`, Falsa alarma máx. `α ≤ 5%`.
3. **Generar filas**: Haz clic en **Aplicar y generar filas** para crear filas estructuradas `Pieza × Operador × Ensayo` (los valores existentes se conservan al regenerar).
4. **Introducir o importar datos**:
   - Escribe valores directamente o pega datos TSV desde exportaciones de Excel o CMM.
   - Usa **Rellenar hacia abajo**, **Añadir fila** o **Eliminar fila(s)**.
   - Para **ARR**, rellena la fila de **Estándares de referencia (`OK / NG`)** para cada Pieza (o introduce valores de referencia numéricos para desbloquear diagnósticos analíticos de zona gris). También puedes hacer clic derecho o usar **Establecer selección OK** / **Establecer selección NG** por lotes.
   - Haz clic en **Importar desde diseño…** para traer columnas de verificación coincidentes desde otro Diseño de metrología, o **Limpiar datos del estudio** para restablecer los valores manteniendo los ajustes.

---

## 4. Análisis de datos de verificación (`Analizar`)

Cambia a **Analizar** y selecciona cualquier cota en el estudio/canal correspondiente para inspeccionar resultados MSA en vivo y el **Veredicto** general (`PASS`, `MARGINAL`, `FAIL` o `NO DATA`).

### Panel GRR (Variable)

- **Tarjetas KPI**: **GR&R total (% Tol)**, **Gage R&R total (% SV)**, **Categorías distintas (`ndc`)**, **% Tol observado** y **% Valores repetidos**.
- **Gráficos de diagnóstico**:
  1. **Componentes de variación** (`Repeat` / `Repro` / `Part`)
  2. **Mediciones por pieza**
  3. **Mediciones por operador**
  4. **Interacción Pieza × Operador**
  5. **Gráfico R (Rango)**
  6. **Gráfico X̄ (Media)**

### Panel ARR (Atributo)

- **Tarjetas KPI**: **Dentro del evaluador**, **Entre evaluadores**, **Todos frente al estándar**, **Kappa de Fleiss (`κ`)**, **Tasa de omisión (`β`)** y **Falsa alarma (`α`)**.
- **Diagnósticos con referencia numérica** (cuando se introducen valores de referencia numéricos en Verificar): **Zona gris (%Tol)**, **Brecha de límite (%Tol)**, **%GRR analítico**, **Curva de probabilidad de detección** y comentarios de diagnóstico automatizados (distinguiendo entre alta capacidad del calibre, amplia dispersión de muestra o capacidad débil).
- **Gráficos y tablas**: **Concordancia de evaluadores (%)** y **Matriz de concordancia pieza por pieza**.

Usa **Ver en Plano**, **Ver en Diseño** y **Ver en Analizar** para saltar sin interrupciones entre la ubicación en el plano, el plan de medición y los resultados MSA de una cota.

---

**Anterior**: [← Plano y anotaciones](./drawing.md) · **Siguiente**: [Medición y análisis →](./measurement.md)
