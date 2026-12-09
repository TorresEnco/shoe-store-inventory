# Análisis y diseño del sistema

Este artefacto describe el código inspeccionado y registra las decisiones que aún requieren confirmación. El [plan](../../PLAN.md) conserva el contrato de datos previsto. Las brechas técnicas y el estado de cada corrección se mantienen en [AUDIT_REMEDIATION.md](../../AUDIT_REMEDIATION.md).

### D-01 Capas y dependencias

La aplicación tiene un frontend React y un backend Spring Boot con PostgreSQL. El backend es un monolito modular con `product`, `sale`, `analytics`, `user` y `customer` y configuración en `shared`. Los adaptadores HTTP llaman a los casos de uso. Los servicios de aplicación coordinan el dominio Java y dependen de puertos de salida, implementados por los adaptadores de persistencia.

```mermaid
flowchart LR
    UI["POS móvil · React"] -->|HTTP| WEB["Controladores REST"]
    WEB --> APP["Casos de uso y servicios"]
    APP --> DOM["Dominio Java"]
    APP --> PORT["Puertos de persistencia"]
    JPA["Adaptadores JPA"] -.->|implementan| PORT
    JPA --> PG["PostgreSQL"]
```

El diagrama representa la estructura del software. La ubicación de estos componentes en un entorno de despliegue queda pendiente. [README del proyecto](../../../README.md) · [Reglas del backend](../../../backend/AGENTS.md) · [Despliegue](../despliegue/DESPLIEGUE.md)

### D-02 Venta y stock

