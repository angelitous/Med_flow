# MEDFLOW — Deep Research: por qué los sistemas web colapsan, no escalan o son comprometidos

**Tipo:** revisión técnica aplicada de literatura científica y evidencia empírica.  
**Fecha de corte:** 21 de diciembre de 2026.  
**Dominio de aplicación:** MEDFLOW, plataforma hospitalaria integrada, on-premises y multiinstitución.  
**Estado:** investigación y requisitos de arquitectura propuestos; no es una auditoría de seguridad, pentest, certificación ni evidencia de que un despliegue hospitalario ya cumpla estos controles.

---

## 0. Pregunta de investigación

¿Por qué los sistemas web dejan de responder bajo demanda, no escalan cuando aumenta su uso, sufren interrupciones aunque tengan redundancia, o son comprometidos por actores internos o externos?

La revisión separa tres resultados diferentes:

1. **Pérdida de disponibilidad:** el sistema no responde, responde tarde o deja de ofrecer funciones esenciales.
2. **Falta de escalabilidad:** el coste, latencia, tasa de error o complejidad operacional crecen de forma no sostenible cuando aumenta la carga, los datos, los usuarios o las dependencias.
3. **Compromiso de seguridad:** un actor o componente no autorizado obtiene acceso, modifica, divulga, destruye o interrumpe recursos.

No se deben confundir. Un ataque DDoS puede causar indisponibilidad sin vulnerar los datos. Una falla de autorización puede divulgar expedientes mientras todos los servidores reportan estado saludable. Una plataforma puede escalar horizontalmente y continuar expuesta a un ataque de cadena de suministro.

## 1. Método y límites de la revisión

Se priorizaron artículos revisados por pares, actas de conferencias reconocidas, estudios empíricos, análisis de incidentes hospitalarios y publicaciones técnicas primarias. Se incluyeron:
- estudios longitudinales de incidentes y fallos de servicios reales;
- experimentos de carga, admission control y arquitectura de sistemas distribuidos;
- análisis empíricos de vulnerabilidades web, JavaScript y cadena de suministro;
- estudios de incidentes en hospitales y estimaciones de efectos sobre operación y pacientes.

No se realizó un metaanálisis porque las poblaciones, definiciones de incidente, periodos, sistemas y métodos son heterogéneos. Los porcentajes de una muestra de incidentes no deben interpretarse como probabilidades universales para MEDFLOW. Los incidentes publicados sufren sesgo de divulgación, subregistro y selección. Los resultados experimentales de una plataforma de prueba tampoco son garantías de rendimiento en un hospital real.

## 2. Conclusión central

Las interrupciones y compromisos rara vez se explican por una sola pieza defectuosa. El patrón recurrente es una combinación de:
- recursos compartidos que alcanzan saturación;
- dependencias síncronas y puntos únicos de fallo;
- colas/reintentos sin límites;
- recuperación no probada;
- cambios de software o configuración sin barreras suficientes;
- autorización incompleta entre usuarios, objetos y funciones;
- errores de implementación y configuración;
- dependencias de terceros y credenciales comprometibles;
- detección tardía y falta de ejercicios operativos.

**Principio de diseño:** MEDFLOW debe tener límites explícitos, aislamiento de fallos, autorización en cada frontera, observabilidad de extremo a extremo y recuperación comprobada. Añadir servidores o productos de seguridad sin resolver esos mecanismos no es una estrategia suficiente.

## 3. Por qué colapsan: disponibilidad y fallos en cascada

### 3.1 Evidencia empírica de interrupciones reales

Gunawi et al., en *Why Does the Cloud Stop Computing? Lessons from Hundreds of Service Outages* (ACM SoCC 2016, DOI 10.1145/2987550.2987583), analizaron 32 servicios populares de Internet. El estudio examinó 1,247 reportes públicos y postmortems que describían 597 interrupciones no planificadas entre 2009 y 2015.

El trabajo encontró que tener redundancia no basta. La recuperación depende de una cadena completa: detectar correctamente el fallo, ejecutar un failover correcto y disponer de un componente de respaldo que realmente funcione. Una falla de detección, un bug en failover o un fallo simultáneo/correlacionado del respaldo puede convertir una arquitectura redundante en una interrupción.

En la clasificación de causas conocidas aparecen actualizaciones de software, red, bugs, configuración, carga y dependencias entre servicios, entre otras. Una parte importante de los casos no tenía causa raíz pública suficientemente clara. El conjunto está condicionado por reportes públicos y no representa todos los incidentes del sector; sus porcentajes no son una tabla de probabilidades para cualquier sistema.

**Interpretación:** alta disponibilidad no equivale a recuperación demostrada. Hay que probar la cadena completa y considerar fallos correlacionados.

### 3.2 Sobrecarga y colas: el sistema puede empeorar antes de caer

La capacidad de un servicio depende de la tasa de llegada de trabajo y de la tasa a la que puede completarlo. Como intuición de teoría de colas, en el modelo idealizado M/M/1 el tiempo medio en el sistema es:

\[
W = \frac{1}{\mu-\lambda}
\]

donde \(\lambda\) representa la tasa media de llegada y \(\mu\) la tasa media de servicio, con \(\lambda<\mu\). No es un predictor directo para una aplicación moderna, pero ilustra que la latencia puede aumentar muy rápido cuando la utilización se acerca a la capacidad. Operar permanentemente cerca del 100% deja poco margen para variabilidad, picos, consultas lentas o recuperación.

