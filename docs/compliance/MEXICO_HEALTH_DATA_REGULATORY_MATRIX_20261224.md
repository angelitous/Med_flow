# MEDFLOW — Matriz preliminar de revisión regulatoria mexicana
**Corte:** 2026-12-24  
**Ámbito:** software hospitalario/SIRES y tratamiento de información de salud en México, incluidos despliegues públicos/privados y posible operación en Querétaro.  
**Naturaleza:** matriz de ingeniería y asuntos para dictamen; no es opinión jurídica, certificación ni declaración de cumplimiento.

## 1. Regla de aplicabilidad

La obligación concreta depende de quién determina finalidades y medios, del tipo de institución, de los datos y de cada flujo. Cada instalación debe documentar quién es responsable, encargado, tercero, proveedor de infraestructura y destinatario de transferencias. MEDFLOW no debe asumir automáticamente una única función jurídica en todos los contratos.

“Vigente” en el catálogo oficial identifica el estado observado del instrumento publicado; no prueba que un producto o institución lo cumpla. Un tema inscrito en un programa anual de normalización tampoco equivale por sí mismo a una NOM modificada y vigente.

## 2. Instrumentos federales principales

| Instrumento | Estado oficial observado al corte | Relevancia funcional | Controles y evidencia que deben mapearse | Pendiente |
|---|---|---|---|---|
| **NOM-004-SSA3-2012, Del expediente clínico** | PLATIICA la registra como **Vigente**; DOF 2012-10-15, entra en vigor 2012-12-13. Programa Nacional de Infraestructura de la Calidad 2026 incluye un tema de modificación. | Elaboración, integración, uso, manejo, archivo, conservación, propiedad/titularidad y confidencialidad del expediente clínico. | Autoría; fecha/hora; corrección/versiones; integridad; conservación; disponibilidad; acceso por finalidad/rol; trazabilidad; distinción borrador, nota y documento validado. | Trazar artículo/requisito contra modelo/endpoint/prueba/evidencia. Monitorear proceso 2026 y no anticipar el contenido de un texto nuevo. |
| **NOM-024-SSA3-2012, SIRES e intercambio de información en salud** | PLATIICA la registra como **Vigente**; DOF 2012-11-30, entra en vigor 2013-01-29. Programa Nacional 2026 incluye modificación para criterios SIRES, estándares, catálogos, vocabularios e intercambio con DGIS. | Sistemas electrónicos de registro de salud e intercambio dentro del SNS; el texto publicado contempla uso sectorial público, privado y social en su ámbito. | Perfiles implementados; mapeo FHIR R4/HL7 v2/IHE; vocabularios e identificadores; ACK/NACK; reintentos; reconciliación; errores y auditoría. Un endpoint FHIR o una prueba sintética no demuestra conformidad SIRES. | Validación formal frente al texto oficial completo, perfil institucional y contraparte autorizada. |
| **NOM-035-SSA3-2012, En materia de información en salud** | PLATIICA la registra como **Vigente**; DOF 2012-11-30, entra en vigor 2013-01-29. | Información e indicadores sectoriales/estadísticos; importa para catálogos y tableros según la medida y el flujo de datos. | Definiciones de medidas, unidad, fuente, calidad, cobertura, periodo, geografía y denominador; trazabilidad y supresión cuando proceda. | Mapear cada medida PISET/indicador contra los criterios y reportes sectoriales que realmente le apliquen. |
| **Ley General de Protección de Datos Personales en Posesión de Sujetos Obligados (LGPDPPSO)** | Nueva ley DOF 2025-03-20; texto consolidado consultado reporta última reforma DOF 2025-11-14. | Tratamiento por autoridades, entidades y organismos públicos federales, estatales y municipales. El estado de salud presente o futuro aparece expresamente entre los ejemplos de datos sensibles. | Inventario de datos/sistemas; finalidad y fundamento; minimización; clasificación; privilegios y accesos; medidas de seguridad técnicas, físicas y administrativas; conservación/bloqueo/eliminación; derechos ARCO; evaluación de impacto cuando corresponda. | Definir sujeto obligado, autoridad garante, roles responsable/encargado, aviso, transferencias y aplicabilidad de EIPDP para cada despliegue. |
| **Ley Federal de Protección de Datos Personales en Posesión de los Particulares (LFPDPPP)** | Nueva ley DOF 2025-03-20; texto consolidado consultado reporta última reforma DOF 2025-11-14. | Tratamiento por personas físicas o morales privadas. Los datos relativos al estado de salud presente o futuro se consideran sensibles. | Aviso; finalidad legítima, concreta y explícita; consentimiento o excepción legal aplicable; proporcionalidad; minimización temporal; medidas de seguridad; transferencias y ejercicio de derechos. | Calificar hospital/empresa y MEDFLOW/proveedores como responsable, encargado o tercero por cada flujo; revisión jurídica de base legal, consentimiento, transferencias y contrato. |
| **Ley General de Salud — decreto de reforma DOF 2026-01-15** | Decreto publicado el 2026-01-15; incorpora salud digital y el Capítulo VI Bis, arts. 71 Bis y siguientes, además de otras reformas. | Salud digital incluye TIC en servicios de salud, por ejemplo telesalud, telemedicina, salud móvil y registros médicos o de salud electrónicos. | Delimitar cada funcionalidad digital, responsabilidad, supervisión, continuidad, seguridad, interoperabilidad, registro y evidencia. No es autorización general para diagnóstico/acción autónoma. | Revisar decreto y texto consolidado completo, así como reglamentación y lineamientos secundarios aplicables a cada caso. |

