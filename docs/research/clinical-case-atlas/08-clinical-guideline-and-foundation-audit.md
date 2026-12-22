# Auditoría de fundamentos clínicos y normativos del Clinical Case Atlas

**Corte:** 21 Dec 2026  
**Rama:** research/clinical-case-atlas-20261221  
**Alcance:** revisión documental de guías, consenso clínico, estudios/consensos primarios, normativa mexicana, fecha de fuente frente a fecha del episodio, trazabilidad de evidencia y coherencia temporal de afirmaciones.

## 1. Resultado ejecutivo

El Atlas dispone de una estructura de evidencia útil para ingeniería clínica, pero no debe describirse como clínicamente validado. La revisión identificó y corrigió errores de procedencia y temporalidad que la validación JSON no detecta:

1. La evidencia molecular de VRS estaba vacía mientras una nota afirmaba que la prueba nasofaríngea era positiva. Se incorporó un payload molecular sintético con muestra, método y resultado cualitativo.
2. En sepsis neonatal, la lista de problemas afirmaba bacteriemia/meningitis por GBS como confirmadas antes de los resultados finales de hemocultivo y LCR. Se separó la sospecha inicial de la confirmación microbiológica posterior.
3. En pancreatitis biliar, el problema mezclaba colangitis clínica y hemocultivo positivo por E. coli antes de que este último se liberara; ahora la colangitis se registra por sus datos clínicos/bioquímicos/imágenes y la bacteriemia se registra después del resultado.
4. La coledocolitiasis confirmada se fechó en el momento de la CPRE, en vez de atribuir certeza al ultrasonido que solo la sospechaba.
5. La fuente variceal se fecha después de la endoscopia que la confirma, no en la primera nota de hemorragia digestiva alta.
6. La TB-MDR se registra cuando el ensayo molecular demuestra resistencia a rifampicina e isoniazida; el cultivo/DST fenotípico posterior queda como corroboración y no como requisito que retrasa artificialmente la primera constancia diagnóstica.
7. La revisión puerperal que estaba fechada el 27 Dec (posterior al corte 21 Dec) se cambió a una visita completada a cinco semanas el 20 Dec.
8. Se retiraron provisionalmente códigos que no se cotejaron con el catálogo oficial mexicano CIE-10; se conserva el texto clínico.

## 2. Temporalidad de las fuentes

El esquema de procedencia ahora acepta `temporal_role`:
- `available_at_episode`: publicado antes de la fecha del episodio.
- `published_after_episode_current_audit`: publicación posterior, válida para una auditoría retrospectiva actual, no para justificar el manejo histórico como si la fuente hubiera estado disponible.
- `mexican_regulatory_context`: norma/catálogo nacional que debe verificarse por jurisdicción, alcance y vigencia.

Casos con fuente clave posterior al episodio: ictus (guía AHA/ASA 2026 publicada 26 Jan; episodio 18 Jan), STEMI (guía ACC/AHA 2025 posterior al episodio 3 Feb 2026) y TB (módulos WHO 2026 posteriores al inicio del episodio 10 Feb 2026). Se incorporaron referencias disponibles en la fecha del episodio (AHA/ASA 2019, ESC ACS 2023, WHO TB 2025) y se conservaron las publicaciones más recientes como auditoría actual.

## 3. CIE-10 mexicano

El catálogo oficial DGIS/CEMECE consultado indica CIE-10 oficial vigente, última actualización señalada en abril de 2024, y advierte que CIE-10 no sustituye el texto diagnóstico del médico ni las reglas de inclusión/exclusión. En consecuencia, se retiraron provisionalmente códigos con apariencia de extensiones ICD-10-CM (p. ej. I63.512, I48.91, K35.32, I85.01) hasta cotejo exacto con el catálogo mexicano. Se retiró O80 para un problema que describía el estado puerperal, no un parto único espontáneo no complicado. La falta de código no impide conservar el diagnóstico narrativo ni su trazabilidad.

## 4. Hallazgos clínicos adicionales

