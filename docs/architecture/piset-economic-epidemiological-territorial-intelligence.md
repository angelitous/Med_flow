# MEDFLOW — PISET: arquitectura económica, epidemiológica y territorial

**Versión:** 0.1.0 · **Fecha:** 2026-12-21  
**Estado:** propuesta arquitectónica; requiere revisión institucional, jurídica, clínica, epidemiológica y financiera.  
**Territorio inicial de validación:** Querétaro, México.  
**Dependencia arquitectónica:** extiende ADR-022; no reemplaza el motor de censos existente.

## 1. Propósito

PISET (Pathway de Inteligencia Sanitaria, Económica y Territorial) conecta necesidad poblacional, carga de enfermedad, capacidad de atención, utilización de recursos, costos, resultados y geografía. Apoya planeación, monitoreo y evaluación institucional; no reemplaza juicio clínico ni sistemas transaccionales de origen.

Preguntas que deberá responder con datos calificados:
- ¿Qué demanda sanitaria se observa y qué parte de la población queda fuera de los registros?
- ¿Qué enfermedades y resultados cambian por edad, sexo, territorio y periodo?
- ¿Dónde existen brechas de personal, camas, equipo, diagnóstico o medicamentos?
- ¿Cuánto recurso consume un episodio y qué parte es costo, gasto, presupuesto o tarifa?
- ¿Qué señales justifican revisión y qué intervención se realizó?
- ¿Cómo cambian acceso, calidad, costo y equidad después de una intervención?

## 2. Decisión de integración con el repositorio

MEDFLOW ya tiene ADR-022 y contratos para definición/ejecución de censos. ADR-022 diferencia cuatro familias: ocupación operativa, servicio/equipo de atención, cohorte de enfermedad y capacidad/personal. También establece autoridad de fuentes, unidad de conteo, frescura, reconciliación, snapshots históricos reproducibles, controles de identidad y restricciones de acceso.

**Decisión:** PISET extiende el motor ADR-022 con nuevas definiciones, proyecciones y analítica. No construye un segundo censo ni duplica contratos. Los dashboards consumen read models reconstruibles; no son fuente de verdad.

## 3. Diagnóstico del sistema mexicano: dominios que PISET debe medir

El diagnóstico no implica que todos los problemas estén presentes en todos los hospitales. Cada instalación necesita línea basal y validación local.

| Dominio | Problema documentado a nivel nacional/sistema | Requisito MEDFLOW |
|---|---|---|
| Fragmentación | Subsistemas, redes y registros institucionales con reglas y coberturas diferentes; una revisión OCDE de 2022 describió 65 sistemas de expediente electrónico en el sector público. | Registro de autoridad por campo/dominio, adaptadores institucionales, continuidad y referencia/cierre. |
| Financiamiento | OCDE 2025: USD 1,588 PPA per cápita y 5.9% PIB en gasto sanitario de México; promedios OCDE USD 5,967 y 9.3%. | Libro analítico y presupuesto, costo real, pago y tarifa separados. |
| Protección financiera | INEGI CSSSM 2024: hogares aportaron MXN 800,733 millones en gasto directo y MXN 318,261 millones por trabajo no remunerado de cuidados; medicamentos representaron 45.4% del consumo directo de salud de hogares. | Carga económica familiar desde fuentes poblacionales; nunca confundirla con costo contable del hospital. |
| Atención primaria | Debilidad de prevención, primer contacto y continuidad contribuye a presión sobre servicios especializados; medirlo por región y población cubierta. | Medidas de acceso, detección, continuidad, referencia completada y hospitalización potencialmente evitable, con ajuste. |
| Personal | OCDE 2025: 2.7 médicos y 3.0 enfermeras por 1,000 habitantes, vs 3.9 y 9.2 promedio OCDE. | Separar plaza autorizada, contratado, programado, presente, asignado y disponible. |
| Infraestructura | OCDE 2025: 1 cama hospitalaria por 1,000 habitantes y 10 equipos TC/RM/PET por millón, vs 4.2 y 51 promedio OCDE. | Inventario con estado funcional, mantenimiento, personal habilitado, horario y capacidad real. |
| Abasto | Programa Sectorial 2025–2030 cita ENSANUT 2023: 73% obtuvo medicamentos prescritos en el centro de atención; surtimiento completo fue 65.61% en 2022. | Prescripción–surtimiento, stock utilizable, lote/caducidad, consumo, reposición y tratamiento interrumpido. |
| Calidad | OCDE reporta resultados comparativos desfavorables en algunos indicadores post-infarto y EVC; datos no vinculados impiden atribución causal hospitalaria. | Estructura–proceso–resultado, case-mix y limitaciones visibles. |
| Datos | SINBA ofrece cubos distintos para egresos, establecimientos, defunciones, nacimientos, recursos, servicios, urgencias y población; cobertura y estatus definitivo/preliminar cambian por serie/año. | Catálogo de datasets, contratos y linaje; no concatenar universos heterogéneos. |
| Acceso territorial | Presencia de una unidad no demuestra acceso efectivo; importan viaje, transporte, capacidad, personal, servicios y población competidora. | GIS de acceso con capacidad y tiempo; supuestos y cobertura explícitos. |

