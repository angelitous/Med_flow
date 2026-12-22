# Matriz de evidencia clínica y normativa — MEDFLOW Synthetic Clinical Case Atlas

**Corte de revisión:** 21 de diciembre de 2026.  
**Objeto:** comprobar que la estructura de cada trayectoria esté vinculada a fuentes identificables, con fecha y jurisdicción explícitas. La matriz no certifica los valores sintéticos ni convierte las guías internacionales en protocolos de un hospital mexicano.

## Regla de temporalidad de fuentes

Cada referencia incorporada en el caso debe indicar `temporal_role`:

- `available_at_episode`: publicación disponible en la fecha simulada del episodio.
- `published_after_episode_current_audit`: publicada después del episodio; sirve para auditar el diseño con conocimiento actual, no para justificar retrospectivamente decisiones como si ya existiera.
- `mexican_regulatory_context`: norma o catálogo mexicano que debe revisarse por vigencia, alcance y aplicabilidad local.

La fecha de publicación de la guía no es la fecha del caso. Una guía contemporánea posterior no puede utilizarse como soporte histórico de un acto clínico anterior.

## Casos 0001–0003 — primera tanda comprimida

**Estado de auditoría:** revisión bibliográfica y de arquitectura completada; auditoría textual de los payloads originales comprimidos aún pendiente. Las pruebas de CI descomprimen y parsean las fixtures, pero esta matriz no afirma una revisión manual línea por línea de su contenido.

### 0001 — Neumonía adquirida en la comunidad (CAP)
- Metlay JP, et al. ATS/IDSA. *Diagnosis and Treatment of Adults with Community-acquired Pneumonia*. 2019. https://doi.org/10.1164/rccm.201908-1581ST
- Utilidad: evaluación, microbiología selectiva, estratificación y tratamiento de CAP del adulto.
- Límite: guía de EE. UU.; adaptar selección antimicrobiana a antibiograma, resistencias y formularios locales mexicanos. No extrapolar a neumonía pediátrica.

### 0002 — HFrEF, fibrilación auricular y función renal
- Maddox TM, et al. ACC Expert Consensus Decision Pathway for Treatment of HFrEF. *J Am Coll Cardiol*. 2024. https://www.acc.org/latest-in-cardiology/ten-points-to-remember/2024/03/06/19/22/2024-acc-expert-consensus-hfref
- Joglar JA, et al. 2023 ACC/AHA/ACCP/HRS Guideline for Diagnosis and Management of AF. *Circulation*. 2024;149:e1–e156. https://doi.org/10.1161/CIR.0000000000001193
- KDIGO. *2024 Clinical Practice Guideline for Evaluation and Management of CKD*. *Kidney Int*. 2024. https://kdigo.org/guidelines/ckd-evaluation-and-management/
- Utilidad: tratamiento dirigido por guías de HFrEF; diagnóstico y vigilancia de FA, incluida la detectada durante enfermedad aguda; y criterio longitudinal de CKD.
- Límite: un eGFR aislado o una creatinina durante descompensación no establecen CKD crónica sin persistencia u otros marcadores durante al menos tres meses. La fixture original .json.gz requiere revisión de sus afirmaciones, fuentes y códigos.

### 0003 — Cetoacidosis diabética, pielonefritis complicada y sepsis
- Umpierrez GE, et al. *Hyperglycemic Crises in Adults With Diabetes: A Consensus Report*. *Diabetes Care*. 2024;47(8):1257–1275. https://doi.org/10.2337/dci24-0032
- IDSA. *2025 Guideline Update on Complicated Urinary Tract Infections*. https://www.idsociety.org/practice-guideline/complicated-urinary-tract-infections/
- Utilidad: DKA requiere hiperglucemia/diabetes previa, cetosis y acidosis metabólica; la selección antimicrobiana para cUTI/sepsis depende de gravedad, resistencia previa, factores del paciente y antibiograma.
- Límite: no inferir infección bacteriana por biomarcadores aislados; la fixture original .json.gz requiere auditoría manual adicional.