- **Preeclampsia:** la repetición de PA severa se ajustó de 18 a 12 minutos para alinearse con ISSHP (repetir en ≤15 min ante rango severo). Plaquetas 98,000/µL y PA severa son datos de severidad; no se infiere HELLP completo sin evidencia de hemólisis.
- **VRS:** la evidencia molecular ahora existe como dato sintético estructurado; todavía no es un reporte de laboratorio real ni valida el desempeño de un test comercial.
- **Politrauma:** se añadió una limitación crítica: no existe documentación intermedia de respuesta a transfusión ni signos vitales entre el comienzo de hemoderivados y CT. Sin esa serie no se puede establecer retrospectivamente que el paciente estuviera estable para traslado a imagen.
- **Pancreatitis:** la CT se mantiene a aproximadamente 72 h y la CPRE ocurre en el contexto de colangitis; el expediente no aporta una serie completa de BUN/hematocrito ni MAR, por lo que no puede verificarse toda la valoración de gravedad ni la terapia administrada.
- **Hemorragia variceal:** la endoscopia confirma el origen; la nota inicial mantiene la incertidumbre. No se calcula Child-Pugh/MELD-Na con datos incompletos.
- **MCRC:** el informe molecular sintético contiene pMMR por IHQ, KRAS/NRAS/BRAF y MSI por método NGS declarado. La fixture sigue sin informe analítico íntegro, métricas de cobertura, límites de detección, controles ni validación externa; no debe considerarse una prueba molecular real.
- **Apendicitis:** gangrena/perforación se registra desde el hallazgo operatorio; histopatología posterior corrobora.
- **TB-MDR:** cultivo y DST confirman fenotípicamente y complementan la prueba molecular; no se inventa susceptibilidad a fluoroquinolonas, régimen o dosis.
- **PPH:** la cuantificación de pérdida es una evidencia independiente; la fila de problema no atribuye el volumen final antes de la medición liberada.

## 5. Fuentes mexicanas transversales

- NOM-004-SSA3-2012: expediente clínico.
- NOM-024-SSA3-2012: sistemas de información de registro electrónico para la salud e intercambio.
- NOM-007-SSA2-2016: embarazo, parto, puerperio y persona recién nacida.
- NOM-006-SSA2-2013: prevención y control de tuberculosis.
- NOM-253-SSA1-2012: disposición de sangre humana y componentes con fines terapéuticos.
- NOM-220-SSA1-2016: farmacovigilancia.

La ficha de NOM-006 consultada la marca vigente, mientras el Programa Nacional de Infraestructura de la Calidad 2026 lista su modificación como trabajo programado. Una modificación programada no es una norma modificada y vigente.

## 6. Lo que la auditoría no demuestra

- No certifica concordancia clínica universal de todos los valores, dosis, tratamientos o secuencias narrativas.
- No convierte referencias bibliográficas en fuentes primarias reales de cada resultado sintético.
- No prueba que exista un informe DICOM, ECG, patología, MAR o registro de enfermería fuera del payload JSON.
- No constituye protocolo terapéutico mexicano ni validación del Hospital General, IMSS o ISSSTE.
- No otorga autorización para diagnóstico, prescripción, tratamiento o firma automática por IA.
- Las fixtures comprimidas 0001–0003 fueron procesadas por CI, pero la auditoría textual independiente completa de sus campos y afirmaciones queda abierta.
- Los 22 expedientes continúan en estado `clinical_review_pending`; ningún especialista humano ha emitido adjudicación en este PR.

## 7. Gates antes de liberación educativa, evaluación de modelos o piloto

1. Auditoría de fuentes y evidencia por afirmación, incluyendo informes analíticos, DICOM/ECG, MAR y trazas cuando existan.
2. Revisión independiente por especialistas de cada familia clínica, con conflictos y hallazgos documentados.
3. Revisión de codificación por el catálogo DGIS/CEMECE y reglas CIE-10 mexicanas.
4. Validación de plausibilidad fisiológica, cronología y congruencia de decisiones con fuentes disponibles en la fecha del episodio.
5. Separación de datasets por linaje de caso y control de leakage antes de usar el corpus para medir/generar modelos.
6. Aprobación institucional, jurídica, seguridad y privacidad antes de cualquier dato real.

