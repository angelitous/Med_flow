# ADR-023 — PISET: inteligencia económica, epidemiológica y territorial

- **Estado:** Propuesto; requiere revisión clínica, epidemiológica, financiera, privacidad y arquitectura.
- **Fecha:** 2026-12-21
- **Base:** `feat/clinical-intelligence-census-governance-current-20261219`, commit `4b8f7d0168926342f51309b9c0e6e712f3d73a79`.
- **Relacionados:** ADR-022 (censo automático gobernado), ADR-013 (identidad/PostgreSQL/RLS), ADR-021 (inteligencia clínica longitudinal), arquitectura de interoperabilidad y estrategia de plataforma integrada.

## Contexto

MEDFLOW ya define cuatro familias de censo: ocupación operativa, servicio/equipo, cohorte epidemiológica y capacidad/personal. ADR-022 define autoridad de fuente, unidad de conteo, periodo, frescura, reconciliación y snapshots reproducibles. El gap que atiende esta decisión es conectar los censos con economía hospitalaria, carga de enfermedad, acceso territorial y planeación.

México presenta problemas documentados de segmentación institucional, financiamiento y protección financiera, distribución desigual de personal e infraestructura, abasto, barreras de acceso y fuentes de información con coberturas heterogéneas. Las series oficiales difieren en universo, periodo, oportunidad y definición. El Servicio Universal de Salud establece interoperabilidad progresiva y mecanismos de compensación, pero no autoriza a sustituir sistemas de origen ni permite asumir interfaces técnicas aún no publicadas.

## Decisión

1. Crear PISET como pathway transversal de inteligencia institucional y poblacional, no como sistema de registro clínico paralelo.
2. Extender el motor de censos de ADR-022; no duplicar sus cuatro familias ni los contratos de definición/ejecución.
3. Añadir capacidades de evidencia/gobernanza, ingestión, calidad, denominadores, epidemiología, geoespacial, recursos, economía, alertas y evaluación.
4. Separar el plano transaccional del plano analítico. Dashboards y proyecciones son reconstruibles y nunca autoridad de escritura.
5. Distinguir costo real, presupuesto, gasto devengado/pagado, tarifa, compensación validada, cuenta por cobrar y pago recibido.
6. Registrar para cada dataset productor, universo, cobertura, periodo, versión, licencia, rezago, limitaciones y transformación.
7. Exigir definición de caso aprobada, denominador compatible, incertidumbre y cobertura visible antes de publicar tasas o focos rojos.
8. Usar métodos geoespaciales y de cluster solo cuando los datos y supuestos sean adecuados; aplicar supresión de celdas pequeñas y control de reidentificación.
9. Mantener despliegue on-premises, conectores de lectura inicialmente, permisos institucionales y egress restringido.
10. Comenzar en Querétaro con datos públicos/agregados y sintéticos. Datos identificables requieren autorización institucional y evaluación legal/de privacidad.
11. Operar alertas inicialmente en shadow mode; una persona autorizada debe validar y decidir cualquier acción.
12. Evaluar intervenciones con diseño metodológico declarado. No inferir causalidad de correlaciones.

## Consecuencias

### Positivas

- Relaciona capacidad hospitalaria, carga de enfermedad, costo y acceso territorial.
- Permite producir evidencia para planeación y asignación de recursos.
- Reduce falsa precisión mediante procedencia, denominadores, cobertura e incertidumbre explícitos.
- Mide carga económica de hogares sin confundirla con costo institucional.
- Prepara adaptadores para el SUS sin presumir especificaciones técnicas/financieras pendientes.

### Costos y riesgos

- Requiere acuerdos institucionales, responsables de datos y revisión jurídica.
- El costeo exige conciliación financiera y muestreo de tiempos/actividad.
- Epidemiología exige definiciones de caso y denominadores válidos.
- Los mapas pueden amplificar sesgos de captación, subregistro y población flotante.
- Agregados pequeños pueden reidentificar personas.
- Los métodos de cluster pueden producir falsos positivos por multiplicidad, estacionalidad o cambios en captación.

## Alternativas rechazadas

- Crear un segundo motor de censos: duplicaría ADR-022 y produciría dos fuentes de verdad.
- Calcular prevalencia directamente desde egresos: los egresos son episodios de atención, no población prevalente.
- Mapear conteos brutos: ignora población en riesgo y acceso desigual al diagnóstico.
- Usar un costo unitario sin recursos, tiempo ni case-mix: no permite comparación válida.
- Convertir el tablero en un motor de acciones autónomas: introduce riesgos clínicos, financieros y de equidad.
- Suponer que el SUS exige una base clínica única: sus lineamientos establecen interoperabilidad y preservación de sistemas de origen.

## Condiciones de aceptación antes de piloto

- Registro de fuentes, autoridad, cobertura y finalidad aprobado.
- Definiciones de indicadores y enfermedades versionadas.
- Denominadores, periodos y unidades validados.
- Costos conciliados por Finanzas y metodología revisada.
- Reglas territoriales revisadas por Epidemiología/Salud Pública y privacidad.
- Frescura, cobertura y limitaciones visibles.
- Pruebas de seguridad, supresión, reproducibilidad, reconciliación y auditoría.
- Alertas en shadow mode hasta completar validación.
- Aprobación formal de dirección, servicio clínico, epidemiología, finanzas, TI y responsable de protección de datos.
