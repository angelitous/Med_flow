# DGIS Egresos 2024–2025: ingesta y backtesting temporal

## Fuentes oficiales registradas

La página oficial de DGIS publica registros anuales Egresos 2023, 2024 y 2025, un descriptor común 2023–2025 y un paquete de catálogos común. También publica snapshots anuales CLUES.

| Archivo | Revisión fijada | URL oficial |
|---|---:|---|
| Registros Egresos 2023 | 2024-05-31 | https://www.dgis.salud.gob.mx/descargas/datosabiertos/egresos/ssa_egresos_2023.zip?v=2024.05.31 |
| Registros Egresos 2024 | 2025-05-22 | https://www.dgis.salud.gob.mx/descargas/datosabiertos/egresos/ssa_egresos_2024.zip?v=2025.05.22 |
| Registros Egresos 2025 | 2026-06-05 | https://www.dgis.salud.gob.mx/descargas/datosabiertos/egresos/ssa_egresos_2025.zip?v=2026.06.05 |
| Descriptor Egresos 2023–2025 | 2026-06-05 | https://www.dgis.salud.gob.mx/descargas/datosabiertos/egresos/ssa_Descriptores_Bases_de_Datos_EGRESOS_2023_2025.xlsx?v=2026.06.05 |
| Catálogos Egresos 2023–2025 | 2026-06-05 | https://www.dgis.salud.gob.mx/descargas/datosabiertos/egresos/ssa_Catalogos_Egresos_2023_2025.zip?v=2026.06.05 |
| CLUES 2024 | 2025-10-13 | https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/CLUES_2024.csv?V=2025.10.13 |
| CLUES 2025 | 2026-05-12 | https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/CLUES_2025.csv?V=2026.05.12 |

DGIS también publica Egresos 2026, pero ese año no se usa aquí como holdout porque la descarga está marcada preliminar y su periodo/cobertura aún no es anual cerrado.

## Límite de comparabilidad institucional

El sitio SINBA distingue la serie histórica de Secretaría de Salud hasta 2023 de la serie hospitalaria OPD IMSS-Bienestar desde 2024. Por eso 2023 se registra como referencia histórica separada y no se agrupa en el primer backtest 2024→2025.

La página del cubo Egresos 2025 muestra la etiqueta DEFINITIVA, pero su propia nota pide tratar la información como PRELIMINAR mientras concluye la validación por entidad federativa. El código conserva esta contradicción y clasifica los resultados de holdout como métricas preliminares. No se debe presentar una buena métrica estadística como resolución de esa validación administrativa.

El universo institucional de 2024 y 2025 se declara por separado en el contrato local. Solo se calculan métricas agrupadas cuando ambos años documentan el mismo universo y los mismos códigos institucionales aparecen en cada export. Si cambian, el proceso conserva los agregados por año y devuelve `INSTITUTIONAL_UNIVERSE_BREAK_NO_POOLED_BACKTEST`, sin generar puntuaciones agrupadas.

## Manejo local y privacidad

Los ZIP pueden contener registros de egresos a nivel de evento. Descárgalos en un directorio local con acceso restringido. No los subas a GitHub, a los artefactos de CI ni al repositorio. Conserva el original bajo la política de retención del propietario de los datos.

El importador lee únicamente las columnas explícitamente mapeadas para CLUES, fecha de ingreso, fecha de egreso y días de estancia reportados por la fuente. Ignora folios, diagnósticos, edad, sexo y cualquier otro campo del registro. Los CLUES se cruzan en memoria con el catálogo anual correspondiente y se descartan antes de escribir resultados.

Las salidas son municipio × institución × mes. Las celdas con cinco o menos egresos se suprimen, incluidos sus días de estancia y media. Los meses y municipios ausentes permanecen ausentes; nunca se convierten en cero.

## Paso 1. Descargar y fijar las versiones

Descarga los seis archivos correspondientes a registros 2024/2025, descriptor, catálogos y CLUES 2024/2025. Calcula SHA-256 de los bytes originales. No abras y vuelvas a guardar el XLSX o ZIP antes de calcular el hash.

