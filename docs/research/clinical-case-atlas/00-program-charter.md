# MEDFLOW Clinical Case Atlas — Programa de historias clínicas longitudinales sintéticas

**Versión:** 0.1.0  
**Fecha de corte:** 21 de diciembre de 2026  
**Estado:** investigación y prototipo de ingeniería; las historias de ejemplo requieren adjudicación clínica independiente.  
**Ámbito:** formación, pruebas de flujo documental, evaluación de calidad de captura, pruebas de interoperabilidad y evaluación controlada de herramientas de IA. No es un sistema de diagnóstico ni un repositorio de pacientes reales.

## 1. Objetivo

Construir una biblioteca escalable de historias clínicas sintéticas, de complejidad progresiva y carácter longitudinal, redactadas en español médico claro y de alto nivel profesional. Cada caso debe permitir reconstruir qué sabía el equipo en cada momento, qué observó, qué interpretó, qué decidió, qué resultado obtuvo y qué quedó pendiente.

El estándar de calidad no será la longitud, el dramatismo ni la cantidad de diagnósticos. Será la **completitud clínicamente pertinente, consistencia temporal, fidelidad a la evidencia, trazabilidad y capacidad de revisión**. La prosa debe ser elegante y precisa, nunca ornamental al grado de ocultar datos, ambigüedad, incertidumbre o decisiones.

## 2. Escala: qué significa «un millón de historias»

El programa se diseña para poder alojar hasta 1,000,000 de expedientes longitudinales sintéticos, pero este repositorio **no declara que ese millón ya exista ni que pueda redactarse y validarse de una sola vez**. Un millón de historias completas exige una estrategia por capas:

1. **Casos maestros clínicos:** escenarios escritos o adjudicados por profesionales, cada uno con fuentes, trayectoria y criterios de validez.
2. **Familias de casos:** variantes controladas dentro de un mismo proceso fisiopatológico, con límites clínicos explícitos y relaciones causales preservadas.
3. **Instancias sintéticas:** expedientes derivados de una familia mediante parámetros versionados, semilla reproducible y validadores; las variantes no pueden alterar arbitrariamente la fisiología ni introducir combinaciones no revisadas.
4. **Lote de liberación:** manifiesto con hashes, versión del generador, catálogo de conceptos, reglas, fuentes, división train/dev/test y reporte de defectos.

No se permitirá presentar un millón de permutaciones de edad, sexo, fechas o números como un millón de casos clínicamente distintos. La unidad de diversidad será la trayectoria clínica y su pregunta de aprendizaje/evaluación.

## 3. Usos permitidos y no permitidos

### Permitidos
- pruebas de interfaz, captura, notas, revisión, enrutamiento, firma simulada e interoperabilidad;
- enseñanza y discusión de razonamiento clínico, con revisión docente;
- evaluación de exhaustividad, temporalidad, resumen, extracción y consistencia documental;
- pruebas de carga con datos explícitamente sintéticos;
- experimentos de IA en entornos aislados, sin decisiones asistenciales.

### Prohibidos
- tratar una historia sintética como paciente real o incorporarla al expediente asistencial de una persona;
- utilizar una respuesta del generador como diagnóstico, indicación, prescripción, pronóstico o firma;
- afirmar que un caso está «validado por adscrito» sin identidad, especialidad, revisión y acta de adjudicación verificables;
- inferir que un modelo es clínicamente seguro porque obtiene buena puntuación en este corpus;
- mezclar datos reales, pseudonimizados o procedentes de expedientes sin un marco de acceso, consentimiento/base jurídica, comité, seguridad y evaluación de reidentificación aprobados.

## 4. Principios no negociables

1. **Sintético por diseño:** no copiar ni parafrasear expedientes de pacientes identificables. Los casos seed se componen desde cero a partir de conocimiento médico y fuentes citadas.
2. **No inventar normalidad:** ausencia de un dato no equivale a un hallazgo negativo. Se distingue `unknown`, `not_assessed`, `unavailable`, `patient_declined` y `not_applicable`.
3. **Evidencia primero:** cada resultado crudo tiene método, muestra/modalidad, unidad, tiempo, fuente sintética y estado. Cada afirmación narrativa debe enlazar a evidencia o marcarse como razonamiento profesional simulado.
4. **Tiempo explícito:** separar tiempo clínico efectivo, adquisición, resultado, registro y firma/revisión.
5. **Incertidumbre preservada:** diagnóstico diferencial, grado de certeza, discordancias y pruebas pendientes no se borran al redactar.
6. **Una sola verdad no se impone por prosa:** texto narrativo, medición, interpretación y decisión son capas distintas.
7. **Sin automatización de autoridad:** toda nota permanece como borrador; la firma clínica real pertenece a un profesional autorizado y nunca al generador.
8. **Versionado inmutable:** los cambios generan nuevas versiones, conservan el original y dejan una relación `supersedes`/`amends`.
9. **No confundir codificación:** el texto clínico se conserva; CIE-10 y otros códigos se agregan como clasificación/terminología complementaria.
10. **Calidad antes de volumen:** un caso con discordancia no resuelta no entra al conjunto gold ni al split de prueba.

## 5. Escala de complejidad

La progresión se aplica a las dimensiones del caso, no a su gravedad dramatizada:

| Nivel | Complejidad | Capacidades que deben probarse |
|---|---|---|
| 1 | Proceso agudo acotado, diagnóstico relativamente directo, un servicio | Historia completa, exploración, estudios básicos, plan y seguimiento |
| 2 | Comorbilidad o diagnóstico alternativo relevante | Conciliación de antecedentes/fármacos, diferenciales, respuesta y reevaluación |
| 3 | Dos o más sistemas, resultados seriados, interconsulta | Trayectoria temporal, resolución de discrepancias, responsabilidad entre servicios |
| 4 | Deterioro orgánico, cuidados críticos/procedimiento o incertidumbre alta | Soporte de órgano, decisiones secuenciales, riesgos, cambios de hipótesis, eventos adversos |
| 5 | Multimorbilidad, evidencia discordante, múltiples transiciones y seguimiento prolongado | Integración multidisciplinaria, causalidad temporal, continuidad, resultados tardíos y límites de atribución |

El nivel no debe usarse como etiqueta de pronóstico, mérito o valor del paciente.

## 6. Catálogo de diversidad

Las familias se organizarán por sistema y servicio, evitando que un diagnóstico aislado represente toda una especialidad:

- Medicina interna: diabetes, trastornos hidroelectrolíticos, enfermedad renal, anemia, autoinmunidad, hepatopatía y multimorbilidad.
- Urgencias y terapia intensiva: sepsis, choque, falla respiratoria, alteración del estado mental, intoxicaciones y reanimación.
- Cardiología: síndrome coronario, insuficiencia cardiaca, arritmias, valvulopatía y síncope.
- Neumología: neumonía, EPOC/asma, tromboembolia, enfermedad intersticial y ventilación.
- Infectología: foco no claro, bacteriemia, resistencia, infección asociada a dispositivos e infecciones oportunistas.
- Cirugía y anestesia: abdomen agudo, perioperatorio, complicaciones, transfusión y recuperación.
- Ginecoobstetricia: embarazo, puerperio, urgencias obstétricas y patología ginecológica.
- Pediatría/neonatología: enfermedad por edad, crecimiento, transición neonatal y seguridad farmacológica.
- Neurología/neurocirugía: evento vascular, crisis, estado epiléptico, infección y deterioro cognitivo agudo.
- Oncología/hematología: diagnóstico por etapas, anatomía patológica, toxicidad, soporte y cuidados paliativos.
- Ortopedia/rehabilitación: trauma, infección osteoarticular, funcionalidad y rehabilitación longitudinal.
- Psiquiatría/adicciones: evaluación longitudinal y seguridad, con lenguaje no estigmatizante y separación entre relato, observación y diagnóstico.

La priorización de familias futuras debe basarse en carga de enfermedad, frecuencia de los flujos hospitalarios, riesgo de error, disponibilidad de guías y pertinencia para instituciones mexicanas; no en una distribución aleatoria de diagnósticos.

## 7. Criterio de redacción «nivel adscrito»

La nota debe leerse como una reconstrucción clínica rigurosa, no como una novela. Cada nota debe poder contestar:
- ¿Cuál era el problema que motivó esta atención y cómo evolucionó?
- ¿Qué dijo el paciente/familia y qué observó directamente el equipo?
- ¿Qué hallazgos positivos y negativos son relevantes, y de dónde proceden?
- ¿Qué estudios se realizaron, qué muestran literalmente y qué no permiten concluir?
- ¿Qué diagnósticos compiten, cuál es el nivel de certeza y qué dato cambiaría la decisión?
- ¿Qué se hizo, por qué, quién quedó responsable y qué respuesta se observó?
- ¿Qué falta por completar, comunicar o vigilar?

Redacción: terminología precisa, sintaxis limpia, cronología clara, densidad informativa alta y ausencia de adjetivos vacíos. No usar «sin datos de» como sustituto de exploración documentada; no expandir un hallazgo a un sistema completo si no se exploró; no escribir «estable» sin describir los parámetros que sostienen esa conclusión.

## 8. Aprobación de un caso

Estados: `draft` → `technical_review` → `clinical_review` → `adjudicated` → `released` / `rejected`.

La liberación exige:
- validación estructural y semántica automatizada;
- revisión de congruencia fisiopatológica y temporal;
- revisión independiente por al menos dos profesionales clínicos de la especialidad pertinente en casos de complejidad 3–5;
- resolución documentada de desacuerdos;
- referencias clínicas pertinentes, vigentes en la fecha de corte y con jurisdicción explicitada;
- comprobación de que no se introdujeron datos reales o identificadores;
- informe de limitaciones y usos permitidos.

Un pase de pruebas de software no equivale a validación clínica.

## 9. Métricas

- completitud de campos aplicables, con denominador explícito;
- proporción de afirmaciones con fuente trazable;
- contradicciones temporales y clínicas por caso;
- hallazgos negativos no respaldados;
- resultados sin unidad/método/tiempo;
- diagnósticos sobrerrepresentados y cobertura por especialidad/edad/contexto;
- acuerdo entre revisores y tasa de adjudicación;
- errores de codificación y pérdida de matiz al mapear terminología;
- continuidad de seguimiento: resultado pendiente, responsable y cierre;
- utilidad por tarea del corpus y desempeño por estrato, no únicamente una métrica global.

No usar una única puntuación global que permita compensar una alucinación clínica grave con buena gramática.

## 10. Límites del primer incremento

El primer incremento crea el contrato, validador y un pequeño conjunto seed para probar el método. No produce un millón de expedientes, no sustituye la autoría de un médico, no está validado como gold standard, no reproduce todas las variantes de práctica mexicana y no demuestra seguridad de ninguna IA. Se ampliará solo mediante módulos clínicos versionados y revisión especializada.