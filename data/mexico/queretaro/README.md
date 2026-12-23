# Catálogo de establecimientos de salud de Querétaro — SSA

**Versión:** 0.1.0  
**Corte declarado por la fuente:** SIS 202609 (septiembre de 2026)  
**Ingesta al repositorio:** 23 de diciembre de 2026  
**Identificador geográfico:** entidad federativa 22 — Querétaro

## Alcance verificado en el archivo

- 294 registros.
- 294 claves CLUES distintas; no se observaron duplicados en esta extracción.
- Institución: SSA en los 294 registros.
- `en_operacion=1` en los 294 registros.
- Códigos `tipo_unidad`: 1 (238), 2 (5), 3 (51).

El archivo fuente se conserva en [Libro(Hoja1).csv](./Libro(Hoja1).csv). El manifiesto de procedencia y las limitaciones están en [manifest.json](./manifest.json).

## Esquema

| Columna | Descripción |
|---|---|
| `clues` | Clave CLUES de la unidad |
| `sub_abreviacion` | Abreviatura de subcategoría de la fuente |
| `tip_abreviacion` | Código abreviado de tipo |
| `nombre_unidad` | Nombre de la unidad |
| `en_operacion` | Indicador de operación reportado por la fuente |
| `id_entidad_federativa` | Identificador de entidad federativa |
| `tipo_unidad` | Código de tipo de unidad |
| `institucion` | Institución reportada |

## Limitaciones críticas

Este conjunto **no representa todo el sistema de salud de Querétaro**: el extracto contiene únicamente unidades identificadas como SSA. No contiene camas, capacidad instalada, personal, equipamiento, horarios, cartera de servicios, utilización, población de responsabilidad ni relaciones de referencia.

Por tanto, no debe utilizarse por sí solo para afirmar capacidad hospitalaria, cobertura poblacional, disponibilidad de servicios ni asignación de población. Los códigos de tipo y abreviaturas deben mapearse contra un catálogo oficial antes de interpretarlos.

La atribución disponible en el archivo es “Secretaría de Salud, SIS 202609”. La URL oficial, metodología de extracción y diccionario de códigos aún deben documentarse antes de una publicación externa o de utilizar el conjunto como fuente institucional definitiva.
