# MEDFLOW — protocolo del laboratorio de intervenciones y estrés sintético

- **Versión:** 1.0.0
- **Fecha:** 2026-12-23
- **Estado:** implementado para validación de software; no validado clínicamente
- **Clasificación:** datos y resultados `SYNTHETIC_ONLY`
- **Motor:** simulación discreta de ocho horas, semillas reproducibles y diseño combinatorio

## 1. Objetivo y límites

El laboratorio construye escenarios longitudinales sintéticos y aplica perturbaciones controladas para probar la integridad de los flujos de MEDFLOW, el comportamiento de la simulación y la resistencia de los adaptadores ante fallos de datos y capacidad.

En esta versión, **intervención** significa un cambio hipotético del sistema operativo hospitalario o de la calidad del dato: aumento de demanda, reducción/refuerzo de personal agregado, saturación de camas, retraso/interrupción diagnóstica, cambio de centro, datos faltantes, duplicados, desfase temporal, cambio de esquema o unidad incompatible.

No se simulan efectos de medicamentos, procedimientos quirúrgicos ni tratamientos sobre resultados fisiológicos. Tampoco se producen diagnósticos, pronósticos, etiquetas clínicas de referencia ni recomendaciones terapéuticas. Los parámetros operativos son supuestos explícitos de prueba; no son cifras del sistema sanitario de Querétaro.

El conjunto generado es de **evaluación y aseguramiento de software**. No es una cohorte clínica, no es un gemelo digital, no prueba eficacia, no autoriza entrenamiento con pacientes y no es evidencia de capacidad real.

## 2. Base metodológica

### 2.1 Generación longitudinal

Synthea y el marco PADARSER proponen construir historiales longitudinales enteramente sintéticos a partir de estadísticas públicas, mapas de atención, guías y máquinas de estados inspeccionables. El enfoque favorece secuencias temporales coherentes y procedencia explícita, frente a muestrear filas independientes. Synthea advierte que su propósito es desarrollo, innovación y educación; la información sintética no sustituye datos reales para descubrimiento clínico.

### 2.2 Diseño experimental

Se combinan cuatro estrategias:

1. **Escenario base:** sirve como control reproducible.
2. **One-factor-at-a-time (OFAT):** cambia un factor por vez para interpretar la dirección del efecto dentro del simulador.
3. **Cobertura combinatoria por pares:** usa un covering array construido de forma determinista para cubrir todas las combinaciones de niveles de cada pareja de factores.
4. **Escenario compuesto extremo:** combina condiciones de alta demanda, falta de personal, capacidad de camas crítica, interrupción diagnóstica y corrupción de datos.

NIST describe las covering arrays como una adaptación del diseño de experimentos para comprobar interacciones entre factores. La cobertura por pares es una reducción eficiente del espacio de pruebas, **no una garantía de suficiencia**: NIST también documenta que ciertos fallos necesitan cobertura de tres o más factores. Por eso el laboratorio agrega OFAT y un paquete extremo; las futuras pruebas de riesgos críticos deben aumentar la fuerza a 3-way/4-way o model-checking dirigido.

### 2.3 Verificación y validación

Se separan los conceptos:

- **Verificación:** el código implementa las reglas especificadas (pruebas unitarias, invariantes, reproducibilidad, idempotencia, contratos y análisis de extremos).
- **Validación interna / face validity:** las salidas son coherentes con el modelo conceptual y sus supuestos.
- **Validación externa/predictiva:** comparación con datos de centros reales que no participaron en el ajuste, además de revisión por profesionales que conozcan el flujo local.
- **Utilidad para IA:** una tarea posterior debe tener objetivo, referencia independiente y conjunto de prueba separado. Sin ello no se informa exactitud clínica.

La revisión sistemática de simulación discreta en urgencias de Doudareva y Carter señala precisamente la necesidad de validar explícitamente los modelos de flujo de pacientes, en vez de asumir que una simulación funciona por ser ejecutable.

## 3. Factores y niveles

El diseño utiliza seis dimensiones:

| Factor | Niveles de prueba | Qué estresa |
|---|---|---|
| Demanda | normal, surge, extrema | colas y latencia de atención |
| Personal agregado | normal, escasez, refuerzo | capacidad de servicio y espera |
| Camas disponibles | normal, restringida, crítica | boarding y asignación |
| Diagnóstico | normal, retrasado, interrumpido | colas y resultados pendientes |
| Calidad del dato | limpio, faltantes, duplicados, desfase, cambio de esquema, unidad incompatible, corrupción combinada | validación de entrada y fail-closed |
| Centro | site_a, site_b, site_c | variación de parámetros entre centros |

Los números de demanda, tiempos, slots y camas que aparecen en el motor son **parámetros sintéticos de ingeniería** heredados/ampliados del simulador actual. No son prevalencias, estadísticas oficiales ni estimaciones operativas de hospitales mexicanos.

## 4. Construcción del caso sintético

Cada caso recibe referencias artificiales con prefijo `SYN-`, una clase de presentación amplia (no diagnóstico), una banda demográfica artificial y eventos de flujo:

`arrival → triage → assessment → diagnostic_order → diagnostic_result → disposition_review`

La secuencia cambia únicamente por la intervención declarada. Los casos no contienen nombre, CURP, NSS, teléfono, correo, domicilio, número de expediente ni identificadores de personas reales.

Las perturbaciones de calidad son intencionales y conocidas por el oráculo de prueba:

- **Missingness:** falta una referencia obligatoria; se conserva la ausencia, no se inventa el valor.
- **Duplicate event:** repite el mismo identificador de evento; el validador lo detecta y no duplica el evento normalizado.
- **Clock skew:** altera el orden temporal; la entrada se rechaza, no se corrige silenciosamente.
- **Schema shift:** introduce un código no reconocido; no se convierte a un código válido por aproximación.
- **Unit shift:** declara una unidad incompatible; no se convierte sin una regla de unidades versionada.
- **Mixed corruption:** combina los defectos para probar interacciones.

## 5. Intervenciones operativas

La simulación aplica recursos agregados hipotéticos: tasa de llegadas, slots de personal, número de camas disponibles y slots/tiempo medio de diagnóstico. Usa semillas comunes y réplicas independientes para comparar escenarios.

Las métricas resultantes son operativas y del simulador: llegadas, valoraciones completadas, espera media y p90, utilización agregada, órdenes/resultados diagnósticos, ingresos solicitados, ingresos asignados, pacientes en boarding y no asignados al horizonte.

Un cambio favorable en el simulador no demuestra que una política sea causalmente eficaz en un hospital. Para estimar un efecto causal real harían falta una pregunta de intervención definida, supuestos causales, datos adecuados, control de confusión, validación del diseño y revisión institucional.

## 6. Oráculos y criterios de aceptación

Cada ejecución comprueba:

- Repetibilidad: mismo seed y opciones producen el mismo reporte.
- Cobertura combinatoria: 100% de las parejas de factor-nivel declaradas.
- Detección: todas las anomalías deliberadamente inyectadas se reconocen.
- Fail-closed: un caso con campos requeridos faltantes, códigos no conocidos, unidades incompatibles, eventos duplicados o cronología inválida no pasa como entrada válida.
- No-imputación: los campos faltantes permanecen faltantes y el contador `missingValuesImputed` es cero.
- Idempotencia: eventos repetidos no se duplican en la secuencia normalizada.
- Integridad de recursos: camas asignadas, admisiones y pacientes no asignados se reconcilian.
- Gobernanza: ninguna ejecución queda marcada como elegible para entrenamiento clínico o uso asistencial.

La cobertura de líneas o ramas del código no reemplaza la cobertura de combinaciones, y ambas son distintas de la validez clínica.

## 7. Ejecución

### Smoke test

```bash
npm run simulation:interventions:smoke
```

### Campaña de estrés

```bash
npm run simulation:interventions:stress
```

La campaña de estrés usa 400 casos por escenario y 10 réplicas por escenario. El reporte JSON se escribe en:

`simulation/interventions/output/stress-report.json`

### API DEMO

- `GET /api/synthetic-hospital/intervention-lab/scenarios`
- `POST /api/synthetic-hospital/intervention-lab/run`