Los indicadores OCDE son comparativos nacionales; no son objetivos automáticos de un hospital individual. La información pública de INEGI/SINBA requiere conservar universo, periodo, versión y limitaciones.

## 4. Economía hospitalaria

La economía hospitalaria no puede reducirse a maximización de ingresos o minimización de costos. Incertidumbre de la necesidad clínica, capacidad de reserva, externalidades, terceros pagadores y heterogeneidad de pacientes obligan a analizar costo, calidad, acceso y equidad juntos (Arrow, 1963).

### 4.1 Ledger económico separado

PISET mantendrá conceptos distintos:
- presupuesto autorizado, modificado y disponible;
- compromiso, devengo, ejercicio y pago conforme al catálogo contable aplicable;
- costo real de recursos consumidos;
- costo contable/económico y costo asignado;
- tarifa institucional o interinstitucional;
- compensación validada, cuenta por cobrar, monto pagado y estado de liquidación;
- costos directos, indirectos, fijos, variables, capital y capacidad de reserva.

No se inferirá que una desviación de costo es desperdicio ni que la capacidad no utilizada es eliminable. Guardias, camas de reserva y servicios de baja frecuencia pueden ser necesarios para resiliencia y atención de urgencias.

### 4.2 Método inicial: TDABC

Time-Driven Activity-Based Costing se propone como primer método de costeo, sujeto a disponibilidad y validación de datos:
- **Tasa de costo de capacidad** = costo del pool de recursos del periodo / minutos de capacidad práctica disponible.
- **Costo de tiempo de actividad** = tasa de costo por minuto × minutos atribuibles a la actividad.
- **Costo directo del episodio** = cantidades consumidas × costo unitario verificable + tiempo atribuible de personal/equipo.
- **Costo total asignado** = costo directo + indirectos asignados mediante drivers explícitos + depreciación/costo de capital aplicable.
- **Capacidad no utilizada** = capacidad práctica disponible − capacidad utilizada; informar por separado, sin concluir que debe recortarse.

Reglas: conservar moneda/año de precios; distinguir observado/estimado/estándar; reconciliar pools con Finanzas; justificar drivers; realizar sensibilidad; armonizar case-mix y alcance antes de comparar hospitales. Costo no equivale a tarifa, gasto pagado o presupuesto.

### 4.3 Centros de costo iniciales

Urgencias, consulta externa, hospitalización, quirófano/recuperación, UCI, laboratorio, imagenología, farmacia, CEyE, banco de sangre, nutrición, trabajo social, transporte, mantenimiento/ingeniería biomédica, administración y servicios generales. La estructura final se deriva del organigrama y catálogo contable local.