## Casos 0004–0016 — revisión de fuentes y limitaciones

### 0004 — Ictus isquémico con oclusión M1
- Powers WJ, et al. AHA/ASA 2019 Update to the 2018 AIS Guideline. *Stroke*. 2019;50:e344–e418. https://doi.org/10.1161/STR.0000000000000211
- Prabhakaran S, et al. AHA/ASA 2026 AIS Guideline. *Stroke*. Published 26 Jan 2026. https://doi.org/10.1161/STR.0000000000000513
- Temporalidad: la guía de 2019 estaba disponible el 18 Jan 2026; la guía 2026 se publicó el 26 Jan, después de la fecha simulada y solo se usa para auditoría actual.
- Límite: no afirmar trombólisis intravenosa ni elegibilidad si no hay hora de última vez bien, contraindicación, presión/glucosa, imagen y registro de fármaco. La FA encontrada después no demuestra por sí sola cardioembolia.

### 0005 — STEMI inferior, PCI primaria y enfermedad residual
- Byrne RA, et al. 2023 ESC Guidelines for Acute Coronary Syndromes. *Eur Heart J*. 2023;44:3720–3826. https://doi.org/10.1093/eurheartj/ehad191
- Rao SV, et al. 2025 ACC/AHA/ACEP/NAEMSP/SCAI ACS Guideline. *Circulation*. 2025;151:e771–e862. https://doi.org/10.1161/CIR.0000000000001309
- Temporalidad: ambas guías estaban disponibles antes del episodio simulado del 3 Feb 2026. La guía ACC/AHA 2025 se publicó el 27 Feb 2025, casi un año antes del episodio.
- Límite: no transformar “filtrado reducido referido” en CKD sin criterios longitudinales; no inferir antiagregación ni anticoagulación a partir de un plan; exigir reporte de hemodinamia y MAR para reconstruir el proceso.

### 0006 — Apendicitis perforada y absceso
- Podda M, et al. WSES Jerusalem Guidelines 2025 Edition. *JAMA Surg*. Published online 28 Jan 2026; issue 2026;161(3):283–295. https://doi.org/10.1001/jamasurg.2025.6218
- Utilidad: recomendaciones basadas en GRADE para diagnóstico y tratamiento de apendicitis, incluidos grupos especiales y enfermedad complicada.
- Corrección de temporalidad: gangrena y perforación quirúrgicas se registran cuando se documentan en la nota operatoria (11 Mar 2026, 18:20), no en el informe de CT anterior. La histopatología (13 Mar) es corroboración posterior.
- Límite: el código anterior K35.32 no se retiene como CIE-10 mexicano sin cotejo exacto del catálogo DGIS; es una extensión que parece corresponder a ICD-10-CM.

### 0007 — EPOC con insuficiencia respiratoria hipercápnica
- GOLD. *Global Strategy for the Diagnosis, Management, and Prevention of COPD: 2026 Report*. https://goldcopd.org/2026-gold-report-and-pocket-guide/
- Utilidad: evaluación de exacerbación, gasometría, soporte ventilatorio y NIV ante insuficiencia respiratoria hipercápnica.
- Límite: el expediente no contiene parámetros/flujo completo de NIV, gasometría estable previa, ni MAR de broncodilatadores, esteroides o antibióticos; no inferir oxígeno domiciliario a partir de SpO2 en fase aguda.

