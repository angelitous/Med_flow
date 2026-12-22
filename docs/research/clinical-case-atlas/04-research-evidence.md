# Evidencia técnica y bibliografía inicial

Este dossier es una base enfocada, no una revisión sistemática exhaustiva. Los estudios deben reexaminarse por población, dominio, fecha, tarea y riesgo de sesgo antes de respaldar decisiones de producción.

## 1. Expediente sintético longitudinal

**Walonoski J, et al. (2018). Synthea: An approach, method, and software mechanism for generating synthetic patients and the synthetic electronic health care record.** Journal of the American Medical Informatics Association. Describe un generador abierto que simula trayectorias de vida y genera registros estructurados en FHIR/C-CDA; los autores reportan un millón de registros sintéticos disponibles. Es evidencia de viabilidad técnica de generación a escala, no de que un millón de historias sean clínicas gold ni estén adaptadas a México.

https://pmc.ncbi.nlm.nih.gov/articles/PMC7651916/

## 2. Consistencia de generación de notas

**Brake N, Schaaf T. (2024). Comparing Two Model Designs for Clinical Note Generation; Is an LLM a Useful Evaluator of Consistency?** Preprint arXiv. Estudia generación de notas tipo SOAP y consistencia entre secciones; en su evaluación, condicionar secciones posteriores en las anteriores mejoró consistencia. Es una prueba acotada, no una validación clínica de notas en español o de historias longitudinales complejas.

https://arxiv.org/abs/2404.06503

## 3. Verificación factual frente al expediente

**Chung P, et al. (2025). VeriFact: Verifying Facts in LLM-Generated Clinical Text with Electronic Health Records.** Preprint arXiv. Introduce descomposición de narrativas en afirmaciones y verificación de soporte con evidencia del expediente; su comparación con revisión clínica ilustra la importancia de medir factualidad a nivel de afirmación. No autoriza a sustituir la adjudicación humana ni se extrapola automáticamente a otros idiomas/hospitales.

https://arxiv.org/abs/2501.16672

## 4. Extracción en notas sintéticas

**Large language models for data extraction from unstructured and semi-structured electronic health records: a multiple model performance evaluation (2025).** Utiliza 50 notas sintéticas en inglés, evaluadas por expertos, y compara tareas de extracción/clasificación entre modelos. Es útil como diseño experimental, pero el tamaño de muestra y el idioma limitan generalización.

https://pubmed.ncbi.nlm.nih.gov/39832824/

## 5. Estándares y terminología

- **NOM-004-SSA3-2012** — estructura mínima del expediente, historia clínica y notas: https://sidof.segob.gob.mx/notas/docFuente/5272787
- **NOM-024-SSA3-2012** — sistemas electrónicos e intercambio de información en salud: https://sidof.segob.gob.mx/notas/docFuente/5280847
- **DGIS — Catálogo Diagnósticos CIE-10** — aclara que CIE-10 no sustituye el texto diagnóstico del médico: https://www.dgis.salud.gob.mx/contenidos/intercambio/diagnostico_gobmx.html
- **HL7 FHIR R4 Observation** — estructura de mediciones/afirmaciones observacionales: https://hl7.org/fhir/R4/observation.html
- **HL7 FHIR R4 Resource Guide** — mapeo de laboratorio, imagen, vitales, diagnósticos, medicamentos y planes: https://hl7.org/fhir/R4/resourceguide.html
- **LOINC** — identificación de observaciones de laboratorio y clínicas: https://loinc.org/start
- **SNOMED CT to ICD-10 map specification** — explica la complementariedad entre terminología clínica y clasificación estadística: https://docs.snomed.org/snomed-ct-specifications/snomed-ct-to-icd-10-map-specification/introduction/3-scope-and-procedures

## 6. Consecuencia para MEDFLOW

La evidencia respalda la factibilidad de datos sintéticos y la necesidad de evaluar consistencia/factualidad; no demuestra que una nota generada sea segura por tener buena redacción, puntuación automática o similitud textual. Por tanto, MEDFLOW usará generación restringida, fuente a nivel de afirmación, validadores estructurales/temporales y revisión clínica independiente.