## 5. Arquitectura funcional

| Componente | Responsabilidad | Salida verificable |
|---|---|---|
| PISET-GOV | Evidencia, fuentes, definiciones, propietarios, versiones, permisos. | Cada métrica/modelo/alerta tiene owner y versionado. |
| PISET-ING | Adaptadores batch/event/API/archivo para sistemas locales y fuentes públicas. | Manifiestos, extractos idempotentes y linaje. |
| PISET-DQ | Validación, faltantes, duplicados, reconciliación, cobertura y frescura. | Perfil de calidad por fuente/campo/periodo. |
| PISET-POP | Denominadores y perfil poblacional por geografía/periodo. | Línea basal con universo e incertidumbre. |
| PISET-EPI | Definiciones de caso, cohortes, tasas, tendencias y vigilancia. | Cohortes versionadas y medidas reproducibles. |
| PISET-GEO | Geografía, establecimientos, red de transporte y accesibilidad. | Mapas de acceso y necesidad con supuestos. |
| PISET-RES | Personal, camas, equipo, insumos, servicios y capacidad. | Capacidad nominal vs funcional vs disponible. |
| PISET-ECON | Costos, centros de costo, presupuesto, costo por episodio y carga familiar. | Ledger analítico conciliable. |
| PISET-RISK | Reglas/modelos, calidad de entrada, severidad y escalamiento. | Alerta explicable, asignada y auditable. |
| PISET-PLAN | Escenarios, priorización y evaluación de intervenciones. | Comparativo de escenarios e informe de impacto. |
| PISET-EXP | Dashboards, reportes y APIs autorizadas. | Salida reproducible con fuente, fecha, cobertura y versión. |

### 5.1 Flujo de datos

1. Registrar dataset, autoridad, licencia, finalidad, cobertura, periodo y contrato.
2. Ingerir bajo identidad de servicio y contexto institucional.
3. Validar integridad, estructura, versión, códigos, fechas y duplicados.
4. Conservar manifiesto/checksum y staging conforme a política de retención.
5. Mapear modelo canónico conservando valor y código originales.
6. Ejecutar calidad y poner ambigüedades en cuarentena.
7. Reconciliar con el sistema autoritativo.
8. Calcular medidas versionadas y snapshots.
9. Evaluar alertas solo si frescura y calidad satisfacen gates.
10. Presentar incertidumbre y responsable; registrar revisión, acción y resultado.

### 5.2 Modelo mínimo

Institution, Facility, Service, SourceSystem, SourceDataset, SourceRecord, ImportBatch, PatientRef opaca, EncounterRef, Condition, CaseDefinition, CohortMembership, GeoUnit, PopulationDenominator, Resource, CapacitySnapshot, StaffAssignment, CostPool, CostRate, CostEvent, EpisodeCost, MeasureDefinition, MeasureResult, Alert, Review e Intervention.

Conservar separado: effective_at, recorded_at, received_at, computed_at y corrected_at. Las correcciones generan nuevos snapshots relacionados; no sobrescriben el histórico.

## 6. Epidemiología y censos de enfermedad

Cada perfil de enfermedad declara: propósito, código/terminología y versión, definición de caso, criterios de inclusión/exclusión, ventana temporal, fuente de autoridad, estado (sospechoso/probable/confirmado/descartado/histórico/no resuelto), linkage/deduplicación, numerador, denominador, geografía, cobertura, incertidumbre y owner clínico/epidemiológico.

Dominios iniciales a evaluar: diabetes/metabólicas; hipertensión/cardiovascular; enfermedad renal crónica; cánceres prioritarios; respiratorias crónicas; tuberculosis/VIH/hepatitis; dengue/vectoriales; salud materno-infantil; infecciones asociadas a atención/resistencia antimicrobiana; lesiones y salud mental.