### 0008 — Preeclampsia con datos de severidad
- ACOG. Practice Bulletin No. 222. *Gestational Hypertension and Preeclampsia*. 2020. https://doi.org/10.1097/AOG.0000000000003891
- Magee LA, et al. ISSHP 2021 recommendations. *Pregnancy Hypertens*. 2022;27:148–169. https://doi.org/10.1016/j.preghy.2021.09.008
- NICE NG133. *Hypertension in pregnancy: diagnosis and management*. https://www.nice.org.uk/guidance/ng133/chapter/Recommendations
- NOM-007-SSA2-2016 (México). https://platiica.economia.gob.mx/normalizacion/NOM-007-SSA2-2016/
- ISSHP recomienda confirmar PA de rango severo con repetición dentro de 15 min. En la fixture el intervalo se corrigió de 18 a 12 min. La trombocitopenia <100,000/µL y PA severa sustentan datos de severidad; no etiquetar HELLP completo sin hemólisis documentada.
- Corrección: se retiró O80 del problema “puerperio”, porque ese código no describe por sí mismo un estado puerperal complicado; no se asigna un código sin revisión CIE-10 local.

### 0009 — Bronquiolitis por VRS
- NICE NG9. *Bronchiolitis in children: diagnosis and management*. https://www.nice.org.uk/guidance/ng9/chapter/Recommendations
- Utilidad: oximetría, ingesta, criterios de ingreso y soporte. En mayores de seis semanas, NICE recomienda oxígeno si la saturación permanece <90% en aire ambiente; existen umbrales distintos para menores de seis semanas o comorbilidad.
- Corrección: se pobló la evidencia molecular nasofaríngea con espécimen, método cualitativo y resultado sintético VRS detectado; ahora el diagnóstico no depende de una afirmación sin payload.
- Límite: la prueba no justifica antibióticos ni broncodilatadores; el caso debe permanecer en el fenotipo de soporte documentado.

### 0010 — Adenocarcinoma colorrectal metastásico
- Cremolini C, et al. ESMO Metastatic Colorectal Cancer Clinical Practice Guideline. *Ann Oncol*. 2026;37(6):759–776. Living Guideline v2.0, Jun 2026. https://www.esmo.org/guidelines/living-guidelines/esmo-living-guideline-metastatic-colorectal-cancer
- Utilidad: histopatología, MMR/MSI, RAS/BRAF/HER2, estadificación y seguimiento.
- La fixture incluye inmunohistoquímica pMMR y perfil molecular sintético con KRAS G12D, NRAS sin variantes reportables en exones declarados, BRAF V600E no detectada, HER2 IHC 0 y MSI-MSS por NGS; se conserva la limitación de que el informe analítico íntegro, cobertura, límites de detección y validación del ensayo no están empaquetados.
- Límite: lesiones hepáticas son radiológicamente compatibles, no biopsiadas; no adjudicar RECIST 1.1 formal sin la evaluación completa de lesiones diana/no diana.

### 0011 — Pancreatitis biliar, colangitis y coledocolitiasis
- Tenner S, et al. ACG Acute Pancreatitis Guideline. *Am J Gastroenterol*. 2024;119:419–437. https://doi.org/10.14309/ajg.0000000000002645
- IAP/APA/EPC/IPC/JPS Working Group. Revised Guidelines on Acute Pancreatitis 2025. *Pancreatology*. 2025;25(6):770–814. https://doi.org/10.1016/j.pan.2025.04.020
- Buxbaum JL, et al. ASGE Cholangitis Guideline. *Gastrointest Endosc*. 2021;94:207–221.e14. https://doi.org/10.1016/j.gie.2020.12.032
- La ACG reserva CT para diagnóstico incierto o falta de mejora a 48–72 h y señala ERCP temprana ante pancreatitis complicada por colangitis. La fixture tiene CT alrededor de 72 h y CPRE al día siguiente.
- Corrección: E. coli se registra como bacteriemia cuando libera el hemocultivo (3 Aug), no en la primera nota; la coledocolitiasis se confirma con CPRE (2 Aug), no por el ultrasonido que solo la sospecha.

