# Ingeniería del corpus: de casos maestros a un millón de instancias

## Modelo de datos
1. **Case family:** condición clínica/escenario, pregunta de aprendizaje y límites fisiopatológicos.
2. **Master case:** trayectoria validada con fuente, hipótesis, eventos y resultados.
3. **Variant specification:** parámetros permitidos, restricciones, causalidad y condiciones de invalidez.
4. **Instance:** caso generado con versión, semilla, perfil y linaje.
5. **Release batch:** manifiesto, hashes, división de datos, revisión, métricas y limitaciones.

El esquema JSON define el contrato longitudinal. El manifiesto almacena hashes de artefacto comprimido y JSON canónico, conteos, familia y estado de revisión.

## Diversidad real, no permutación superficial
Una instancia nueva solo cuenta como distinta si cambia una trayectoria clínicamente significativa: presentación, comorbilidad, incertidumbre, respuesta, complicación, transición entre servicios o seguimiento. Cambiar edad/sexo/fechas sin alterar una pregunta o curso clínico no constituye diversidad suficiente.

No combinar condiciones arbitrariamente. Cada generador de variante declara dependencias, exclusiones, límites, reglas temporales, unidades y restricciones; el validador rechaza condiciones no cubiertas por casos maestros.

## Generación reproducible
- generación determinística por versión y semilla;
- parámetros y fuentes en manifiesto;
- no uso de pacientes reales, entrenamiento no declarado ni text mining de expedientes;
- conservación del artefacto fuente y versiones;
- hashes SHA-256;
- datos crudos y notas comprimidos sin pérdida;
- no usar IA para inventar resultados ni completar vacíos de evidencia;
- si se integra un LLM más tarde, sus propuestas permanecen borradores y cada afirmación debe vincular a evidencia fuente.

## Validación y control de calidad
**Estructural:** JSON Schema 2020-12, campos requeridos, tipos, enums y límites.

**Semántica:** referencias a evidencia válidas, cronología ordenada, muestra/unidad/método, tiempos de toma y resultado, hallazgo-imagen coherentes y motivos de ausencia explícitos.

**Clínica:** fisiopatología y evolución, farmacología, compatibilidad de resultados, diferenciales razonables, escalamiento y continuidad. Requiere revisión especializada, no se reemplaza con reglas.

**Lengua:** gramática, precisión terminológica, ambigüedad, coherencia y no invención; no usar métrica estilística como sustituto de verdad factual.

## Splits y fugas
Dividir por family_id y linaje completo. Ninguna variante del mismo caso maestro puede aparecer en train y test. Mantener un test bloqueado y fechado; no ajustar generadores, prompts o umbrales después de inspeccionarlo. Agregar un set de estrés por contradicciones, entradas truncadas, errores de transcripción y registros desfasados.

## Escalamiento hacia 1,000,000
No generar un millón antes de validar el método. Fases:
- 0: 3–10 casos seed para cerrar esquema, reglas y auditoría;
- 1: 100 casos maestros por servicios y complejidad, adjudicados;
- 2: 1,000 instancias de familias validadas, evaluación de redundancia/diversidad;
- 3: 10,000 con liberaciones por dominio y test bloqueado;
- 4: hasta 1M solo si se demuestran calidad por estrato, linaje, no duplicación, gobernanza y utilidad por tarea.

Los porcentajes de aceptación deben publicarse con intervalos, muestreo por estrato y tasa de rechazo. Nunca ocultar fallos o redefinir thresholds después de ver el test.

## Riesgo de generalización
Los registros sintéticos sirven para pruebas de software, diseño de formatos y pruebas iniciales de tareas de IA. No reproducen automáticamente la prevalencia, complejidad, lenguaje, recursos, sesgos y decisiones reales de hospitales mexicanos. El paso a datos reales requiere protocolo institucional separado, autorización, comité, seguridad, minimización y evaluación de impacto.