Fórmulas:
- Incidencia acumulada = casos nuevos que cumplen definición / población inicialmente en riesgo.
- Tasa de incidencia = casos nuevos / persona-tiempo en riesgo × factor de escala.
- Prevalencia de periodo = personas que cumplen definición / población de referencia.
- Mortalidad específica = defunciones por causa / población correspondiente × factor de escala.
- Letalidad = defunciones entre casos / casos que cumplen definición.
- Estandarización = suma de tasas específicas por edad multiplicadas por pesos de población estándar.

Los egresos y consultas son eventos de atención, no incidencia o prevalencia poblacional por sí solos. Una mención textual o extracción NLP/LLM puede abrir candidato, nunca confirmar automáticamente un caso.

## 7. Inteligencia geoespacial

Capas: unidades geoestadísticas oficiales versionadas; denominadores poblacionales; unidades CLUES; servicios realmente disponibles; personal, equipo, horario y capacidad; red vial/transporte; indicadores socioeconómicos/ambientales; eventos agregados por residencia o lugar de atención (no confundir).

Métodos candidatos: tasas por área con denominador apropiado y ajuste por edad/sexo; tiempo de viaje y zonas de captación; 2SFCA/e2SFCA para oferta, capacidad y población competidora; AccessMod para accesibilidad física; Moran's I, Getis-Ord Gi* o SaTScan cuando supuestos, tamaño muestral, población en riesgo y corrección por multiplicidad sean adecuados; modelos bayesianos de áreas pequeñas para conteos escasos.

Protecciones: no mostrar domicilio exacto; suprimir celdas pequeñas; diferenciar residencia, sitio de atención y ocurrencia; mostrar subregistro, cobertura, movilidad y acceso a diagnóstico; nunca inferir causalidad de correlación ecológica. El mapa es apoyo a planeación, no etiqueta de población o colonia.

## 8. Fuentes y contratos

Fuentes públicas iniciales:
- INEGI EIC 2025: denominadores y perfil sociodemográfico; respetar diseño muestral y universos de vivienda particular/colectiva.
- INEGI Cuenta Satélite del Sector Salud 2024 y ENIGH: economía sectorial y gasto de hogares; no estiman costo hospitalario individual.
- INEGI Defunciones: mortalidad; diferenciar preliminar/definitivo, residencia/ocurrencia y fecha/registro.
- DGIS/SINBA: servicios, egresos, establecimientos, recursos, urgencias, nacimientos, defunciones; series específicas por institución/año.
- SINAVE/SUIVE/RHOVE: vigilancia y eventos de su competencia; no constituyen prevalencia completa de todas las enfermedades.
- CLUES: identidad de establecimiento; no prueba que cada servicio esté disponible u operativo.
- CONAPO: proyecciones demográficas; no mezclar con EIC/censo sin regla explícita.
- Programa Sectorial, DOF, OCDE, OMS/OPS: prioridades, regulación y marcos metodológicos; no sustituyen datos observados locales.
- Fuentes internas: ADT/HIS, EHR, LIS, RIS/PACS, farmacia, ERP/contabilidad, nómina/turnos, mantenimiento, biomédica, referencia y calidad.

Cada fuente declara productor, autoridad, licencia/base de uso, universo, granularidad, frecuencia, periodo, retraso, campos, terminología, controles de calidad, transformaciones, fecha de extracción y responsable. Cada medida declara fórmula, numerador, denominador, unidad, periodo, geografía, población, exclusiones, estado de calidad, cobertura, frescura y versión.

**Regla:** no concatenar series de SSA, IMSS-Bienestar, IMSS, ISSSTE y estados como universo homogéneo sin puente de definiciones, cobertura y denominadores.

## 9. Servicio Universal de Salud

El decreto de creación del SUS se publicó el 17 de abril de 2026 y los lineamientos de acceso/operación el 11 de diciembre de 2026. Los lineamientos definen interoperabilidad progresiva, continuidad/referencia y compensación financiera entre instituciones participantes; preservan sistemas de origen y no implican un expediente clínico central único. Las especificaciones técnicas y algunas reglas de compensación deben validarse en los instrumentos aplicables.