El paquete de catálogos y el descriptor deben inspeccionarse con una hoja de cálculo segura. Confirma el significado, formato, unidad y semántica temporal de las columnas seleccionadas. Los nombres de encabezados del ejemplo son marcadores; no son una afirmación sobre los encabezados reales del archivo DGIS.

## Paso 2. Inspeccionar miembros ZIP

```bash
npm run simulation:government:egresos:inspect -- --archive=./ssa_egresos_2024.zip
npm run simulation:government:egresos:inspect -- --archive=./ssa_egresos_2025.zip
```

El inspector enumera el directorio ZIP sin expandir todos los registros. Copia el nombre exacto del miembro CSV/TXT que corresponde al archivo anual. La ingesta admite ZIP con compresión almacenada o DEFLATE, requiere selección exacta del miembro y verifica tamaño, CRC-32 y SHA-256 del CSV descomprimido durante el streaming.

## Paso 3. Construir el contrato local

Crea `egresos-backtest-2024-2025.json` fuera del repositorio. Ajusta el universo de cada año tras revisar los archivos y la documentación oficial. Si la serie cambia entre SSA y OPD IMSS-Bienestar, declara el cambio; no lo ocultes seleccionando un universo combinado.

```json
{
  "schemaVersion": "medflow.egresos-ingestion-contract.v1",
  "extractedAt": "2027-01-02T12:00:00.000Z",
  "descriptorPath": "./ssa_Descriptores_Bases_de_Datos_EGRESOS_2023_2025.xlsx",
  "descriptorSha256": "<SHA256 del descriptor original>",
  "cataloguePath": "./ssa_Catalogos_Egresos_2023_2025.zip",
  "catalogueSha256": "<SHA256 del ZIP de catálogos original>",
  "institutionalUniverseEvidencePath": "./evidence-universo-institucional.pdf",
  "institutionalUniverseEvidenceSha256": "<SHA256 de la evidencia oficial del universo>",
  "years": {
    "2024": {
      "institutionalUniverse": "OPD_IMSS_BIENESTAR_ONLY",
      "expectedInstitutionCodes": ["OPD_IMSS_BIENESTAR"],
      "records": {
        "sourceId": "dgis_egresos_records_2024",
        "sourceVersion": "2025-05-22",
        "archivePath": "./ssa_egresos_2024.zip",
        "archiveSha256": "<SHA256 del ZIP 2024>",
        "archiveBytes": 1,
        "archiveMemberName": "<nombre exacto del CSV/TXT dentro del ZIP>",
        "uncompressedCsvSha256": "<SHA256 del CSV descomprimido>",
        "mapping": {
          "headerRow": 1,
          "facilityId": "<encabezado exacto CLUES>",
          "admissionDate": "<encabezado exacto fecha de ingreso>",
          "dischargeDate": "<encabezado exacto fecha de egreso>",
          "stayDays": "<encabezado exacto días de estancia>",
          "dateFormat": "DD/MM/YYYY",
          "stayDaysSemantics": "SOURCE_REPORTED_STAY_DAYS"
        }
      },
      "clues": {
        "sourceId": "clues_annual_2024",
        "sourceVersion": "2025-10-13",
        "path": "./CLUES_2024.csv",
        "sha256": "<SHA256 del CSV CLUES 2024>",
        "mapping": {
          "headerRow": 1,
          "entityCode": "<encabezado exacto entidad>",
          "municipalityCode": "<encabezado exacto municipio>",
          "facilityId": "<encabezado exacto CLUES>",
          "institution": "<encabezado exacto institución>",
          "institutionAliases": {
            "<etiqueta exacta de institución>": "OPD_IMSS_BIENESTAR"
          },
          "facilityPrefixAliases": {
            "<primeros cinco caracteres CLUES>": "OPD_IMSS_BIENESTAR"
          }
        }
      }
    },
    "2025": {
      "institutionalUniverse": "OPD_IMSS_BIENESTAR_ONLY",
      "expectedInstitutionCodes": ["OPD_IMSS_BIENESTAR"],
      "records": {
        "sourceId": "dgis_egresos_records_2025",
        "sourceVersion": "2026-06-05",
        "archivePath": "./ssa_egresos_2025.zip",
        "archiveSha256": "<SHA256 del ZIP 2025>",
        "archiveBytes": 1,
        "archiveMemberName": "<nombre exacto del CSV/TXT dentro del ZIP>",
        "uncompressedCsvSha256": "<SHA256 del CSV descomprimido>",
        "mapping": {
          "headerRow": 1,
          "facilityId": "<encabezado exacto CLUES>",
          "admissionDate": "<encabezado exacto fecha de ingreso>",
          "dischargeDate": "<encabezado exacto fecha de egreso>",
          "stayDays": "<encabezado exacto días de estancia>",
          "dateFormat": "DD/MM/YYYY",
          "stayDaysSemantics": "SOURCE_REPORTED_STAY_DAYS"
        }
      },
      "clues": {
        "sourceId": "clues_annual_2025",
        "sourceVersion": "2026-05-12",
        "path": "./CLUES_2025.csv",
        "sha256": "<SHA256 del CSV CLUES 2025>",
        "mapping": {
          "headerRow": 1,
          "entityCode": "<encabezado exacto entidad>",
          "municipalityCode": "<encabezado exacto municipio>",
          "facilityId": "<encabezado exacto CLUES>",
          "institution": "<encabezado exacto institución>",
          "institutionAliases": {
            "<etiqueta exacta de institución>": "OPD_IMSS_BIENESTAR"
          },
          "facilityPrefixAliases": {
            "<primeros cinco caracteres CLUES>": "OPD_IMSS_BIENESTAR"
          }
        }
      }
    }
  }
}
```

