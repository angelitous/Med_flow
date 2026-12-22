# Marco normativo e interoperabilidad clínica

**Alcance:** mapeo técnico preliminar para México. No es dictamen jurídico, validación institucional ni certificación de conformidad.

## NOM-004-SSA3-2012 — expediente clínico
La plantilla debe variar por tipo documental, entorno, profesión y atención. La historia clínica debe estructurar identificación, antecedentes heredofamiliares, personales patológicos y no patológicos, padecimiento actual, interrogatorio por aparatos y sistemas, exploración física, signos vitales y antropometría, estudios previos/actuales, problemas o diagnósticos, pronóstico e indicaciones. Las notas hospitalarias de evolución se documentan al menos diariamente; interconsultas conservan la solicitud y respuesta profesional. Fechas, horas, autoría y firma deben mantenerse conforme al documento y a las reglas institucionales.

No convertir esta lista en un formulario indiscriminado para todos los documentos: validar la aplicabilidad normativa y operativa en cada tipo de nota.

Fuente oficial: https://sidof.segob.gob.mx/notas/docFuente/5272787

## NOM-024-SSA3-2012 — sistemas electrónicos e intercambio
La arquitectura debe preservar confidencialidad, integridad, disponibilidad, trazabilidad, seguridad e intercambio conforme al perfil aplicable. El estatus debe verificarse nuevamente al iniciar adquisición, piloto y liberación institucional.

Fuente oficial: https://sidof.segob.gob.mx/notas/docFuente/5280847

## Terminología e intercambio
- **Texto clínico original:** nunca eliminar ni sustituir por un código.
- **CIE-10:** clasificación estadística complementaria, no reemplazo del diagnóstico narrativo del médico. DGIS lo declara expresamente en su catálogo: https://www.dgis.salud.gob.mx/contenidos/intercambio/diagnostico_gobmx.html
- **LOINC:** candidato para identificar estudios, observaciones y paneles; conservar código y nombre original local: https://loinc.org/
- **SNOMED CT:** candidato para conceptos clínicos detallados cuando el perfil institucional lo permita; no traducir ni inferir conceptos sin reglas validadas: https://www.snomed.org/
- **HL7 FHIR R4:** modelo de intercambio, no sinónimo de que un HIS concreto implemente todo FHIR. Recursos candidatos: Patient, Encounter, Condition, Observation, DiagnosticReport, Specimen, ServiceRequest, MedicationRequest, MedicationAdministration, Procedure, CarePlan, AllergyIntolerance y Provenance: https://hl7.org/fhir/R4/

## Regla de datos crudos
Un resultado debe incluir valor, unidad, muestra o modalidad, método, rango/flag si está disponible, fecha de toma, fecha de resultado, estado (preliminar/final/corregido/cancelado), procedencia y relación con el encuentro. Preservar resultado original y la interpretación por separado. Un reporte de imagen no equivale al archivo DICOM ni a píxeles; una descripción de ECG no equivale a su trazado digital.

## Custodia y límites
El corpus debe ser sintético por diseño. No importar notas identificables ni pseudonimizadas hasta contar con autorización, base jurídica, comité, minimización, controles de acceso y evaluación de reidentificación. Las reglas de firma electrónica, retención, expediente y acceso deben aprobarse con responsables clínicos, jurídicos, seguridad y archivo de la institución.