PISET modela separadamente costo real del recurso, tarifa, compensación validada, cuenta por cobrar, pago recibido y estado de liquidación. No codifica tarifas no publicadas ni presume interfaces del SUS aún no especificadas.

## 10. Alertamiento

Ciclo: candidate → quality_gate → validation → human_review → accepted/false_positive/deferred → assigned_action → closure → impact_review.

Familias: calidad/frescura; epidemiología; acceso; operación; dotación laboral; farmacia/abasto; economía; continuidad de referencia/resultado/tratamiento.

Cada alerta incluye regla y versión, periodo, fuente, ámbito, numerador/denominador, magnitud, incertidumbre, calidad, severidad, responsable, vencimiento y acción permitida. Umbrales en orden: norma, política institucional aprobada, baseline local ajustada por estacionalidad, método estadístico validado y umbral provisional exclusivamente shadow mode.

No se automatiza triage, rechazo, traslado, terapia, sustitución de fármacos, señalamiento de fraude o calificación punitiva de profesionales.

## 11. Privacidad, seguridad y gobierno

Mapear NOM-004-SSA3-2012, NOM-024-SSA3-2012, Ley General de Protección de Datos Personales en Posesión de Sujetos Obligados (DOF 20-03-2025), Ley General de Salud, lineamientos institucionales y SUS aplicables. Verificar vigencia y aplicabilidad al contratar y antes de liberar.

Controles mínimos: finalidad/base jurídica por fuente; minimización y separación de identificadores; IDs analíticos opacos; cifrado en tránsito/reposo bajo claves institucionales; RBAC/ABAC por institución/facilidad/servicio/finalidad/relación; auditoría; controles de exportación y celdas pequeñas; retención/hold/eliminación/backup; evaluación de reidentificación; continuidad offline; respuesta a incidentes.

On-premises por defecto. El modelo analítico no expone CURP como clave general. No usar PHI real hasta que la institución apruebe fuente, finalidad, contrato, privacidad, seguridad, ética cuando proceda y pruebas operativas.

## 12. Validación y roadmap

**Gates**
- Datos: procedencia, checksum, duplicados, faltantes, retraso, reconciliación y snapshots.
- Epidemiología/territorio: definición aprobada, muestra adjudicada, PPV/sensibilidad u otra métrica apropiada, denominador compatible, incertidumbre, small numbers, multiplicidad y sesgo.
- Economía: conciliación con finanzas, drivers, observación de tiempo/consumo, sensibilidad y aprobación financiera.
- Seguridad/operación: aislamiento, permisos, exportación, recuperación, falsos positivos/negativos y shadow mode.
- Impacto: evaluación antes/después; diferencias en diferencias o serie interrumpida solo si supuestos; de otro modo análisis descriptivo sin afirmar causalidad.

**Fases**
- P0 evidencia, propietarios y gobernanza.
- P1 inventario de fuentes y calidad.
- P2 censo, capacidad y reconciliación ADR-022.
- P3 baseline económica y TDABC de 1–2 recorridos.
- P4 uno o dos perfiles de enfermedad validados.
- P5 acceso territorial con geografía oficial.
- P6 alertas shadow mode.
- P7 evaluación de una intervención.
- P8 expansión interinstitucional según especificaciones efectivas.

## 13. Querétaro: piloto

INEGI EIC 2025 reportó 2,599,947 personas en viviendas particulares en Querétaro; además reportó población en viviendas colectivas en su comunicado. El indicador de crecimiento 2020–2025 para personas en viviendas particulares fue 1.7%. Preservar el universo del indicador: no mezclar automáticamente población en vivienda particular, colectiva, censo, EIC y proyecciones CONAPO.

Comparar, si existe autorización/acceso, servicios estatales, IMSS e ISSSTE como fuentes separadas: población cubierta, cartera, códigos, periodos, definiciones y costos no son intercambiables.