### 0012 — Hemorragia variceal y cirrosis descompensada
- de Franchis R, et al. Baveno VII. *J Hepatol*. 2022;76:959–974. https://pmc.ncbi.nlm.nih.gov/articles/PMC11090185/
- AASLD Practice Guidance. *Hepatology*. 2024. https://doi.org/10.1097/HEP.0000000000000647
- Baveno VII describe transfusión conservadora, meta orientativa Hb 7–8 g/dL individualizada, fármacos vasoactivos y endoscopia.
- Corrección: fuente variceal confirmada se fecha después de la endoscopia (10 Sep 14:45). La presentación inicial se trata como hemorragia alta de etiología variceal probable.
- Límite: no se calcula Child-Pugh/MELD-Na con información incompleta; ascitis PMN <250/mm³ no sustenta PBE.

### 0013 — Hemorragia posparto por atonía
- WHO. *Consolidated guidelines for prevention, diagnosis and treatment of postpartum haemorrhage*. 2025. https://www.who.int/publications/i/item/9789240115637
- WHO Recommendation 22 recomienda QBL ≥300 mL con signo hemodinámico anormal (pulso >100, shock index >1, SBP <100 o DBP <60) o QBL ≥500 mL, lo que ocurra primero dentro de 24 h; base de evidencia: meta-análisis IPD de >300,000 mujeres en 12 datasets de 23 países, certeza moderada.
- NOM-007-SSA2-2016 y NOM-253-SSA1-2012 se incluyen como contexto normativo mexicano de puerperio/transfusión.
- Corrección: la fila diagnóstica ya no incorpora QBL final antes de liberar la medición. La revisión que figuraba a seis semanas el 27 Dec (después del corte 21 Dec) se reprogramó como observación completada a cinco semanas (20 Dec).

### 0014 — Sepsis neonatal tardía y meningitis por GBS
- WHO. *Recommendations for management of serious bacterial infections in infants aged 0–59 days*. 2024. https://www.who.int/publications/i/item/9789240102903
- NICE NG195. *Neonatal infection: antibiotics for prevention and treatment*. Published 20 Apr 2021; updated 13 May 2026. https://www.nice.org.uk/guidance/ng195
- NICE recomienda identificar necesidades de seguimiento tras meningitis bacteriana, incluyendo complicaciones auditivas, neurológicas, cognitivas, del desarrollo, psicosociales y renales; valoración audiológica dentro de 4 semanas de estar apto para evaluación.
- Corrección: la sepsis/meningitis inicial se mantiene como probable; bacteriemia y meningitis por GBS se registran como confirmadas tras los resultados finales de hemocultivo y LCR (6 Dec). No se retrotrae la certeza microbiológica a la primera nota.

### 0015 — Tuberculosis pulmonar multidrogorresistente
- WHO. Module 3: Diagnosis, second edition. 3 Nov 2026. https://www.who.int/publications/i/item/9789240125421
- WHO. Module 4: Treatment and care, second edition. 25 Sep 2026. https://www.who.int/publications/i/item/9789240125124
- WHO. Module 3: Diagnosis, 2025 edition. 16 Apr 2025. https://www.who.int/publications/i/item/9789240107984
- WHO. Module 4: Treatment and care, 2025 edition. 15 Apr 2025. https://www.who.int/publications/i/item/9789240107243
- NOM-006-SSA2-2013. Registro mexicano de normalización la mantiene como vigente: https://platiica.economia.gob.mx/normalizacion/nom-006-ssa2-2013/
- El Programa Nacional de Infraestructura de la Calidad 2026 incluye su modificación entre las normas programadas, pero no equivale a una modificación ya vigente: https://dof.gob.mx/nota_detalle.php?codigo=5780781&fecha=24/02/2026
- Corrección: TB-MDR se registra el 12 Feb al estar disponible el ensayo molecular con resistencia a rifampicina e isoniazida; cultivo/DST fenotípico posterior (20 Mar) corrobora. Las guías OMS de 2026 se etiquetan como auditoría retrospectiva, porque se publicaron después del inicio del episodio.