Welsh y Culler, *Adaptive Overload Control for Busy Internet Servers* (USITS 2003), estudiaron control adaptativo de admisión en servicios web con etapas y colas. Su sistema supervisaba la latencia p90 y modulaba la admisión por etapa; también evaluó diferenciación por clases y degradación específica de la aplicación. La idea no es aceptar todo el tráfico: es proteger el tiempo de respuesta y las funciones importantes filtrando o difiriendo trabajo cuando una etapa se convierte en cuello de botella.

Welsh, Culler y Brewer, *SEDA: An Architecture for Well-Conditioned, Scalable Internet Services* (SOSP 2001), propusieron organizar servicios como etapas conectadas por colas explícitas, con control dinámico de recursos y mecanismos como límites de colas, dimensionamiento de pools, batching y load shedding. El objetivo es que una aplicación mantenga un comportamiento controlado cuando la demanda supera la capacidad, en vez de agotar recursos indiscriminadamente.

**Consecuencia para MEDFLOW:** los procesos deben tener límites de admisión, concurrencia, memoria, tiempo, conexiones y longitud/edad de cola. Una cola ilimitada solo aplaza el fallo y puede convertirlo en agotamiento de memoria, retraso clínico o procesamiento obsoleto.

### 3.3 Reintentos y fallos en cascada

Cuando una dependencia se ralentiza, los clientes pueden agotar sus timeouts y volver a intentar. Si varias capas reintentan simultáneamente, el tráfico aumenta precisamente cuando el componente ya está débil. La recuperación puede producir una segunda sobrecarga: después de reconectar un servicio se acumula una tormenta de solicitudes pendientes o consumidores que intentan ponerse al corriente.

La literatura de ingeniería de fiabilidad de Google describe este comportamiento como retroalimentación positiva: retrasos generan reintentos, los reintentos generan más carga y la carga prolonga los retrasos. Las prácticas recomendadas incluyen backoff exponencial con jitter, presupuesto global de reintentos, límites de intentos/tiempo y evitar que varias capas repitan el mismo trabajo independientemente.

Cotroneo et al., *How Bad Can a Bug Get? An Empirical Analysis of Software Failures in the OpenStack Cloud Computing Platform* (ESEC/FSE 2019), combinaron inyección de fallos con análisis de propagación en OpenStack. Encontraron que muchos fallos no se detectaban o notificaban oportunamente y podían propagarse silenciosamente entre componentes y a través del tiempo. Esto sustenta la necesidad de comprobaciones de runtime, detección y aislamiento, no solo pruebas unitarias.

**Consecuencia para MEDFLOW:** cada operación distribuida debe tener deadline, política de retry, idempotencia y ruta de recuperación definida. Una integración caída no puede consumir todas las conexiones, threads o workers del núcleo.

### 3.4 La latencia de cola importa más al crecer

Dean y Barroso, *The Tail at Scale* (Communications of the ACM, 2013; DOI 10.1145/2408776.2408794), muestran que las variaciones raras de latencia en componentes individuales se vuelven relevantes en servicios de gran escala. Un proceso que consulta muchos componentes en paralelo tiene mayor probabilidad de esperar al menos a uno de los componentes lentos. La contención de CPU/memoria/red, procesos de fondo, pausas de GC, máquinas compartidas y colas contribuyen a la latencia de cola.

La media puede parecer saludable mientras p95/p99 se deterioran. El usuario experimenta la cola de latencia, no solo el promedio.

**Consecuencia para MEDFLOW:** medir p50/p95/p99 por ruta y dependencia; reducir llamadas síncronas encadenadas en workflows críticos; usar límites de tiempo, cachés con frescura explícita y operaciones asíncronas para trabajos no esenciales.

### 3.5 Hotspots: agregar nodos no siempre resuelve el cuello de botella

Cotroneo, Natella y Rosiello, *DRACO: Distributed Resource-aware Admission Control for Large-scale, Multi-tier Systems* (Journal of Parallel and Distributed Computing, 2024; DOI 10.1016/j.jpdc.2024.104935), estudian sobrecargas desequilibradas causadas por hotspots en datastores distribuidos. Su propuesta limita selectivamente solicitudes que apuntan al recurso saturado, en vez de rechazar indiscriminadamente todo el tráfico. En dos casos experimentales concretos, el método conservó rendimiento y utilización bajo condiciones de carga extrema; el resultado de hasta 100 veces la capacidad diseñada pertenece a esos escenarios experimentales y no es un objetivo extrapolable a MEDFLOW.

**Consecuencia:** escalar el número de instancias de aplicación no necesariamente aumenta el rendimiento si el límite está en una tabla, índice, bloqueo, consulta, partición, objeto muy solicitado o pool compartido.

## 4. Por qué no escalan: límites arquitectónicos y operativos

### 4.1 Escalar tráfico no es lo mismo que escalar trabajo útil

Una aplicación puede aceptar más conexiones y aun así procesar menos trabajo útil si cada solicitud provoca:
- varias consultas SQL redundantes;
- consultas sin índices o con planes costosos;
- llamadas síncronas a varios servicios;
- contención por locks;
- serialización/deserialización intensiva;
- procesamiento de archivos o modelos dentro del proceso web;
- fan-out a muchos componentes;
- consultas o exportaciones sin cuotas.

El cuello de botella real puede ser CPU, I/O, red, memoria, conexiones, locks, almacenamiento, una dependencia externa o la tasa de escritura de una entidad compartida. Antes de escalar, debe medirse qué recurso limita el throughput y cuál es su relación con la latencia y los errores.

