# MEDFLOW — Registro de fuentes normativas y verificación de autoridad

**Corte de investigación:** 2026-12-26  
**Estado:** implementación técnica de un registro verificable; sin fuentes legales precargadas ni conclusión jurídica de cumplimiento.  
**Ámbito:** configuración de políticas de documentación clínica por institución, establecimiento y finalidad.

## 1. Problema que resuelve

La metadata libre \`authority_reference\`, \`source_title\`, \`issuing_body\` y \`source_uri\` no demuestra que el documento exista, que corresponda al emisor declarado ni que la copia consultada coincida con la publicación oficial. Un hash aislado tampoco demuestra autenticidad: sólo permite comprobar que los mismos bytes se están referenciando en etapas posteriores.

Por ello, MEDFLOW separa tres hechos:

1. **Registro:** identificación del instrumento, autoridad emisora, jurisdicción, URI oficial, referencia al registro documental institucional, SHA-256 de la copia revisada y vigencia declarada.
2. **Verificación:** un actor institucional autenticado, distinto de quien registró la fuente, deja constancia del método, evidencia y nota de comparación.
3. **Activación:** la fuente verificada se hace seleccionable en una instalación y propósito institucional concretos. Una actualización activa una revisión nueva y supersede la anterior; suspender o retirar la fuente invalida la resolución de políticas que dependan de ella.

El sistema no descarga, interpreta ni certifica jurídicamente el documento. La comprobación de URL y bytes se ejecuta por el responsable institucional fuera de este servicio y se registra como una atestación humana auditada. La resolución posterior sí comprueba, dentro de PostgreSQL, la identidad, versión, hash, estado y ventana de vigencia registrados.

## 2. Modelo implementado

La frontera de datos pertenece al dominio \`clinical-documentation\`:

- \`clinical.document_authority_sources\`: identidad estable de la fuente dentro de tenant/facility/purpose.
- \`clinical.document_authority_source_revisions\`: metadata inmutable por versión, hash de bytes, vigencia y procedencia de verificación/activación.
- \`clinical.document_authority_source_transitions\`: historial append-only de registro, verificación, activación, supersesión, suspensión y retiro.
- \`clinical.document_configuration_revisions\`: las políticas ahora se vinculan a \`authority_source_id\`, \`authority_source_version\` y un localizador concreto (artículo, numeral, sección o página).

La política puede activarse sólo cuando su versión de fuente esté verificada, activa y efectiva. Al crear el documento, MEDFLOW vuelve a comprobar el vínculo fuente-política y persiste un snapshot de fuente, digest, localizador, método de verificación, evidencia referenciada, verificador y fecha de verificación dentro del hash de la revisión clínica.

### Métodos de verificación admitidos

- \`official_registry\`: cotejo humano contra un registro oficial de gobierno (\`.gob.mx\`).
- \`official_gazette\`: cotejo humano contra el diario o periódico oficial (\`.gob.mx\`).
- \`institutional_document_register\`: cotejo contra el registro documental controlado del propio hospital.
- \`signed_institutional_copy\`: cotejo de una copia institucional firmada/autorizada.

El sistema exige una referencia de evidencia \`urn:medflow:...\`, el hash SHA-256 de la copia cotejada y una nota de verificación. No recibe texto libre de una supuesta política ni lo ejecuta como regla clínica.

## 3. Fuentes mexicanas para un primer catálogo institucional

Estas son **referencias candidatas para revisión**, no registros ya verificados ni fuentes sembradas en cada hospital:

| Instrumento | Fuente de referencia | Observación al corte |
|---|---|---|
| NOM-004-SSA3-2012, Del expediente clínico | PLATIICA: https://platiica.economia.gob.mx/normalizacion/nom-004-ssa3-2012/ ; publicación DOF enlazada desde el registro | La ficha de PLATIICA muestra el estado «Vigente», publicación 2012-10-15 y entrada en vigor 2012-12-13. La ficha no prueba que una institución haya evaluado cada requisito ni que un software cumpla la NOM. |
| NOM-024-SSA3-2012, SIRES e intercambio de información en salud | DOF: https://dof.gob.mx/nota_detalle_popup.php?codigo=5280847 | Referencia primaria del instrumento de intercambio y sistemas de registro electrónico; debe contrastarse con perfiles, catálogos, actualizaciones y evaluación de conformidad aplicables al despliegue. |
| Ley General de Salud — reforma publicada 2026-01-15 | DOF, edición 2026-01-15: https://dof.gob.mx/abrirPDF.php?anio=2026&archivo=15012026-MAT.pdf | El decreto incorpora el Capítulo VI Bis «Salud Digital», con los artículos 71 Bis y siguientes. El texto debe leerse completo y contextualizarse; no es por sí solo autorización para diagnóstico autónomo. |
| LGPDPPSO y LFPDPPP publicadas 2025-03-20 | DOF: https://www.dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025 | La ley aplicable depende de la naturaleza del responsable y del flujo. La matriz de cumplimiento del repositorio conserva pendientes de armonización estatal y asignación responsable/encargado. |

PLATIICA también presenta una entrada de planeación 2026 para revisar/modificar la NOM-004. Un programa de normalización o proyecto de modificación no debe tratarse como una norma nueva ya publicada y vigente. El equipo jurídico/institucional debe consultar el DOF y el estado actual del catálogo oficial cuando registre o renueve cada fuente.

## 4. Controles y límites

- No hay fuentes precargadas, aunque sean conocidas públicamente. Cada instalación debe verificar e incorporar su propio catálogo.
- La publicación de una ley o NOM no acredita por sí misma su aplicabilidad a una institución, finalidad, especialidad o tipo de nota.
- El campo \`source_document_sha256\` vincula el registro con la copia cotejada. El digest no prueba autenticidad sin el documento recuperable y el procedimiento de verificación institucional.
- \`verification_evidence_ref\` es una referencia auditada; la aplicación aún no obtiene automáticamente un expediente de validación de un repositorio legal externo.
- La verificación es una atestación humana autenticada, no una firma electrónica avanzada, sello de tiempo certificado o dictamen jurídico.
- La supersesión, suspensión o retiro de una fuente invalida el uso de esa versión para nuevas revisiones. No reescribe documentos clínicos históricos: cada documento conserva el snapshot que utilizó.
- El texto de ley, norma, guía o política no se ejecuta como código. El registro de fuente no convierte una recomendación en orden clínica.
- No se declara conformidad con NOM-004, NOM-024, protección de datos, SIRES o disposiciones estatales por el hecho de que el registro técnico esté implementado.

## 5. Siguiente cierre institucional

Antes de introducir contenido normativo real:

1. El hospital identifica al área responsable del registro (jurídica, calidad, dirección médica o unidad normativa).
2. El responsable obtiene la publicación oficial y la copia que conservará la institución; compara identificador, título, emisor, publicación, modificaciones y vigencia.
3. Un verificador distinto del capturista documenta método, evidencia y hash.
4. La instancia autorizada activa la fuente; el área clínica aprueba después la política institucional que la cita y localiza artículos o secciones concretas.
5. Se acuerdan revisiones periódicas y un procedimiento de respuesta al detectar una modificación, suspensión, derogación o corrección oficial.

Este flujo habilita una gobernanza auditable; la calificación legal y clínica del contenido sigue siendo responsabilidad del hospital y de sus profesionales autorizados.
