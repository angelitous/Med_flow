# Adjudicación clínica y completitud de fuentes (v0.1)

## Propósito y estado actual

Esta capa separa tres objetos: el caso sintético; el inventario verificable de artefactos fuente; y la adjudicación humana independiente. Los 16 casos tienen registros iniciales con estado not_started. No se han creado identidades ficticias de médicos revisores ni decisiones clínicas.

Los 159 objetos de evidencia son payloads sintéticos JSON. No prueban que exista el archivo original del laboratorio, una imagen DICOM, el trazo ECG, la orden médica, un MAR completo o un expediente fuente.

## Protocolo de revisión

Cada revisión usa un identificador seudónimo REVIEWER-*, distinto del autor del caso. El repositorio no almacena nombre, matrícula, correo, firma ni credenciales personales. La verificación institucional de credenciales ocurre fuera del repositorio y su estado se registra como institutionally_verified, verification_pending o not_recorded.

Dimensiones requeridas: integridad estructural; trazabilidad de fuentes y procedencia; integridad temporal (evento, toma/adquisición, resultado y autoría); exactitud factual y certeza diagnóstica; coherencia fisiológica y secuencia clínica; documentación farmacoterapéutica; terminología y redacción; alineación normativa; y límites de seguridad y autoridad clínica.

Quórum:
- Tier 1–2: un especialista y una revisión documental/terminológica independiente.
- Tier 3–5: dos revisores especialistas independientes.
- Cualquier desacuerdo no resuelto bloquea la adjudicación. Si existe desacuerdo, un tercer adjudicador independiente registra resolución, fecha y fundamento.
- Los hallazgos críticos o mayores abiertos impiden liberación educativa.

## Inventario de artefactos fuente

Estados: present_in_fixture, present_external_reference, known_not_retained, unavailable, not_performed, not_applicable, pending y not_assessed. La ausencia de una referencia no permite concluir que un estudio nunca se realizó.

Dominios catalogados: laboratorio, microbiología, informes de imagen, instancias DICOM, interpretación ECG, trazos ECG, patología, informes de procedimientos, órdenes de medicamentos, dispensación, administración de medicamentos, MAR completo, hojas de enfermería, registros de dispositivos, interconsultas y documentos de egreso/seguimiento.

Estados globales declarados por el atlas: no se empaquetaron píxeles/DICOM, trazos ECG originales, MAR completo ni hojas de enfermería minuto a minuto. Esos estados no deben confundirse con “no realizado”. Los demás dominios permanecen sin auditoría individual hasta revisar cada caso y sus artefactos.

Un elemento marcado como presente necesita referencia de evidencia o artefacto externo con tipo MIME y SHA-256. Un elemento ausente necesita motivo. El cierre del inventario significa que todos los dominios esperados fueron evaluados; no significa que todos los artefactos existan. Los faltantes requeridos deben quedar explícitos y bloquear la liberación.

## Regla de liberación

La función evaluateCaseReleaseGates informa candidatura educativa, no ejecuta una liberación. Exige adjudicación aceptada, sin desacuerdo abierto ni hallazgo crítico/mayor abierto, e inventario evaluado sin faltantes requeridos. El sistema conserva clinical_use_authorized=false para todos los registros sintéticos. Ningún resultado de validación de software equivale a aprobación médica, legal o institucional.

## Correspondencia de interoperabilidad

La representación conserva los límites semánticos de HL7 FHIR R4:
- DiagnosticReport describe informes e interpretación de resultados; puede enlazar observaciones y medios.
- ImagingStudy representa el estudio DICOM y sus series/instancias; no almacena por sí mismo las instancias DICOM.
- DocumentReference indexa documentos/artefactos con metadatos; el documento puede residir en otro sistema.
- MedicationRequest representa la solicitud/orden, mientras MedicationAdministration representa el evento real de administración. No derivar administración de una orden.

Referencias primarias:
- HL7 FHIR R4 DiagnosticReport: https://hl7.org/fhir/R4/diagnosticreport.html
- HL7 FHIR R4 ImagingStudy: https://hl7.org/fhir/R4/imagingstudy.html
- HL7 FHIR R4 DocumentReference: https://hl7.org/fhir/R4/documentreference.html
- HL7 FHIR R4 MedicationRequest: https://hl7.org/fhir/R4/medicationrequest.html
- HL7 FHIR R4 MedicationAdministration: https://hl7.org/fhir/R4/medicationadministration.html
- DECIDE-AI (2022), evaluación temprana de sistemas de apoyo a decisiones con IA: https://www.nature.com/articles/s41591-022-01772-9
- FDA/IMDRF, Good Machine Learning Practice for Medical Device Development: https://www.fda.gov/medical-devices/software-medical-device-samd/good-machine-learning-practice-medical-device-development-guiding-principles

Estas referencias apoyan procedencia, trazabilidad, evaluación y distinción entre eventos y solicitudes; no convierten casos sintéticos en evidencia clínica ni validan este esquema como estándar FHIR completo.

## Temporal audit of problem-list evidence

Cases 0004–0016 have `provenance.problem_reference_temporal_audit=reviewed`. The validator enforces `evidence.resulted_at <= problem.first_recorded_at` for each referenced source. A later pathology result, final culture, intervention or follow-up must be represented as later evidence and cannot be used to make the initial problem row look confirmed earlier than it was. The compressed seed cases 0001–0003 remain marked pending for this specific audit; their being parsed by CI does not imply manual source-level review.