El bloque de ejemplo es ilustrativo, no una inferencia del universo real de los ZIP. Si los archivos corresponden a SSA, cambia el universo y los alias a `SSA_ONLY`; si ambos universos aparecen en cada año y están documentados, utiliza `SSA_AND_OPD_IMSS_BIENESTAR`. Si los universos difieren entre años, el motor no hará un backtest agrupado.

Las fechas y el nombre exacto del miembro deben coincidir con descriptor y archivo originales. Si la fecha tiene formato `YYYY-MM-DD`, indícalo explícitamente en `dateFormat`. El número de `archiveBytes` debe ser el tamaño real del ZIP, no un valor de muestra.

## Paso 4. Ejecutar el backtest

```bash
npm run simulation:government:egresos:backtest -- --config=./egresos-backtest-2024-2025.json --out=./artifacts/egresos-backtest-2024-2025
```

El runner crea:

- `municipality-monthly-egresos-2024.csv`
- `municipality-monthly-egresos-2025.csv`
- `egresos-seasonal-backtest-2024-2025.csv`
- `egresos-ingestion-manifest.json`
- `egresos-quality-report.json`

## Interpretación

El benchmark estacional predice cada celda de 2025 con el valor del mismo mes de 2024. Reporta MAE, WAPE, sesgo firmado normalizado y sMAPE para conteos de egresos, además de MAE para estancia media reportada.

Solo puntúa celdas presentes y no suprimidas en ambos años. No se imputa cero a municipios, instituciones o meses ausentes. Si los universos institucionales difieren, no se producen métricas agrupadas. La cobertura común se informa junto con los errores.

Los días de estancia reportados pertenecen a cohortes de egresos; no equivalen a camas ocupadas por mes ni a días-cama calendario. Los egresos son utilización observada, no necesidad insatisfecha ni demanda total de la población.

El resultado está restringido a `RESEARCH_STAGING`. No actualiza parámetros, no cambia simulaciones ni escribe en PostgreSQL o en el núcleo clínico. Incluso un buen backtest requiere un segundo periodo de evaluación intacto, validación del propietario de los datos y calibración independiente antes de cualquier uso predictivo.

## Estado de adquisición de esta implementación

Los enlaces oficiales y las revisiones están registrados en el catálogo MEDFLOW, y el importador está cubierto con fixtures ZIP sintéticos. En esta ejecución no fue posible descargar desde el entorno los ZIP de 105–106 MB ni las hojas CLUES originales; por tanto, todavía no existe un resultado de backtest sobre registros DGIS reales. El primer resultado real se generará cuando un operador autorizado coloque el paquete original y complete el contrato local con los encabezados observados.