## 3. Querétaro: revisión local no cerrada

La legislación estatal de protección de datos en posesión de sujetos obligados debe revisarse junto con la nueva LGPDPPSO federal de 2025, los transitorios y la distribución actual de competencias.

La copia histórica consultable en el repositorio de la Legislatura de Querétaro registra reformas/erratas anteriores y advierte que la biblioteca no sustituye a la publicación jurídicamente válida. Esta matriz **no declara** que esa reproducción sea el texto local consolidado actualmente aplicable ni que haya sido desplazada íntegramente por la ley federal. Se requiere consultar decretos y texto del periódico oficial **La Sombra de Arteaga**, armonización/transitorios federales y dictamen local.

Antes de un piloto estatal:
1. Identificar el sujeto obligado, unidad responsable y autoridad garante.
2. Confirmar texto estatal consolidado y normas orgánicas/sectoriales de la institución.
3. Determinar jurídicamente las funciones responsable/encargado/tercero por contrato y flujo.
4. Revisar aviso, ARCO, transferencias, subencargados, conservación y respuesta a incidentes.
5. Determinar si se requiere EIPDP y realizarla en el plazo aplicable antes de operar.
6. Acordar exportación, retención, respaldo, devolución, borrado y portabilidad al terminar el contrato.

## 4. Requisitos verificables derivados para MEDFLOW

| ID | Requisito | Implementación esperada | Evidencia para cierre |
|---|---|---|---|
| LEG-01 | Separación y clasificación de información | Planos y esquemas separados para sintético, Core institucional, evidencia clínica y agregados epidemiológicos. | Inventario, diagramas y pruebas negativas cross-database/schema. |
| LEG-02 | Autoridad y finalidad | Contexto institucional resuelve tenant, facility, purpose, permission y actor en servidor. | Pruebas de autorización, auditoría y revisión institucional. |
| LEG-03 | Expediente auditable | Autoría, fecha/hora, corrección/versionado, integridad, disponibilidad y conservación. | Matriz NOM-004 requisito → componente → prueba → evidencia. |
| LEG-04 | Interoperabilidad SIRES | Perfiles y catálogos acordados, identificadores, ACK/NACK, reintento y reconciliación. | Validadores y prueba autorizada con contraparte. |
| LEG-05 | Privacidad y datos sensibles | Minimización, finalidad, clasificación, control contextual, cifrado, retención y borrado. | Threat model, documento de seguridad y EIPDP si aplica. |
| LEG-06 | Derechos de las personas | Procedimientos verificables de acceso, rectificación, cancelación/bloqueo y oposición. | Tests de flujo, bitácora y aprobación jurídica. |
| LEG-07 | Seguridad organizativa | Inventario, riesgo, análisis de brechas, plan de tratamiento y revisión periódica. | Documento de seguridad, matriz de riesgo y simulacros. |
| LEG-08 | Indicadores PISET | Numerador/denominador, periodo, geografía, fuente, versión, método y supresión. | Reconciliación, consistencia de denominadores y pruebas de inferencia por diferencia. |
| LEG-09 | Aprendizaje/inteligencia clínica | Base y finalidad para uso secundario; evidencia y adjudicación profesional; no convertir simulaciones en firma/diagnóstico. | Dataset register, lineage, versionado, revisión y evaluación independiente. |
| LEG-10 | Proveedores y transferencias | Contratos de encargo/subencargo, terceros, ubicación, respuesta a incidentes, retorno y borrado. | Acuerdos, inventario de terceros y prueba de cierre. |

## 5. Fuentes oficiales consultadas

- Secretaría de Economía, PLATIICA: NOM-004-SSA3-2012 — https://platiica.economia.gob.mx/normalizacion/nom-004-ssa3-2012/
- Secretaría de Economía, PLATIICA: NOM-024-SSA3-2012 — https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/
- Secretaría de Economía, PLATIICA: NOM-035-SSA3-2012 — https://platiica.economia.gob.mx/normalizacion/nom-035-ssa3-2012/
- DOF, Programa Nacional de Infraestructura de la Calidad 2026 (2026-02-24) — https://dof.gob.mx/nota_detalle.php?codigo=5780781&fecha=24/02/2026
- Cámara de Diputados, LGPDPPSO consolidada — https://www.diputados.gob.mx/LeyesBiblio/pdf/LGPDPPSO.pdf
- Cámara de Diputados, LFPDPPP consolidada — https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf
- DOF, decreto de reforma a la Ley General de Salud (2026-01-15) — https://dof.gob.mx/2026/PRESREP/PRESREP_150126_02.pdf
- Legislatura de Querétaro, reproducción de biblioteca de ley estatal (corroborar con La Sombra de Arteaga) — https://site.legislaturaqueretaro.gob.mx/CloudPLQ/InvEst/Leyes/LEY-ID-050.pdf

## 6. Criterio de cierre

No usar una etiqueta genérica “cumple”. La revisión debe ser requisito por requisito, por instalación y por finalidad, con asesoría jurídica mexicana, validación institucional, revisión de la versión oficial aplicable inmediatamente antes del piloto y aprobación del responsable del tratamiento.

**Estado global: MATRIZ PRELIMINAR DOCUMENTADA; CONFORMIDAD LEGAL NO EVALUADA.**