### 0016 — Politrauma y lesión esplénica
- Rossaint R, et al. European Guideline on Management of Major Bleeding and Coagulopathy Following Trauma, sixth edition. *Crit Care*. 2023. https://doi.org/10.1186/S13054-023-04327-7
- WSES. Follow-up strategies for patients with splenic trauma managed non-operatively: 2022 consensus. https://pmc.ncbi.nlm.nih.gov/articles/PMC9560023/
- WSES describe la angioembolización como opción en adultos hemodinámicamente estables con lesión esplénica y extravasación/blush en centros con recursos; la recomendación es condicional y depende de estabilidad y capacidad local.
- Limitación reforzada: no hay serie de signos vitales/respuesta a hemoderivados documentada entre inicio de transfusión y CT; no se puede inferir retrospectivamente estabilidad para traslado ni validar la decisión de imagen con los datos aportados.


### 0017 — Leucemia mieloide aguda en adulto mayor, neutropenia febril y MRD
- American Society of Hematology. *2025 guidelines for treating newly diagnosed acute myeloid leukemia in older adults*. *Blood Advances*. DOI: https://doi.org/10.1182/bloodadvances.2025017934
- AGIHO/DGHO. *2024 update of the guideline on diagnosis and empirical treatment of fever of unknown origin in adult neutropenic patients*. https://pmc.ncbi.nlm.nih.gov/articles/PMC11836497/
- European LeukemiaNet. *2027 Recommendations for the Diagnosis and Management of Acute Myeloid Leukemia in Adults*. DOI: https://doi.org/10.1182/blood.2026036780. Publicada en línea en diciembre de 2026, después del episodio sintético de octubre-noviembre; se usa solo como auditoría retrospectiva.
- La fixture conserva diagnóstico integrado por morfología, inmunofenotipo y biología molecular. Fiebre neutropénica y bacteriemia por E. coli se separan: la primera nota no atribuye organismo hasta que el hemocultivo libera el resultado. La médula de evaluación temprana informa 4% de blastos por morfología y 0.4% de población aberrante por citometría, con recuperación incompleta; no se etiqueta remisión completa.
- Límite: los payloads son datos sintéticos, no informes de laboratorio, citometría, NGS o MAR originales. Las mutaciones y resultados no constituyen estimaciones pronósticas validadas.

### 0018 — Nefritis lúpica proliferativa clase IV-G con componente clase V
- American College of Rheumatology. *2024 Guideline for the Screening, Treatment, and Management of Lupus Nephritis*. First published 24 Mar 2025. DOI: https://doi.org/10.1002/acr.25528
- KDIGO. *2024 Clinical Practice Guideline for the Management of Lupus Nephritis*. https://kdigo.org/guidelines/lupus-nephritis/ ; PDF: https://kdigo.org/wp-content/uploads/2024/01/KDIGO-2024-Lupus-Nephritis-Guideline.pdf
- ACR recomienda considerar biopsia renal ante proteinuria >0.5 g/g o función renal alterada sin explicación alternativa. KDIGO distingue nefritis proliferativa con o sin componente membranoso, y define respuestas renales con criterios cuantitativos de proteinuria y función renal en ventanas longitudinales.
- La fixture documenta clase IV-G activa más clase V, con índices de actividad y cronicidad separados. Los controles de seis y trece semanas muestran tendencia favorable, pero no se asigna respuesta completa ni parcial formal, ni se infiere remisión histológica sin biopsia repetida.
- Límite: valores sintéticos; no están empaquetados los cortes de microscopía, inmunofluorescencia, microscopía electrónica, el informe original de biopsia, el panel serológico completo ni órdenes/MAR de inmunosupresión. La elección terapéutica es un evento narrativo sintético, no una recomendación.