### 4.2 Fan-out y dependencia de servicios

Un workflow distribuido con muchas llamadas síncronas tiene más oportunidades de fallar y más sensibilidad a los outliers. Cada nueva dependencia añade contrato, autenticación, timeout, política de reintento, modo de fallo, monitoreo y recuperación. Los servicios pueden ser individualmente saludables pero el workflow completo fallar debido a la composición.

El estudio empírico de Waseem et al., *Understanding the Issues, Their Causes and Solutions in Microservices Systems: An Empirical Study* (Journal of Systems and Software, vol. 237, julio de 2026, artículo 112828; DOI 10.1016/j.jss.2026.112828), analizó 2,641 issues de 15 proyectos open-source de microservicios, 15 entrevistas y una encuesta de 150 profesionales de 42 países. Identificó como categorías dominantes de problemas la deuda técnica, CI/CD, manejo de excepciones, ejecución/comunicación entre servicios y seguridad. Entre las causas destacaron errores generales de programación, artefactos/características faltantes y configuración/comunicación inválidas. Es evidencia sobre problemas reportados por desarrolladores en proyectos MSA, no un censo de caídas de producción ni una comparación causal entre monolitos y microservicios.

**Implicación:** microservicios no equivalen automáticamente a escalabilidad ni resiliencia. Dividir un sistema antes de tener límites de dominio, contratos, observabilidad, automatización de despliegue y capacidades operativas añade fallos de red, configuración y coordinación. Para MEDFLOW debe preferirse un modular monolith con límites de dominio estrictos y workers aislados; extraer servicios solo cuando exista evidencia de necesidad de escalado independiente, aislamiento de fallos, propiedad organizacional o requisitos de despliegue diferenciados.

### 4.3 Datos, consultas y crecimiento histórico

Las bases de datos suelen convertirse en cuello de botella por:
- índices incorrectos o ausentes;
- consultas N+1 y lecturas no selectivas;
- transacciones demasiado largas;
- locks y contención;
- pool de conexiones sobredimensionado;
- crecimiento sin política de archivo/retención;
- particionamiento prematuro o incorrecto;
- reportes/analítica ejecutados sobre rutas transaccionales;
- replicación asíncrona sin monitoreo de lag;
- hotspots en claves o filas comunes.

MEDFLOW debe separar las cargas transaccionales de atención y coordinación de las cargas analíticas, de importación, procesamiento multimedia y generación de reportes. No debe ejecutarse una consulta histórica pesada dentro del mismo presupuesto de conexiones que una operación crítica de admisión o documentación.

### 4.4 Cambios y configuración

La disponibilidad puede degradarse por cambios de software, configuración, credenciales, esquemas, certificados o infraestructura. Los cambios afectan sistemas interdependientes y una actualización aparentemente local puede aumentar consultas, modificar el patrón de tráfico o cambiar la compatibilidad con una dependencia.

Controles requeridos:
- configuración validada contra esquema y versionada;
- revisión y autorización de cambios de alto riesgo;
- despliegue progresivo/canary cuando sea posible;
- health gates y observación de métricas antes de ampliar;
- migraciones compatibles entre versión N y N-1 cuando sea viable;
- plan de rollback probado;
- registro del artefacto exacto, commit, migración y configuración;
- evitar despliegues masivos o cambios no reversibles sin plan de reconciliación.

El rollback de aplicación no debe ejecutarse de forma automática si una migración irreversible o el estado clínico ya cambió; requiere una estrategia de compatibilidad y reconciliación segura.

## 5. Por qué son hackeados: clases de vulnerabilidad y fallos de control

### 5.1 Autenticación no significa autorización

Sun, Xu y Su, *Static Detection of Access Control Vulnerabilities in Web Applications* (USENIX Security 2011), explican que las vulnerabilidades de control de acceso son específicas de cada aplicación: las verificaciones pueden no existir, ser incompletas o ser incorrectas. Una autenticación exitosa no significa que la persona tenga permiso para acceder a cualquier paciente, instalación, documento, función o dato.

El problema API más importante para MEDFLOW es **Broken Object Level Authorization (BOLA/IDOR)**: un usuario legítimo modifica o adivina la referencia a un objeto y el backend no vuelve a comprobar que el objeto pertenece al ámbito de autorización de ese usuario. La investigación de Santos Filho et al. (International Journal of Information Security, 2025; DOI 10.1007/s10207-024-00970-5) propone transformar especificaciones OpenAPI en modelos de Petri coloreados para analizar automáticamente ataques BOLA.

**Requisito MEDFLOW:** cada lectura, escritura, búsqueda, descarga, exportación, archivo multimedia, evento, tarea de fondo y operación administrativa debe comprobar en servidor identidad activa, institución, hospital, departamento/relación asistencial, finalidad de uso, permiso, objeto y acción. Las pruebas deben incluir intentos negativos con dos hospitales, dos instalaciones y usuarios diferentes. Ocultar botones o filtrar en el navegador no es control de seguridad.

### 5.2 Autorización por objeto, propiedad y función

La autorización debe cubrir:
- **objeto:** qué expediente, paciente, cama, orden, archivo o documento;
- **propiedad:** qué campos puede leer o modificar;
- **función:** qué operación puede realizar;
- **contexto:** en qué institución, unidad, finalidad y relación asistencial;
- **tiempo/estado:** si la sesión, credencial, asignación o permiso continúa vigente.