El endpoint HTTP acepta un máximo de 500 casos por escenario y 20 réplicas por solicitud. Los datos son volátiles, sintéticos y de solo demostración.

## 8. Métricas que aún no pueden afirmarse

No se calcula ni publica:

- exactitud, sensibilidad, especificidad, AUC o calibración clínica;
- impacto clínico o beneficio para pacientes;
- equidad clínica entre subgrupos reales;
- fidelidad frente a un EHR real;
- riesgo de reidentificación de una cohorte real;
- capacidad instalada o productividad real de un hospital.

Achterberg et al. recomiendan evaluar los EHR sintéticos por fidelidad de variables y secuencias, discriminación sintético-vs-real, utilidad en tareas posteriores y riesgo de inferencia de atributos. Esos análisis comparativos necesitan un conjunto de referencia real autorizado y separado; el laboratorio actual no posee ni presupone ese conjunto.

## 9. Ruta de maduración para presentar a un hospital

**Etapa A — prototipo técnico:** reproducibilidad, cobertura combinatoria, oráculos, robustez de APIs, carga, seguridad y evidencia de defectos corregidos. Es el alcance de esta primera implementación.

**Etapa B — validez local retrospectiva:** convenio y autorización institucional; modelo de datos y diccionario; datos agregados o desidentificados conforme a gobernanza; calibración de parámetros; evaluación temporal y por servicio; revisión de especialistas; evaluación externa que no reutilice datos de entrenamiento.

**Etapa C — modo sombra prospectivo:** lectura controlada, sin recomendaciones que alteren atención ni escrituras automáticas; supervisión humana; registro, alertas, rendimiento, fallos, carga de trabajo y análisis de seguridad.

**Etapa D — evaluación clínica:** sólo tras protocolo, comité, autorización institucional/regulatoria aplicable, análisis de riesgos y evaluación clínica prospectiva. DECIDE-AI recomienda estudiar la interacción humano-IA, la curva de aprendizaje y la variabilidad de pacientes/operadores en las primeras etapas; FUTURE-AI requiere robustez, validez local, trazabilidad, control de calidad y evaluación externa.

No se debe saltar de Etapa A a uso asistencial por haber generado muchos casos sintéticos.

## 10. Referencias

1. Walonoski J, et al. **Synthea: An approach, method, and software mechanism for generating synthetic patients and the synthetic electronic health care record.** *JAMIA*. 2018. DOI: [10.1093/jamia/ocx079](https://doi.org/10.1093/jamia/ocx079).
2. Achterberg JL, Haas MR, Spruit MR. **On the evaluation of synthetic longitudinal electronic health records.** *BMC Medical Research Methodology*. 2024;24:181. DOI: [10.1186/s12874-024-02304-4](https://doi.org/10.1186/s12874-024-02304-4).
3. Lautrup AD, et al. **SynthEval: A Framework for Detailed Utility and Privacy Evaluation of Tabular Synthetic Data.** 2024. [arXiv:2404.15821](https://arxiv.org/abs/2404.15821).
4. Kacker RN, Kuhn DR, Lei Y, et al. **Combinatorial Testing for Software: An Adaptation of Design of Experiments.** *Measurement*. 2013;46(9):3745–3752. DOI: [10.1016/j.measurement.2013.02.021](https://doi.org/10.1016/j.measurement.2013.02.021).
5. Doudareva E, Carter M. **Discrete-event simulation for emergency department modelling: A systematic review of validation methods.** *Operations Research for Health Care*. 2022; article 100340. DOI: [10.1016/j.orhc.2022.100340](https://doi.org/10.1016/j.orhc.2022.100340).
6. Vasey B, et al. **DECIDE-AI: Reporting guideline for the early-stage clinical evaluation of decision support systems driven by artificial intelligence.** *Nature Medicine*. 2022. DOI: [10.1038/s41591-022-01772-9](https://doi.org/10.1038/s41591-022-01772-9).
7. Lekadir K, et al. **FUTURE-AI: international consensus guideline for trustworthy and deployable artificial intelligence in healthcare.** *BMJ*. 2025;388:e081554. DOI: [10.1136/bmj-2024-081554](https://doi.org/10.1136/bmj-2024-081554).