### 0019 — Fractura desplazada de cuello femoral, anticoagulación y delirium posoperatorio
- AAOS. *Management of Hip Fractures in Older Adults – Clinical Practice Guideline*. Published 3 Dec 2021. https://www.aaos.org/quality/quality-programs/hip-fractures-in-older-adults/
- NICE CG124. *Hip fracture: management*. https://www.nice.org.uk/guidance/cg124/chapter/Recommendations
- Royal College of Anaesthetists. *Guidelines for the Provision of Anaesthesia Services for Trauma and Orthopaedic Surgery*, GPAS Chapter 16 (2025). https://www.rcoa.ac.uk/gpas/chapter-16
- NICE CG103. *Delirium: prevention, diagnosis and management*. https://www.nice.org.uk/guidance/cg103/chapter/Recommendations
- AAOS recomienda artroplastia para fractura desplazada de cuello femoral en pacientes apropiados; NICE señala cirugía el día del ingreso o al siguiente, corrigiendo con rapidez comorbilidades modificables. NICE CG103 considera la fractura de cadera y edad avanzada factores de riesgo para delirium y promueve prevención multicomponente.
- La fixture distingue función cognitiva basal referida del cambio agudo posoperatorio, conserva el 4AT como tamiz positivo y no diagnostica demencia. La exposición a apixabán es referida y no verificada; INR no cuantifica su actividad. No se declara osteoporosis por fractura de bajo impacto sin evaluación ósea.
- Límite: no están incluidos DICOM, hoja anestésica, receta/dispensación y MAR completo, serie de signos vitales, balance, diuresis, imagen posoperatoria ni evaluación cognitiva formal.


### 0020 — Hemorragia digestiva alta no variceal por úlcera gástrica
- Laine et al. *ACG Clinical Guideline: Upper Gastrointestinal and Ulcer Bleeding*. *Am J Gastroenterol*. 2021;116:899-917. DOI: https://doi.org/10.14309/ajg.0000000000001245
- Gralnek et al. *ESGE Guideline – Update 2021: Endoscopic diagnosis and management of nonvariceal upper gastrointestinal hemorrhage*. *Endoscopy*. 2021;53:300-332. DOI: https://doi.org/10.1055/a-1369-5274
- La fixture diferencia hemorragia sospechada en urgencias de úlcera confirmada por endoscopia y de H. pylori identificado por histología posterior. El vaso visible Forrest IIa y la hemostasia endoscópica se documentan como resultados del procedimiento, no como información previa.
- El paciente recibe anticoagulante y AINE referidos; la última toma no está verificada y el INR no cuantifica apixabán. La decisión de reintroducción es un registro de evaluación compartida, no una orden universal.
- Límite: no se incluyen imágenes endoscópicas, biopsia digital, MAR ni receta completa; el control de erradicación/cicatrización continúa pendiente en el horizonte actual.

### 0021 — Púrpura trombótica trombocitopénica inmunomediada
- Zheng et al. *ISTH guidelines for the diagnosis of thrombotic thrombocytopenic purpura*. *J Thromb Haemost*. 2020;18:2486-2495. https://pmc.ncbi.nlm.nih.gov/articles/PMC8146131/
- Zheng et al. *2025 focused update of the 2020 ISTH guidelines for management of thrombotic thrombocytopenic purpura*. *J Thromb Haemost*. 2025;23(11):3711-3732. DOI: https://doi.org/10.1016/j.jtha.2025.06.002
- La muestra para ADAMTS13 se recolecta antes del primer intercambio plasmático. La nota inicial registra sospecha de microangiopatía y tratamiento urgente documentado sin presentar la actividad de ADAMTS13 como ya disponible; la confirmación de iTTP ocurre tras el resultado de 3% e inhibidor positivo.
- La troponina elevada se conserva como lesión miocárdica bioquímica, sin forzar una etiqueta de infarto tipo 1. El seguimiento temprano con ADAMTS13 62% no excluye recaída futura.
- Límite: no se incluyen frotis digital, informes completos de ADAMTS13, parámetros del equipo de aféresis ni MAR completo; los medicamentos citados no constituyen una pauta terapéutica.