Un control que protege una pantalla pero no la API, exportación, búsqueda, worker o endpoint alternativo deja rutas equivalentes sin protección.

### 5.3 Consumo de recursos y disponibilidad como superficie de seguridad

El OWASP API Security Top 10 2023 incluye consumo irrestricto de recursos, fallos de autorización, autenticación rota, SSRF, configuraciones inseguras, inventario incompleto de APIs y consumo inseguro de APIs de terceros. No son solo fallos de código: pueden permitir exfiltración, abuso de negocio, consumo de CPU/memoria, gasto inesperado o indisponibilidad.

**Requisito:** límites de tamaño, páginas, consultas, filtros, exportaciones, concurrencia, tasa por usuario/dispositivo/instalación y cuotas de integración. Una API no debe aceptar trabajos ilimitados ni exponer una ruta de exportación masiva sin autorización y monitoreo.

### 5.4 ReDoS y disponibilidad en Node.js

Staicu y Pradel, *Freezing the Web: A Study of ReDoS Vulnerabilities in JavaScript-based Web Servers* (USENIX Security 2018, pp. 361–376), estudiaron 2,846 sitios web populares y encontraron 25 vulnerabilidades nuevas en módulos populares; 339 sitios de su muestra tenían al menos una vulnerabilidad ReDoS. Una expresión regular con complejidad algorítmica patológica puede bloquear el event loop de un servidor JavaScript durante segundos o más. Un solo proceso ocupado deja de atender solicitudes concurrentes aunque el servidor no haya sido comprometido para leer datos.

**Requisitos para MEDFLOW/Node.js:**
- límites estrictos de tamaño y complejidad de entradas;
- evitar expresiones regulares ambiguas y validaciones costosas en rutas síncronas;
- revisión y pruebas de patrones/parseadores;
- aislar tareas CPU-bound o parseo de archivos en workers/procesos acotados;
- deadlines, cancelación y límites de memoria;
- monitorear event-loop delay/utilization y latencia p95/p99;
- actualizar dependencias vulnerables y mantener regresiones de rendimiento.

### 5.5 Cadena de suministro y dependencias

Zimmermann et al., *Small World with High Risks: A Study of Security Threats in the npm Ecosystem* (USENIX Security 2019, pp. 995–1010), analizaron más de 800,000 paquetes y sus relaciones de dependencia/mantenimiento. Encontraron que determinados paquetes y unas pocas cuentas de maintainers podían afectar grandes porciones del ecosistema; también observaron dependencias vulnerables que persistían por falta de mantenimiento.

Zahan et al., *What Are Weak Links in the npm Supply Chain?* (ICSE 2022; DOI 10.1145/3510457.3513044), analizaron metadatos de 1.63 millones de paquetes npm, identificaron señales de debilidad y en estudios de caso encontraron paquetes maliciosos y cuentas de mantenimiento susceptibles a takeover. El resultado es evidencia de riesgo sistémico en el ecosistema, no la probabilidad de que una dependencia concreta de MEDFLOW sea comprometida.

Brito et al., *Study of JavaScript Static Analysis Tools for Vulnerability Detection in Node.js Packages* (IEEE Transactions on Reliability, 2023; DOI 10.1109/TR.2023.3286301), evaluaron nueve herramientas sobre un conjunto curado de 957 vulnerabilidades documentadas de Node.js. Las tres herramientas con mejor desempeño combinadas detectaron como máximo 57.6% del conjunto y reportaron precisión muy baja (0.11% según la métrica del estudio). El alcance es ese dataset de vulnerabilidades y herramientas; no significa que cada escáner moderno tenga exactamente esa tasa. Sí demuestra que un escáner estático no puede certificar que el software sea seguro.

**Requisito:** lockfiles, actualización controlada, revisión de cambios transitivos, SBOM, escaneo de dependencias y contenedores, Actions fijadas por SHA, construcción reproducible/protegida, procedencia y firma de artefactos, verificación previa al despliegue. La revisión humana y pruebas dinámicas/negativas siguen siendo necesarias.

### 5.6 Configuración, secretos e identidad

Una arquitectura puede usar cifrado y aun así fallar si:
- secretos aparecen en logs, repositorios, imágenes o artefactos;
- una cuenta administrativa es compartida o no tiene MFA;
- una sesión revocada sigue funcionando;
- cuentas de proveedor permanecen activas;
- un token de un usuario se reutiliza como credencial de worker;
- los roles crecen por acumulación y nunca se revisan;
- el sistema confía en headers o atributos enviados por el cliente;
- el backup se puede borrar con las mismas credenciales de producción.

Requisitos: MFA resistente al phishing para accesos sensibles, identidades individuales, privilegio mínimo, cuentas de servicio aisladas, secretos de corta duración cuando sea posible, rotación y revocación, gestión de altas/cambios/bajas, revisión periódica de privilegios y registro inmutable de actividades privilegiadas.

## 6. Evidencia hospitalaria: disponibilidad y seguridad son riesgos clínicos

### 6.1 Incidentes observados en hospitales

Rogge y Bohnet-Joschko, *Cybersecurity Challenges in Hospitals: International Incident Reports Analysis and Expert Validation* (Informatics, 2026; DOI 10.3390/informatics13040054), combinaron cinco conjuntos de reportes internacionales de incidentes de 2021–2024, deduplicaron/filtraron entradas y realizaron validación con expertos hospitalarios. El conjunto unificado incluyó 3,459 incidentes y el subconjunto hospitalario 609. En ese subconjunto, 84.6% de los registros fueron clasificados como incidentes de hacking/IT y 13.1% como acceso/divulgación no autorizados. Entre las subcategorías hospitalarias: ransomware 37.9%, hacking/malware 32%, phishing/ingeniería social 11.5%, insider threat 8% y DoS/DDoS 3%.