Preguntas piloto: qué denominador y nivel geográfico es válido; qué unidades y servicios están operativos; qué capacidad funcional existe por turno; qué se puede estimar de enfermedad desde población y qué solo desde uso hospitalario; dónde están las brechas de viaje/capacidad; cuánto cuesta un episodio seleccionado; y qué alerta sería accionable y medible.

Pilotos candidatos: diabetes/hipertensión, enfermedad renal crónica y urgencias/camas. La selección requiere calidad de datos y capacidad de intervención.

## 14. Criterios de aceptación PISET 0.1

- Registro de fuente, autoridad, finalidad, universo y cobertura aprobado.
- Lectura trazable de una fuente institucional y dos públicas.
- Reutilización explícita de ADR-022 y contratos existentes.
- Diccionario de indicadores con fórmula/unidad/numerador/denominador/owner/limitaciones.
- Censo diferencia cama nominal, funcional y disponible.
- Modelo económico separa costo, presupuesto, tarifa y pago.
- Un perfil epidemiológico versionado y validado por muestra adjudicada.
- Un mapa de acceso con denominadores, supuestos y privacidad.
- Calidad/frescura/cobertura visibles.
- Pruebas de autorización, small-cell suppression, auditoría y reproducibilidad.
- Alertas shadow-only.
- Sin datos clínicos reales antes de aprobación institucional y legal.

## 15. Evidencia y fuentes de referencia

1. PHSSR México, Sustainability and Resilience of the Mexican Health System (diciembre 2026): https://cipps.unam.mx/phssr-mexico/descargas/PHSSR_Mexico_report_EN.pdf
2. OECD, Health at a Glance 2025 — Mexico: https://www.oecd.org/en/publications/2025/11/health-at-a-glance-2025-country-notes_2f94481e/mexico_0c55bf71.html
3. INEGI, Cuenta Satélite del Sector Salud 2024: https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2025/saludsat/CSSSM2024_RR.pdf
4. INEGI, EIC 2025 Querétaro: https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/ei/EIC2025-def_QRO.pdf
5. Secretaría de Salud/DGIS, SINBA: https://sinba.salud.gob.mx/CubosDinamicos
6. Programa Sectorial de Salud 2025–2030: https://sidof.segob.gob.mx/notas/docFuente/5767240
7. Decreto del Servicio Universal de Salud (17-04-2026): https://sidof.segob.gob.mx/notas/5785257
8. Lineamientos del SUS (11-12-2026): https://sidof.segob.gob.mx/notas/5807501
9. Ley de Protección de Datos Personales en Posesión de Sujetos Obligados (20-03-2025): https://www.dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025
10. NOM-004-SSA3-2012: https://platiica.economia.gob.mx/normalizacion/nom-004-ssa3-2012/
11. NOM-024-SSA3-2012: https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/
12. Arrow KJ. Uncertainty and the Welfare Economics of Medical Care. AER. 1963;53(5):941–973: https://assets.aeaweb.org/asset-server/files/9442.pdf
13. Donabedian A. Evaluating the quality of medical care. 1966: https://pubmed.ncbi.nlm.nih.gov/5338568/
14. Kaplan RS, Anderson SR. Time-driven activity-based costing. HBR. 2004: https://pubmed.ncbi.nlm.nih.gov/15559451/
15. WHO, HSPA framework: https://www.who.int/publications/i/item/9789240042476
16. WHO, SCORE 2nd edition: https://www.who.int/publications/b/85054
17. WHO, AccessMod: https://www.who.int/tools/accessmod-geographic-access-to-health-care
18. McGrail MR. 2SFCA spatial accessibility review: https://doi.org/10.1186/1476-072X-11-50
19. Kulldorff M. Spatial scan statistic / SaTScan: https://www.satscan.org/references.html
20. MEDFLOW ADR-022 and censo architecture, base branch feat/clinical-intelligence-census-governance-current-20261219.