### 0022 — Endocarditis aórtica nativa por MSSA con absceso periannular
- Delgado et al. *2023 ESC Guidelines for the management of endocarditis*. *Eur Heart J*. 2023;44(39):3948-4042. DOI: https://doi.org/10.1093/eurheartj/ehad193
- Fowler et al. *The 2023 Duke-ISCVID Criteria for Infective Endocarditis: Updating the Modified Duke Criteria*. *Clin Infect Dis*. 2023;77(4):518-526. DOI: https://doi.org/10.1093/cid/ciad271
- La fixture separa colección de hemocultivos antes de antibiótico de la identificación posterior de MSSA. TTE/TEE, CT y microbiología se registran con disponibilidad temporal independiente. Dos juegos periféricos positivos para MSSA y lesión valvular en imagen permiten una integración diagnóstica concordante; el infarto esplénico se registra después de la CT.
- El absceso periannular y la insuficiencia aórtica severa llevan a cirugía cardiaca documentada; patología y cultivo tisular se liberan después del procedimiento. Los hemocultivos negativos se limitan a los juegos y fechas indicados.
- Límite: no se adjuntan imágenes DICOM, ecocardiogramas en video, informes quirúrgicos completos, aislados microbiológicos ni MAR antimicrobiano íntegro; seguimiento a dos semanas no equivale a curación definitiva.

## Normativa mexicana transversal

- NOM-004-SSA3-2012: expediente clínico. Registro de norma: https://platiica.economia.gob.mx/normalizacion/nom-004-ssa3-2012/
- NOM-024-SSA3-2012: sistemas de información de registro electrónico para la salud e intercambio. Registro: https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/
- NOM-007-SSA2-2016: embarazo, parto, puerperio y recién nacido.
- NOM-006-SSA2-2013: prevención y control de tuberculosis.
- NOM-253-SSA1-2012: disposición de sangre humana y componentes con fines terapéuticos.
- NOM-220-SSA1-2016: instalación y operación de farmacovigilancia.

El catálogo oficial DGIS/CEMECE de CIE-10 (última actualización indicada: abril de 2024) especifica que CIE-10 no sustituye el texto diagnóstico y que deben observarse las reglas de inclusión/exclusión: https://www.dgis.salud.gob.mx/contenidos/intercambio/diagnostico_gobmx.html. Los códigos que parecen extensiones ICD-10-CM o que no fueron cotejados con el archivo de catálogo mexicano quedan sin código, conservando texto clínico.

## Límites de esta revisión

Las guías establecen criterios y recomendaciones; no validan los valores numéricos inventados para cada fixture. Ninguna cita convierte payloads sintéticos en registros fuente reales, cohortes gold, protocolos institucionales ni evidencia de efectividad. Las tres fixtures iniciales .json.gz fueron parseadas por CI pero permanecen pendientes de auditoría clínica textual independiente en este corte. Todas las historias siguen en borrador y requieren adjudicación por especialistas antes de cualquier uso educativo de alto riesgo, evaluación de modelos o piloto institucional.

## Problem-list source chronology

For reviewed fixtures, the diagnosis/problem is dated when it first becomes supportable from information available to the team. Later pathology, final microbiology, procedure, imaging evolution and follow-up are not placed in the initial evidence references. The validator enforces this invariant for cases 0004–0016. The compressed original seeds 0001–0003 remain pending manual review.