Estas cifras describen el conjunto publicado, no incidencia por hospital, probabilidad de ataque ni distribución de todos los incidentes del mundo. Los autores advierten que ciertos ataques de disponibilidad pueden estar infrarrepresentados cuando no implican una brecha de datos notificable. El estudio también destaca factores humanos, proveedores, integración de sistemas y recursos limitados como retos operativos.

Cornejo, Lee y Russell, *A Thematic Analysis of Ransomware Incidents among United States Hospitals, 2016–2022* (Health and Technology, 2024; DOI 10.1007/s12553-024-00890-3), analizaron cualitativamente 65 casos reportados al portal público del HHS OCR. Identificaron patrones vinculados con phishing, vulnerabilidades en servidores, exposición de PHI y terceros/Business Associates. Es una muestra de incidentes reportados en Estados Unidos, no un censo mundial.

### 6.2 Los efectos alcanzan a los pacientes

Neprash, McGlave y Nikpay, *Hacked to Pieces? The Effects of Ransomware Attacks on Hospitals and Patients* (American Economic Journal: Economic Policy, 18(1), febrero de 2026, pp. 256–281; DOI 10.1257/pol.20240594), vincularon una base de ataques ransomware con reclamaciones Medicare de hospitales estadounidenses. Estimaron una caída de 17–24% en el volumen hospitalario durante la semana inicial del ataque, con recuperación del volumen en unas tres semanas. Entre pacientes que ya estaban hospitalizados cuando comenzó el ataque, estimaron un aumento de 34–38% en mortalidad intrahospitalaria.

Es un estudio estadounidense y su estimación no puede trasladarse directamente a hospitales de Querétaro. No obstante, demuestra por qué la resiliencia hospitalaria debe incluir continuidad clínica, no solo uptime de una página.

**Conclusión:** el objetivo de MEDFLOW no puede ser “que el sitio web siempre cargue”. Debe ser que los workflows clínicos y operativos esenciales tengan modos de contingencia seguros, que el dato esté íntegro y que la recuperación no produzca duplicados, pérdida de órdenes o discrepancias de identidad.

## 7. Traducción de la evidencia a arquitectura MEDFLOW

### 7.1 Separar dominios de carga y criticidad

La unidad de escalabilidad no debe ser solamente el número de sesiones. Debe medirse por tipo de workflow, patrón de acceso, coste de consulta, volumen de datos, dependencia externa y criticidad clínica.

| Clase de carga | Ejemplos MEDFLOW | Política de recursos |
|---|---|---|
| C0 — esencial, alta criticidad | Identidad/encuentro, consulta de contexto vigente, operaciones clínicas prioritarias aprobadas | Presupuesto reservado, mínima dependencia síncrona, control de frescura e integridad |
| C1 — operación hospitalaria | Admisión, censo, asignación de tareas, seguimiento de solicitudes | Cuotas por instalación/servicio, transacciones consistentes, colas acotadas |
| C2 — procesamiento | Voz/ASR, OCR, adjuntos, imágenes, validación/importación | Workers aislados, límites de CPU/memoria/archivo, reintentos acotados |
| C3 — analítica diferible | BI, tendencias, reportes históricos, exportaciones y modelos | Primera carga en suspender/deferir durante saturación |

No se debe degradar un workflow retirando autorización, verificación de identidad, auditoría, control de integridad o una comprobación de seguridad clínica. Si no se puede verificar la frescura de un dato clínico esencial, debe mostrarse explícitamente como desconocido/obsoleto y activarse el procedimiento institucional de contingencia; no presentarlo como dato vigente.

### 7.2 Modular monolith primero; microservicios cuando la medición lo justifique

La evidencia de problemas en sistemas MSA aconseja no dividir el núcleo prematuramente. MEDFLOW debe mantener:
- límites de dominio explícitos;
- contratos tipados y versionados;
- ownership de datos y acceso por repositorios;
- workers durables y aislados para trabajos largos/CPU-bound;
- posibilidad de extraer un servicio cuando un dominio necesite escalar, desplegarse o aislarse de forma independiente.

Cada microservicio adicional añade llamadas de red, descubrimiento, credenciales, observabilidad, despliegue, manejo de errores, versionado de contratos y modos de fallo. La separación debe resolver una necesidad demostrada, no ser una meta estética.

### 7.3 Controles de estabilidad que deben convertirse en código