**Conclusión:** el corpus es una infraestructura de pruebas sintética en evolución, no una base clínica gold. El progreso de software debe quedar subordinado a procedencia verificable y adjudicación clínica independiente.

## 8. Temporal audit of the problem list (21 Dec 2026)

A second audit compared each `problem_list.first_recorded_at` with the `resulted_at` of all evidence referenced by that row. It found and corrected the following patterns in cases 0004–0016:
- Stroke and LVO rows no longer cite next-day MRI or later angiography results as evidence available at initial diagnosis.
- STEMI first recognition now cites the diagnostic ECG; serial troponins and PCI remain later events.
- Appendicitis initially uses CT/operative findings; subsequent pathology and peritoneal culture are kept as separate later confirmation. A culture result is not backdated to surgery.
- COPD respiratory failure is dated when the initial gasometry was available; atrial fibrillation is not supported by a later echocardiogram as if available at arrival.
- Preeclampsia, postpartum and neonatal problem rows no longer cite next-day/post-discharge evidence as initial support.
- Bronchiolitis feeding support is dated to the first documented observation; hypoxemia uses the initial oximetry.
- Biliary pancreatitis is established from initial clinical/lab/ultrasound evidence; later CT morphology is a separate problem. E. coli bacteremia follows final culture.
- Variceal bleeding confirmation follows endoscopy; cirrhosis, encephalopathy and AKI reference only data available at their first record.
- PPH atony, acute anemia and puerperium do not cite later balloon placement, postpartum labs or follow-up as initial evidence.
- Neonatal seizures and abnormal hearing screen are recorded after EEG and hearing-test results respectively; TB-MDR is recorded at molecular confirmation, with phenotypic DST later corroborating.
- Trauma injury rows describe the CT-established lesions only; embolization, pelvic fixation, femoral ORIF and repeat cranial CT remain subsequent treatment/evolution evidence.

The schema now permits `problem_reference_temporal_audit=pending|reviewed`; the validator applies the hard source-time rule only to reviewed cases. Thirteen JSON cases are marked reviewed. The three original gzip cases (0001–0003) remain pending so the audit does not overstate work that has not yet been completed.


## 9. New specialty families added in corpus v0.8.0

### Case 0017 — Older-adult AML with febrile neutropenia
- ASH 2025 older-adult AML guideline: https://doi.org/10.1182/bloodadvances.2025017934
- AGIHO 2024 neutropenic fever guideline: https://pmc.ncbi.nlm.nih.gov/articles/PMC11836497/
- 2027 ELN AML recommendations: https://doi.org/10.1182/blood.2026036780. Publication occurred after the synthetic October-November 2026 episode; only retrospective audit use is allowed.
- Review invariants: marrow/flow/molecular diagnosis is integrated, culture organism is not backdated to the fever note, medication log is partial and cannot be used to reconstruct a regimen, and residual abnormal flow population with incomplete count recovery is not called complete remission.

### Case 0018 — Proliferative/membranous lupus nephritis
- ACR 2024 guideline, first published 24 March 2025: https://doi.org/10.1002/acr.25528
- KDIGO 2024 guideline: https://kdigo.org/guidelines/lupus-nephritis/
- Review invariants: distinguish class IV-G plus V, activity index and chronicity index; preserve quantitative proteinuria/eGFR trajectory; do not convert a 13-week trend into a formal complete/partial renal response; medication data are not a complete prescription/MAR.

### Case 0019 — Geriatric displaced femoral-neck fracture and delirium
- AAOS 2021 hip-fracture CPG: https://www.aaos.org/quality/quality-programs/hip-fractures-in-older-adults/
- NICE CG124: https://www.nice.org.uk/guidance/cg124/chapter/Recommendations
- RCoA GPAS 2025: https://www.rcoa.ac.uk/gpas/chapter-16
- NICE delirium CG103: https://www.nice.org.uk/guidance/cg103/chapter/Recommendations
- Review invariants: the reported last apixaban dose is not independently verified; INR is not treated as a quantitative apixaban assay; the 4AT is a screening assessment, not a stand-alone diagnosis; baseline cognitive limitation is not conflated with acute delirium; fragility fracture alone does not establish osteoporosis without bone-health assessment.