El identificador de variante conecta la línea de venta con el producto, color y talla y su stock. Una venta contiene líneas y puede asociar un cliente. La cabecera guarda el identificador de usuario. El diseño transaccional observado concentra procesamiento y anulación en `SaleService`. El controlador construye los importes con `BigDecimal`, el servicio consulta y modifica stock, y el adaptador persiste la venta y sus líneas por cascada. Las columnas `sales.user_id` y `sale_items.variant_id` se mapean como identificadores escalares. [Contrato de datos](../../PLAN.md) · [SaleController](../../../backend/src/main/java/com/shoestore/inventory/sale/infrastructure/adapters/in/web/SaleController.java#L43) · [SaleService](../../../backend/src/main/java/com/shoestore/inventory/sale/application/service/SaleService.java#L38) · [SaleJpaEntity](../../../backend/src/main/java/com/shoestore/inventory/sale/infrastructure/adapters/out/persistence/entity/SaleJpaEntity.java#L34) · [SaleItemJpaEntity](../../../backend/src/main/java/com/shoestore/inventory/sale/infrastructure/adapters/out/persistence/entity/SaleItemJpaEntity.java#L23)

Los escritores de stock aplican un delta SQL condicionado a que el saldo resultante sea válido. Venta y anulación procesan variantes en orden de identificador dentro de la misma transacción. La anulación bloquea la fila de venta antes de decidir si devuelve el stock. La API devuelve `409` si el nuevo saldo queda fuera de rango o la venta ya está anulada. La política decimal corresponde a FIN-01. [Backlog](../../AUDIT_REMEDIATION.md)

`POST /api/sales` requiere el encabezado `Idempotency-Key` con un UUID. El servidor reserva el par empleado autenticado y clave junto con una huella SHA-256 del contenido. La venta y la referencia a su identificador se confirman en la misma transacción. Un reintento igual devuelve `201` con la misma venta en su estado actual. Si cambia el contenido, devuelve `409`. El POS conserva la clave en memoria y bloquea la edición durante un resultado incierto. Al recargar o terminar la sesión, el cajero debe revisar el historial antes de recrear el cobro. [TX-02](../../AUDIT_REMEDIATION.md)

El agregado de venta valida las líneas y calcula subtotales y total con `BigDecimal` antes de aplicar cambios de stock. El esquema local guarda importes con escala 2. Cada línea exige un precio unitario mayor que cero. El precio se representa a dos decimales exactos, admite ceros finales redundantes y rechaza fracciones de céntimo. El formulario de caja conserva la entrada inválida y pide corregirla. [FIN-01](../../AUDIT_REMEDIATION.md)

El checkout conserva el cálculo del carrito como vista previa y usa el resultado de `POST /api/sales` para el resumen confirmado. El cliente valida identificador, estado, medio, cantidades e importes necesarios para presentarlo, incluida la suma de subtotales en céntimos. Si no puede interpretar ese resultado, mantiene el intento incierto y su clave. `SaleSummaryDialog` muestra el estado actual, también `CANCELLED`, y construye el enlace de WhatsApp desde ese mismo resultado. El sistema no calcula un desglose fiscal ni emite comprobantes; compartir abre la preparación del mensaje y requiere intervención del usuario. [UX-02 y evidencia](../pruebas/PRUEBAS.md#ux-02--resumen-de-venta-confirmado)

### D-03 Identidad y permisos

La desactivación conserva su política y su orden de comprobación: cuenta protegida, cuenta propia y último administrador activo. `UserService` devuelve los motivos mediante `UserDeactivationException`, una excepción Java pura con razones de negocio. `UserController` los traduce a las mismas `ResponseStatusException`, códigos y mensajes previos. Las restricciones de rol y CSRF permanecen en la cadena de seguridad, y el actor sigue proviniendo de la sesión. No cambia la transacción, la persistencia ni la política de activación. [Pruebas de reglas y contrato antes/después](../pruebas/PRUEBAS.md#arc-01--errores-de-usuario-sin-http-en-aplicación)

Se elige sesión Servlet para el POS web y se reutiliza la validación BCrypt de cuentas activas. React y API deben publicarse bajo el mismo origen. La SPA obtiene un token mediante GET /api/auth/csrf antes del login y lo renueva después del login y obtiene uno nuevo antes del siguiente login tras logout. La cookie de sesión es HttpOnly, Secure en producción con HTTPS y SameSite=Lax para esta topología. El estado del permiso se comprueba en el servidor. La interfaz consulta GET /api/auth/me al recargar. [Requisito RNF-03](../requisitos/REQUISITOS.md#rnf-03-autorización-del-servidor) · [SEC-01](../../AUDIT_REMEDIATION.md)

El POST de login admite hasta 10 intentos por nombre de usuario normalizado y 60 por dirección de cliente en ventanas de cinco minutos que empiezan con el primer intento. Cada solicitud válida admitida consume un intento antes de consultar credenciales, incluso si después inicia sesión correctamente. El exceso recibe `429` con `Retry-After`. Los contadores caducan y su almacenamiento tiene un límite de 10 000 claves activas o pendientes de limpieza. Al llegar a esa capacidad se rechazan temporalmente nuevas claves. El estado reside en memoria de una instancia y se reinicia con ella. [Justificación del control](../../AUDIT_REMEDIATION.md#decisión-previa-a-p1) · [LoginAttemptLimiter](../../../backend/src/main/java/com/shoestore/inventory/user/infrastructure/adapters/in/web/LoginAttemptLimiter.java)

El primer administrador se aprovisiona en un proceso sin servidor HTTP que reutiliza el caso de uso de usuarios y BCrypt. La comprobación de administrador activo y el alta ocurren con un bloqueo transaccional de la tabla de usuarios para impedir dos altas iniciales concurrentes. [Caso de uso](../../../backend/src/main/java/com/shoestore/inventory/user/application/service/UserService.java) · [Despliegue](../despliegue/DESPLIEGUE.md#aprovisionamiento-y-cuentas-de-demostración)

El aprovisionamiento y los cambios de estado comparten el bloqueo transaccional existente de la tabla `users`. Se adquiere antes de leer la cuenta y se mantiene hasta el fin de la transacción para conservar la comprobación del último administrador frente a escrituras concurrentes. El bloqueo permite lecturas de sesión. El caso de uso aplica la misma validación de contraseñas antes de BCrypt en ambos flujos de alta. [Evidencia](../pruebas/PRUEBAS.md#protección-de-cuentas-administrativas)

### D-04 Inventario e indicadores

El módulo `product` representa el catálogo y sus variantes. Los ajustes operan sobre el saldo de una variante. `analytics` consulta líneas de ventas completadas, agrupa por producto y color y combina resultados con el stock del catálogo. La interfaz consulta el informe persistido mediante la API. ABC y riesgo siguen las reglas confirmadas de D-07; ya no muestran cifras ni acciones de demostración. [ProductService](../../../backend/src/main/java/com/shoestore/inventory/product/application/service/ProductService.java#L42) · [Consulta Pareto](../../../backend/src/main/java/com/shoestore/inventory/analytics/infrastructure/adapters/out/persistence/repository/SpringDataAnalyticsRepository.java#L13) · [MetricsView](../../../frontend/src/views/MetricsView.tsx#L17)

## Registro de decisiones significativas

### D-05 Esquema versionado y propiedad histórica

El esquema se instala con SQL versionado y Hibernate valida los mapeos al arrancar. PostgreSQL exige referencias válidas de venta y variante, una variante por producto, color y talla, stock no negativo y líneas con precio y cantidad positivos y subtotal coherente. La propiedad histórica desconocida se conserva como `NULL`. Una clave foránea valida los empleados asignados y un disparador exige empleado en las ventas nuevas y evita que se borre una atribución existente. Una operación autorizada puede anular una venta histórica y mantener su empleado desconocido. [Migración](../../../backend/db/migrations/002-sale-and-stock-integrity.sql) · [Despliegue](../despliegue/DESPLIEGUE.md)

### D-06 Edición persistente de catálogo

Estado implementado y probado en aislamiento. El caso de uso recibe nombres de marca, categoría y color, reutilizando referencias existentes por nombre exacto. La API anterior de alta por identificadores continúa disponible. El adaptador bloquea el producto durante la edición, modifica metadatos y precios y agrega variantes. Conserva las variantes ya registradas y rechaza su eliminación, reasignación o sustitución. Hibernate actualiza solo los campos modificados de la variante para que una escritura de precio conserve el stock concurrente. El adaptador refresca el resultado después de escribir. Las existencias actuales solo se alteran por los escritores de stock existentes. La política de eliminación futura queda pendiente. [RF-03](../requisitos/REQUISITOS.md#rf-03-alta-y-edición-de-catálogo) · [Verificación](../pruebas/PRUEBAS.md#pos-01--persistencia-del-catálogo)

Para cada decisión futura, actualizar la sección relacionada o incorporar una entrada con contexto, alternativas, opción elegida, motivo, impacto en requisitos y evidencia de verificación. Usar **pendiente de validación** mientras falte una decisión. Las alternativas del backlog conservan su estado de propuesta hasta que haya evidencia de la elección.


### D-07 ABC y liquidación por variante

Estado implementado y verificado en aislamiento. El responsable confirmó las reglas de [RF-04](../requisitos/REQUISITOS.md#rf-04-rotación-de-inventario) el 26 de noviembre de 2026. El servicio clasifica ingresos por modelo-color usando comparación exacta de BigDecimal y acumulado previo; ordena empates por producto y color. La API añade colorId para identificar los grupos sin depender de sus nombres.

La consulta de liquidación opera por variante, con antigüedad estrictamente superior a 45 días, stock positivo y ausencia de ventas completadas en una ventana fija de 45 días. Un NOT EXISTS excluye las variantes con ventas vigentes; una anulación deja de contar. El indicador suma pares y las sugerencias identifican modelo, color y talla. No requiere cambios de esquema ni movimientos de stock. El rango de ventas es semiabierto y se limita a 1–365 días. D-08 fija el reloj comercial de Lima para ventas, consultas analíticas y altas de variantes; las fechas históricas se conservan y su zona de origen sigue pendiente de confirmación.

React valida el contrato recibido, presenta estados de carga, vacío y error, y descarta respuestas del período anterior. El filtro de clase usa botones con aria-pressed. La cabecera permite redistribuir controles y la navegación puede contraerse para mantener el contenido a 320 px con texto ampliado. [Verificación](../pruebas/PRUEBAS.md#ana-01-y-ana-02--analítica-real)


### D-08 Día comercial de Lima y fechas existentes

Implementado y verificado en aislamiento; pendiente la conciliación de la zona de origen del histórico real. Las columnas existentes son timestamp sin zona y los callbacks anteriores usaban LocalDateTime.now() de la JVM, sin guardar su zona. No es posible reconstruir un instante de origen solo con esos valores. Se conserva el esquema, el contrato HTTP LocalDateTime y cada valor histórico; no se convierten filas ni se añade una migración.

SaleService usa un reloj de America/Lima para determinar el día actual. Todas las consultas de ventas incluyen inicio y excluyen fin, conservando el filtro por propietario. BusinessTime define el calendario compartido, y las nuevas fechas de ventas y variantes se generan en Lima con precisión de microsegundos, igual que timestamp(6). AnalyticsService usa el mismo calendario para que las ventas y la antigüedad de las variantes sigan siendo comparables aunque la JVM tenga otra zona. Se mantienen las fechas explícitas de registros ya existentes y no se modifica la zona global del proceso.

Los relojes inyectados en pruebas comprueban la medianoche comercial sin modificar el reloj del equipo. La prueba de persistencia ejecuta Spring con la JVM en Asia/Tokyo y PostgreSQL en America/Lima. [Implementación](../implementacion/IMPLEMENTACION.md#matriz-de-trazabilidad) · [Resultados](../pruebas/PRUEBAS.md#hist-01--día-comercial-y-límites-de-fecha)

### D-09 Identidad explícita de cliente y pares netos

El responsable confirmó la selección explícita el 30 de noviembre de 2026. `customerId` es opcional en el cobro: cuando existe, el caso de uso consulta ese registro y toma su identidad del servidor; sin identificador, los datos escritos registran un cliente nuevo. Público General no crea un registro. Se elimina la inferencia por nombre, teléfono y cadenas numéricas introducidas como nombre. Esto permite distinguir homónimos y registros históricos duplicados sin imponer una unicidad nueva ni transformar datos. Las asociaciones erróneas antiguas requieren una conciliación aparte y autorizada.

El adaptador de clientes calcula `totalPurchases` como suma de cantidades de líneas de ventas COMPLETED, mediante una consulta agrupada que devuelve también clientes sin ventas con cero. Búsqueda, listado y consulta por identificador comparten esa definición. El caso de uso ya no incrementa el contador almacenado; la columna histórica se conserva por compatibilidad de esquema, pero no es la fuente de las lecturas. Las ventas concurrentes, reintentos y anulaciones se reflejan a partir de los registros confirmados, sin una segunda actualización de contador susceptible a carreras. No hay migración ni dependencia entre entidades JPA de módulos distintos en la consulta.

La huella de idempotencia incorpora el identificador cuando está presente, diferenciando dos clientes con los mismos datos visibles. Cuando falta, conserva exactamente el formato anterior para aceptar cobros pendientes de clientes ya publicados. El checkout bloquea la selección y los datos durante un resultado desconocido. [RF-01](../requisitos/REQUISITOS.md#rf-01-venta-en-caja) · [Trazabilidad](../implementacion/IMPLEMENTACION.md#matriz-de-trazabilidad)

### D-10 Plan de carga de listados

Implementado y verificado con datos sintéticos el 1 de diciembre de 2026; pendiente validar el volumen y presupuesto HTTP de operación. La línea base confirmó N+1 al mapear relaciones: el catálogo de 1.000 productos ejecutaba 1.018 consultas y el historial de 20.000 ventas, 20.001. Se limita el cambio a los repositorios de lectura: `findAll` de productos aplica un `EntityGraph` con categoría, marca, variantes y sus colores; los dos listados por fecha de ventas cargan sus líneas. Las consultas individuales, bloqueos de escritura y asociaciones globales conservan su configuración. [Spring Data JPA, grafos de entidades](https://docs.spring.io/spring-data/jpa/reference/jpa/query-methods.html)

El resultado conserva una consulta para catálogo, una para cada listado de historial y tres para el informe analítico: agregado de ventas, catálogo e inventario estancado. Los grafos no cambian filtros, permisos, DTOs, transacciones ni esquema. Las regresiones controlan raíces sin duplicados, variantes ordenadas, relaciones opcionales, total de ventas e informe y alcance por empleado. Se prefirió este cambio frente a activar carga anticipada global o añadir índices sin evidencia.

La medición usa estadísticas de Hibernate activadas solo en la prueba, una sesión nueva por lectura, un calentamiento y tres muestras por escenario. Registra consultas preparadas y tiempos del caso de uso; no mide serialización JSON, transferencia, navegador ni concurrencia. Los listados siguen materializando el resultado completo; decidir paginación requiere acordar volumen y presupuesto, y cambiar el contrato y la UI de forma coordinada. No se añadieron dependencias, índices ni migraciones. [Hibernate 7.4, estadísticas](https://docs.hibernate.org/orm/7.4/javadocs/org/hibernate/stat/Statistics.html) · [Resultados](../pruebas/PRUEBAS.md#perf-01--lecturas-sin-n1)