| Control | Requisito de implementación | Evidencia de aceptación |
|---|---|---|
| Admission control | Límites adaptativos por ruta, usuario, instalación, integración y clase de carga | Pruebas demuestran rechazo/defer seguro bajo saturación |
| Bounded queues | Longitud y edad máximas, prioridad, expiración y política de overflow | No hay crecimiento ilimitado de memoria/pendientes |
| Backpressure | Productores reciben señal explícita y reducen carga | Cola no se desborda ante consumidor lento |
| Timeouts/deadlines | Presupuesto de tiempo por request/dependencia y cancelación | Ninguna llamada síncrona queda indefinida |
| Retry budget | Reintentos solo para fallos transitorios, con jitter y límite global | Una falla de dependencia no multiplica la tasa de solicitudes |
| Idempotency | Claves/deduplicación en mutations, jobs, eventos y replay | Repetir solicitud no duplica órdenes ni movimientos |
| Circuit breaker | Apertura y recuperación controlada por dependencia | Servicio degradado no consume recursos del núcleo |
| Bulkheads | Pools separados para API crítica, reportes, voz, multimedia, workers e integraciones | Saturar ASR/reportes no agota conexiones de admisión |
| Cache freshness | Fuente, versión, timestamp, TTL y estado stale visibles | No se muestra dato clínico obsoleto como actual |
| Failover | Detección, promoción, consistencia y failback documentados | Ejercicio real de fallo/restauración registrado |
| Safe load shedding | Suspender primero analítica, inferencia, exportación y batch diferible | La carga esencial mantiene presupuesto; no se omiten guardrails |
| Data integrity | Constraints, transacciones, versiones, reconciliación y auditabilidad | Sin escrituras perdidas o duplicadas tras recuperación |

### 7.4 Protección de seguridad en todas las fronteras

Cada endpoint y cada operación interna debe autorizar por:
- identidad principal y estado actual de la sesión;
- institución/tenant y hospital/facility;
- relación con departamento/servicio/episodio;
- finalidad de uso;
- permiso y acción;
- objeto y propiedades;
- versión y estado del registro.

Los mismos controles se aplican a APIs, exportaciones, descargas, objetos multimedia, búsquedas, workers, consumidores de eventos, administración, migraciones, replay y procesos automatizados. Los tests deben generar pares de usuarios/instalaciones con permisos distintos e intentar lecturas y escrituras fuera del ámbito autorizado.

### 7.5 Diseño de observabilidad

Métricas mínimas por ruta, instalación y clase de carga:
- requests/s, tasa de aceptación/rechazo y códigos de error;
- latencia p50/p95/p99 y timeouts;
- event-loop delay/utilization en Node.js;
- CPU, memoria, heap, GC, file descriptors y saturación de I/O;
- pool DB: conexiones en uso, espera, query latency, locks, deadlocks y réplica lag;
- colas: profundidad, edad, retries, expiraciones, DLQ y workers activos;
- integraciones: disponibilidad, deadline, errores y circuit-breaker state;
- freshness age de datos de paciente, cama, medicación, órdenes y resultados;
- backups: última ejecución, edad, integridad, réplica inmutable y resultado del restore drill;
- seguridad: fallos de autenticación, revocaciones, elevaciones, accesos denegados, exportaciones voluminosas y cambios administrativos.

Los logs, trazas y métricas deben omitir PHI y secretos. Los identificadores deben ser seudónimos cuando sea posible y los eventos de auditoría deben tener integridad y retención controladas.

### 7.6 Pruebas que deben bloquear releases

1. **Load baseline:** carga normal, pico, burst, soak y recuperación, usando datos sintéticos.
2. **Capacity boundary:** encontrar el punto donde p95/p99, errores, cola o pool DB se deterioran.
3. **Dependency fault injection:** caída/latencia de DB, IdP, DNS, storage, broker, LIS/PACS y servicios externos simulados.
4. **Retry storm test:** demostrar que límites/jitter/budget detienen la amplificación.
5. **Hotspot test:** detectar consulta, clave, fila, índice o recurso con contención.
6. **Node event-loop test:** verificar que validación, regex, parseo y tareas CPU-bound no bloqueen la API completa.
7. **Security negative tests:** BOLA/IDOR, escalamiento de función, autorización por propiedad, sesión revocada, tenant/facility mismatch, export y acceso de worker.
8. **Supply-chain gate:** SBOM, lockfile, acciones SHA-pinned, imagen inmutable, firma/procedencia y política de vulnerabilidades.
9. **Failover and restore:** perder una instancia y restaurar bases, medios, configuración, claves y colas en entorno aislado.
10. **Clinical downtime exercise:** continuar manualmente el workflow, conservar autor/tiempo y reconciliar sin duplicidad ni pérdida.

ZAP, k6 y pruebas adversariales automatizadas deben ejecutarse contra entornos sintéticos aislados. No deben apuntar a hospitales reales ni sistemas de terceros sin autorización escrita y coordinación clínica.

### 7.7 Métricas y umbrales: no inventar cifras universales

No debe fijarse un valor arbitrario de usuarios concurrentes, p95, RTO, RPO o CPU como “estándar hospitalario” para Querétaro. Cada instalación requiere:
- business impact analysis;
- clasificación de workflows por criticidad;
- carga real medida (sin PHI en ambientes de prueba);
- presupuesto y capacidad de infraestructura;
- dependencia de sistemas externos;
- procedimientos clínicos manuales y capacidad de reconciliación;
- objetivos aprobados por dirección, seguridad, operaciones y responsables clínicos.

Los objetivos cuantitativos deben ser específicos por workflow y validados con pruebas. La métrica de éxito no es solo uptime: incluye integridad, frescura, exactitud de permisos, completitud de auditoría y capacidad de recuperación.

## 8. Implicaciones concretas para el MEDFLOW ya existente

En la rama funcional inspeccionada existen controles útiles: CodeQL, Gitleaks, Dependabot, auditorías de dependencias, Trivy, pruebas ZAP/k6 en red sintética aislada, contenedor distroless no-root, políticas de runtime y backup/restore de PostgreSQL.