## 10. New specialty families added in corpus v0.9.0

### Case 0020 — Nonvariceal peptic-ulcer bleeding
- ACG 2021 guideline: https://doi.org/10.14309/ajg.0000000000001245
- ESGE 2021 guideline: https://doi.org/10.1055/a-1369-5274
- Review invariants: separate symptoms, endoscopic source and later histopathology; do not backdate H. pylori; INR does not quantify apixaban activity; orders, transfusion initiation/completion and MAR are separate records; a scheduled follow-up is not a completed outcome.

### Case 0021 — Immune thrombotic thrombocytopenic purpura
- ISTH 2020 diagnostic guideline: https://pmc.ncbi.nlm.nih.gov/articles/PMC8146131/
- ISTH 2025 focused management update: https://doi.org/10.1016/j.jtha.2025.06.002
- Review invariants: ADAMTS13 sample is collected before TPE or blood products; suspected iTTP and confirmed iTTP are distinct states; the initial clinical note cannot claim a later ADAMTS13 result; recovery in a short follow-up does not establish durable remission or exclude relapse.

### Case 0022 — Native aortic MSSA endocarditis with periannular abscess
- 2023 ESC endocarditis guideline: https://doi.org/10.1093/eurheartj/ehad193
- 2023 Duke-ISCVID criteria: https://doi.org/10.1093/cid/ciad271
- Review invariants: blood-culture collection and organism identification are distinct events; imaging findings become available at their report times; valve pathology and tissue culture follow surgery; negative follow-up blood cultures apply only to those collections and cannot alone establish definitive cure.



## 12. New specialty family v1.1.0 — Case 0026: anti-GBM pulmonary-renal syndrome

- KDIGO 2021 Chapter 11 remains the disease-specific anti-GBM reference in the chapter-update document. The fixture separates urgent action under suspicion from serologic and histologic confirmation.
- ASFA Tenth Special Issue was published 16 September 2026, before the episode. It retains TPE Category I / Grade 1C for DAH, Category I / Grade 1B for dialysis-independence, and Category III / Grade 2B for dialysis-dependence without DAH. The synthetic TPE indication is linked to DAH.
- Initial note records the syndrome under evaluation. Anti-GBM becomes available on 8 December; pathology on 9 December. The problem-list diagnosis is not backdated. Hemodialysis begins during admission.
- Respiratory improvement and seronegativity remain separate from renal recovery; dialysis dependence persists at episode cutoff.
- Original DICOM, bronchoscopy media, pathology slides, apheresis worksheets, ventilator logs, full medication orders/MAR and minute-level flowsheets are not retained. Independent review is required; no clinical use is authorized.


## 13. New specialty family v1.2.0 — Case 0027: catastrophic APS

- Established thrombotic APS with persistent solid-phase aCL IgG and anti-β2GPI IgG in samples separated by more than 12 weeks, plus prior unprovoked proximal DVT.
- Acute influenza A precedes pulmonary emboli, bilateral renal cortical and splenic infarctions, multifocal cerebral infarctions and cutaneous small-vessel thrombosis within less than one week.
- Skin histology documents fibrin thrombi in small dermal vessels. Four preliminary CAPS components are integrated only after source results are available.
- Lupus-anticoagulant is not interpreted during VKA; no triple positivity is asserted.
- ADAMTS13 is sampled before TPE and reported later. Activity 46% without inhibitor makes severe ADAMTS13-deficient immune TTP very unlikely, but is not stand-alone attribution.
- Synthetic treatment course records UFH monitored by anti-Xa, glucocorticoid, TPE, IVIG after exchanges, influenza treatment and temporary CRRT. Doses, orders and full MAR are excluded.
- CAPS evidence for treatment is conditional and very low certainty; this is not a prescribing protocol.
- 2023 ACR/EULAR criteria are APS classification criteria, not a stand-alone diagnostic rule.