### 0026 — Enfermedad anti-GBM con hemorragia alveolar difusa y glomerulonefritis rápidamente progresiva
- KDIGO. *2021 Clinical Practice Guideline for the Management of Glomerular Diseases*, capítulo 11. https://kdigo.org/wp-content/uploads/2024/05/KDIGO-2021-Glomerular-Diseases-Guideline_English_2024-Chapter-Updates.pdf
- Zantek ND, et al. ASFA. *Guidelines on the Use of Therapeutic Apheresis in Clinical Practice: The Tenth Special Issue*. *J Clin Apher*. Published 16 Sep 2026. DOI: https://doi.org/10.1002/jca.70141
- McAdoo SP, Pusey CD. *Anti-glomerular basement membrane disease—treatment standard*. *Nephrol Dial Transplant*. Published online 18 Sep 2025. DOI: https://doi.org/10.1093/ndt/gfaf190
- NOM-004-SSA3-2012, expediente clínico: https://platiica.economia.gob.mx/normalizacion/nom-004-ssa3-2012/
- ASFA 10th edition precedes the 7 Dec 2026 episode. TPE is Category I / Grade 1C for DAH, Category I / Grade 1B for dialysis-independence and Category III / Grade 2B for dialysis-dependence without DAH. This fixture links the indication to DAH supported by bronchoscopy.
- Invariantes: síndrome pulmón-riñón inicial bajo evaluación; anti-GBM released 8 Dec; biopsy released 9 Dec; sample collection is not a result; hemodialysis begins during admission, not at presentation. Seronegativity is not renal recovery.
- Límite: datos e histología sintéticos; no DICOM, láminas, hojas de aféresis, prescripciones completas, MAR ni datos ventilatorios originales.


### 0027 — Síndrome antifosfolípido catastrófico (CAPS) multiorgánico
- Legault K, Schunemann H, Hillis C, et al. *McMaster RARE-Bestpractices clinical practice guideline on diagnosis and management of catastrophic antiphospholipid syndrome*. *J Thromb Haemost*. 2018;16(9):1656–1664. DOI: https://doi.org/10.1111/jth.14192
- Tektonidou MG, Andreoli L, Limper M, et al. *EULAR recommendations for the management of antiphospholipid syndrome in adults*. *Ann Rheum Dis*. 2019;78(10):1296–1304. DOI: https://doi.org/10.1136/annrheumdis-2019-215213
- Barbhaiya M, Zuily S, Naden R, et al. *2023 ACR/EULAR antiphospholipid syndrome classification criteria*. *Ann Rheum Dis*. 2023;82(10):1258–1270. DOI: https://doi.org/10.1136/ard-2023-224609
- Salter BM, Crowther MA. *Catastrophic antiphospholipid syndrome: a CAPS-tivating hematologic disease*. *Hematology Am Soc Hematol Educ Program*. 2024;2024(1):214–221. DOI: https://doi.org/10.1182/hematology.2024000544
- Preliminary CAPS framework requires at least three organs/tissues, manifestations within less than one week, histopathologic evidence of small-vessel occlusion and aPL evidence. The fixture represents pulmonary, renal/splenic, cerebral and cutaneous systems; skin histology documents small-vessel thrombi; aPL assays are persistent.
- aPL persistence is shown through solid-phase tests more than 12 weeks apart. Lupus-anticoagulant is not interpreted under VKA; triple positivity is not claimed.
- 2023 ACR/EULAR criteria classify APS for research and are not a stand-alone clinical diagnostic rule. CAPS remains a clinical/multidisciplinary diagnosis.
- McMaster treatment recommendation for glucocorticoid + heparin + PLEX or IVIG is conditional and based on very-low-certainty evidence. The case is not a universal protocol.
- ADAMTS13 is collected before TPE and reported later. Activity 46% without inhibitor makes severe ADAMTS13-deficient immune TTP very unlikely but requires clinical integration.
- Influenza A is a plausible trigger, not proof of causality. Differential includes TTP, DIC, sepsis-associated TMA and other mimics.
- Límite: datos sintéticos; sin DICOM, laminillas, órdenes completas, MAR ni hojas técnicas completas de TPE/CRRT.