También se documentan límites que siguen abiertos:
- el backup PostgreSQL no cubre todavía el conjunto completo de objetos/media y claves institucionales KMS/HSM;
- firma y atestación de imágenes no están demostradas;
- pinning inmutable de imagen base no está demostrado;
- la integración real con IdP, MFA, revocación y revisión institucional requiere pruebas de aceptación;
- la protección de ramas y reglas efectivas de GitHub requiere verificación administrativa;
- no hay evidencia en esos controles de un pentest independiente ni de una recuperación integral de todo el sistema hospitalario.

Los scanners son capas de detección, no certificados. El estudio de herramientas Node.js muestra límites de cobertura y precisión, por lo que se necesitan revisión, pruebas negativas, DAST, análisis de dependencias, threat modeling y auditoría independiente.

## 9. Prioridades de ingeniería para MEDFLOW

### P0 — antes de cualquier dato clínico real
1. Corregir y verificar gobernanza del branch/release; PR obligatorio y checks requeridos.
2. Inventario de activos, datos, trust boundaries y flujos por instalación.
3. Matriz de autorización negativa para todos los endpoints/objetos/workers/exportaciones.
4. OIDC/MFA, sesión, revocación, service principals y break-glass institucionales probados.
5. RLS/FORCE RLS y roles DB verificados en todas las tablas sensibles; probar pool reuse.
6. Gestión de secretos, cifrado y custodia/rotación/recuperación de claves.
7. Logs/auditoría resistentes a alteración y sin PHI.
8. Separación de red, egress control y acceso remoto de proveedores.
9. Restauración completa de DB + medios + configuración + colas + claves con evidencias.

### P1 — antes de un piloto operacional
1. Colas acotadas, backpressure, deadlines, retry budget e idempotencia.
2. Pools y workers separados por clases de carga.
3. Dashboards SLO p95/p99, pool/locks, queue age, event-loop lag y dependencias.
4. Pruebas de carga/fallo/recuperación y pérdida de dependencia.
5. Failover probado, plan de rollback y reconciliación.
6. Simulacros de downtime clínico, ransomware e IdP outage.
7. Penetration test independiente con alcance autorizado y remediación.

### P2 — escalamiento a red hospitalaria y múltiples instalaciones
1. Capacity planning por instalación y workflow, con medición de hotspots.
2. Alta disponibilidad real de red, proxy, base de datos, almacenamiento, energía e identidad.
3. Segmentación de equipos biomédicos/OT y accesos de terceros.
4. Observabilidad y gestión de incidentes de red multiinstitucional.
5. Promoción del mismo artefacto probado, SBOM, firma, procedencia y verificación de despliegue.
6. Pruebas de operación en modo degradado y reconciliación multiinstitución.

---

## 10. Bibliografía primaria y referencias

### Disponibilidad, escalabilidad y fallos distribuidos