## 16. Invariantes

- Sin dato sin fuente, periodo y estado de calidad.
- Sin tasa sin denominador y unidad.
- Sin mapa de enfermedad sin población de referencia y advertencia de captación.
- Sin costo sin método, periodo, moneda y driver.
- Sin alerta sin gate de calidad y dueño humano.
- Sin IA que convierta texto en diagnóstico confirmado.
- Sin snapshot histórico destructivo.
- Sin integración sin finalidad, autoridad, contrato y auditoría.
- Sin comparación sin universo, case-mix y limitaciones.
- Sin causalidad inferida de correlación territorial.


## 16. First executable operational-capacity bridge — MEDFLOW bed ledger

The first live operational resource adapter reads the existing `patient_administration` bed ledger; it does not create another census or duplicate bed assignments.

- Source entities: `hospital_units`, `rooms`, `beds`, `bed_assignments` and treatment-purpose `encounters`.
- Reader contract: `patient_administration.piset_bed_capacity_snapshot()`, returning only facility-level aggregate counts, source watermark and observation timestamp.
- Authority: the internal MEDFLOW ledger is eligible only when the institution has explicitly appointed MEDFLOW as the single writer/system of record for bed assignments. If an external HIS/ADT retains authority, the next adapter must consume its events/API and must not mirror writes.
- Privilege model: dedicated `medflow_piset_aggregator` NOLOGIN/NOSUPERUSER/NOBYPASSRLS role, FORCE-RLS policies, fixed search path, SECURITY DEFINER function. The `medflow_app` role receives EXECUTE, not direct SELECT on operational bed assignments for PISET.
- Disclosure control: facility totals are withheld if a non-zero total is 1–4. A bed assigned while blocked or under maintenance yields `reconciliation_required`; no partial totals are published. Empty inventory is `not_provisioned`, never a verified zero.
- Current granularity: facility-wide only. No ward/unit/room breakout is emitted; no patient, encounter or bed identifiers are returned.
- Source freshness: `source_watermark` reflects the maximum bed or assignment timestamp visible to the aggregate reader; `observed_at` is the snapshot query time. This is not an external ADT real-time feed SLA.

Workforce, pharmacy, diagnostic equipment and financial-ledger reconciliation remain separate source domains. This increment supports curated aggregate snapshots only; their UI states must remain `aggregate_import_only` until a validated transactional source adapter exists. Absence must not be visualized as zero capacity or zero stock.


## 17. Aggregate resource snapshots beyond the bed ledger

The aggregate JSON contract already supports:
- `staff_fte` (FTE) under `capacity` snapshots;
- `equipment_units` under `capacity` snapshots;
- `stock_units`, `dispensed_units` and `prescribed_units` under `pharmacy_stock`;
- accessibility population and travel-time aggregate measures under `access`.

The PISET resource snapshot panel renders observations with geography, dimension, unit, source and period preserved. It never pools different medication classes, equipment types or staff categories into one global total. The response exposes total-row and truncated-state metadata and provides a balanced preview of up to 25 rows per measure (200 overall). These are curated aggregate observations, not operational source connectors: they do not provide staff rosters/shift assignments, pharmacy lot/caducity/usable-stock reconciliation, prescribing-to-dispensing patient-level linkage, equipment functional status/maintenance events or finance subledger reconciliation. Migrations 0024 and 0025 extend API/PostgreSQL controls: small-cell suppression for resource quantities and an explicit population denominator source for disease rates. The institution remains responsible for source authority, denominator/coverage definitions and approval of all imports. Disease-count observations now persist an explicit `denominator_source_code`; the rate engine refuses to infer or silently substitute the denominator source and requires an exact source, geography and period match. Migration 0025 enforces the contract for new observations with a `NOT VALID` CHECK so historical rows can be reviewed without blocking installation. A curator-approved backfill and explicit `VALIDATE CONSTRAINT` are required before historical disease rates are considered complete.