1. Gunawi HS, Hao M, Suminto RO, Laksono A, Satria AD, Adityatama J, Eliazar KJ. **Why Does the Cloud Stop Computing? Lessons from Hundreds of Service Outages.** Proceedings of the 7th ACM Symposium on Cloud Computing (SoCC), 2016, pp. 1–16. DOI: [10.1145/2987550.2987583](https://doi.org/10.1145/2987550.2987583). Estudio de 32 servicios y 597 interrupciones públicas (2009–2015).
2. Dean J, Barroso LA. **The Tail at Scale.** Communications of the ACM. 2013;56(2):74–80. DOI: [10.1145/2408776.2408794](https://doi.org/10.1145/2408776.2408794).
3. Welsh M, Culler D, Brewer E. **SEDA: An Architecture for Well-Conditioned, Scalable Internet Services.** Proceedings of the 18th ACM Symposium on Operating Systems Principles (SOSP), 2001. DOI: [10.1145/502034.502057](https://doi.org/10.1145/502034.502057).
4. Welsh M, Culler D. **Adaptive Overload Control for Busy Internet Servers.** USENIX Symposium on Internet Technologies and Systems (USITS), 2003. [USENIX paper](https://www.usenix.org/conference/usits-03/adaptive-overload-control-busy-internet-servers).
5. Cotroneo D, Natella R, Rosiello S. **DRACO: Distributed Resource-aware Admission Control for Large-scale, Multi-tier Systems.** Journal of Parallel and Distributed Computing. 2024;192:104935. DOI: [10.1016/j.jpdc.2024.104935](https://doi.org/10.1016/j.jpdc.2024.104935).
6. Cotroneo D, De Simone L, Liguori P, Natella R, Bidokhti N. **How Bad Can a Bug Get? An Empirical Analysis of Software Failures in the OpenStack Cloud Computing Platform.** ESEC/FSE, 2019. [ACM proceedings](https://www.sigsoft.org/resources/opentoc/ESECFSE2019-TOC.html).

### Complejidad arquitectónica y microservicios

7. Waseem M, Liang P, Ahmad A, Khan AA, Shahin M, Abrahamsson P, Nasab AR, Mikkonen T. **Understanding the Issues, Their Causes and Solutions in Microservices Systems: An Empirical Study.** Journal of Systems and Software. 2026;237:112828. DOI: [10.1016/j.jss.2026.112828](https://doi.org/10.1016/j.jss.2026.112828). 2,641 issues, 15 proyectos, 15 entrevistas y 150 profesionales encuestados.

### Seguridad web, APIs, Node.js y cadena de suministro

8. Sun F, Xu L, Su Z. **Static Detection of Access Control Vulnerabilities in Web Applications.** USENIX Security Symposium, 2011. [USENIX paper](https://www.usenix.org/conference/usenix-security-11/static-detection-access-control-vulnerabilities-web-applications).
9. Santos Filho A, Rodríguez RJ, Feitosa EL. **Automated Broken Object-Level Authorization Attack Detection in REST APIs Through OpenAPI to Colored Petri Nets Transformation.** International Journal of Information Security. 2025;24:83. DOI: [10.1007/s10207-024-00970-5](https://doi.org/10.1007/s10207-024-00970-5).
10. Staicu CA, Pradel M. **Freezing the Web: A Study of ReDoS Vulnerabilities in JavaScript-based Web Servers.** 27th USENIX Security Symposium, 2018, pp. 361–376. [USENIX paper](https://www.usenix.org/conference/usenixsecurity18/presentation/staicu).
11. Zimmermann M, Staicu CA, Tenny C, Pradel M. **Small World with High Risks: A Study of Security Threats in the npm Ecosystem.** 28th USENIX Security Symposium, 2019, pp. 995–1010. [USENIX paper](https://www.usenix.org/conference/usenixsecurity19/presentation/zimmerman).
12. Zahan N, Zimmermann T, Godefroid P, Murphy B, Maddila C, Williams L. **What Are Weak Links in the npm Supply Chain?** ICSE-SEIP, 2022. DOI: [10.1145/3510457.3513044](https://doi.org/10.1145/3510457.3513044).
13. Brito T, Ferreira M, Monteiro M, Lopes P, Barros M, Santos JF, Santos N. **Study of JavaScript Static Analysis Tools for Vulnerability Detection in Node.js Packages.** IEEE Transactions on Reliability. 2023;72(4):1324–1339. DOI: [10.1109/TR.2023.3286301](https://doi.org/10.1109/TR.2023.3286301).

### Seguridad y continuidad hospitalaria

14. Cornejo GM, Lee J, Russell BA. **A Thematic Analysis of Ransomware Incidents among United States Hospitals, 2016–2022.** Health and Technology. 2024;14:1059–1070. DOI: [10.1007/s12553-024-00890-3](https://doi.org/10.1007/s12553-024-00890-3).
15. Rogge G, Bohnet-Joschko S. **Cybersecurity Challenges in Hospitals: International Incident Reports Analysis and Expert Validation.** Informatics. 2026;13(4):54. DOI: [10.3390/informatics13040054](https://doi.org/10.3390/informatics13040054).
16. Neprash H, McGlave C, Nikpay S. **Hacked to Pieces? The Effects of Ransomware Attacks on Hospitals and Patients.** American Economic Journal: Economic Policy. 2026;18(1):256–281. DOI: [10.1257/pol.20240594](https://doi.org/10.1257/pol.20240594).

### Estándares y guías técnicas complementarias (no se presentan como papers)

17. OWASP Foundation. **OWASP API Security Top 10 – 2023.** [Proyecto](https://owasp.org/API-Security/).
18. NIST. **Cybersecurity Framework 2.0.** [Framework](https://www.nist.gov/cyberframework).
19. NIST. **SP 800-207: Zero Trust Architecture.** [Publicación](https://csrc.nist.gov/pubs/sp/800/207/final).
20. NIST. **SP 800-61 Rev. 3: Incident Response Recommendations and Considerations for Cybersecurity Risk Management.** [Publicación](https://csrc.nist.gov/pubs/sp/800/61/r3/final).
21. HHS. **Health Industry Cybersecurity Practices (HICP) 2023** y HPH Cybersecurity Performance Goals. [HICP](https://hhscyber.hhs.gov/cornerstone-hicp.html), [HPH CPG](https://hphcyber.hhs.gov/).
22. Google SRE. **Addressing Cascading Failures** y **Handling Overload.** [SRE Book](https://sre.google/sre-book/table-of-contents/).

---

## 11. Dictamen de ingeniería

La causa raíz común no es “poco hardware” ni “no tener firewall”. Es la ausencia de límites, aislamiento, control de autoridad, detección y recuperación de extremo a extremo.

Para MEDFLOW, la arquitectura debe responder afirmativamente a estas preguntas antes de afirmar que escala o es resistente:

- ¿Puede una carga de reportes, voz, OCR o analítica consumir recursos que necesita la admisión y la documentación esencial?
- ¿Puede una dependencia lenta provocar que los reintentos saturen las demás?
- ¿Puede el sistema rechazar trabajo de baja prioridad y mantener un comportamiento clínico seguro?
- ¿Puede un usuario de un hospital acceder a un paciente u objeto de otro hospital manipulando una referencia?
- ¿Puede revocarse una sesión, identidad o credencial de servicio y comprobar que deja de funcionar en APIs y workers?
- ¿Puede una dependencia fallar sin provocar una caída en cadena?
- ¿Puede MEDFLOW restaurar datos, medios, configuraciones, colas y claves desde un entorno limpio?
- ¿Puede el hospital operar manualmente y reconciliar los registros sin duplicación o pérdida?
- ¿Podemos demostrar todo lo anterior mediante pruebas repetibles y evidencias conservadas?

**Criterio final:** MEDFLOW no debe declararse escalable, seguro ni apto para datos clínicos reales por tener una arquitectura documentada, pasar CI o responder a /healthz. Debe demostrar rendimiento bajo carga, aislamiento ante fallos, autorización negativa, integridad de datos, recuperación integral y continuidad asistencial mediante pruebas aceptadas por cada institución.
