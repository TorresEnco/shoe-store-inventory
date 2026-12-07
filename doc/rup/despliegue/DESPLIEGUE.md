# Despliegue y operación

## Configuración observada

| Componente | Evidencia del repositorio |
| --- | --- |
| Frontend | React usa rutas relativas /api. En desarrollo Vite las reenvía a localhost:8080. En producción, servir el bundle y enrutar /api al backend bajo el mismo origen HTTPS. [Vite](../../../frontend/vite.config.ts) · [Cliente HTTP](../../../frontend/src/services/api.ts) |
| Backend | El POM utiliza Java 25, Spring Boot y Maven. La configuración principal fija el puerto `8080` y CORS admite el origen local de desarrollo. [pom.xml](../../../backend/pom.xml#L29) · [application.properties](../../../backend/src/main/resources/application.properties#L3) · [WebCorsConfig](../../../backend/src/main/java/com/shoestore/inventory/shared/config/WebCorsConfig.java#L11) |
| Datos | PostgreSQL con `ddl-auto=validate`. El arranque requiere `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME` y `SPRING_DATASOURCE_PASSWORD`. Entregar los valores por configuración externa del proceso o un gestor de secretos. [Validación de configuración](../../../backend/src/main/java/com/shoestore/inventory/shared/config/DatabaseSettings.java) |

## Pruebas backend aisladas

Desde `backend/`, ejecutar `.\mvnw.cmd -o -B -ntp test` sin las variables de integración ejecuta las pruebas unitarias y web y omite los escenarios PostgreSQL. Un resultado exitoso con omisiones no acredita esas integraciones. No habilitar variables que apunten a datos de trabajo.

Para el contexto, preparar un clúster PostgreSQL desechable vacío, restringido a `127.0.0.1`, con un puerto libre y el usuario de fixture `tx01_fixture` / contraseña exclusiva de prueba `fixture-only`. En PowerShell, asignar `$env:CTX_TEST_JDBC_URL = 'jdbc:postgresql://127.0.0.1:PUERTO/postgres'`, reemplazando `PUERTO`, y ejecutar `.\mvnw.cmd -o -B -ntp '-Dtest=InventoryApplicationTests' test`. La prueba aplica las migraciones 000–002 y exige un esquema público sin tablas; recrear el clúster para repetir. Finalizada la prueba, detener ese clúster y quitar la variable con `Remove-Item Env:CTX_TEST_JDBC_URL`.

Las otras pruebas usan `TX01_TEST_JDBC_URL` (concurrencia), `DATA_TEST_JDBC_URL` (clientes), `HIST_TEST_JDBC_URL` (historial) y `ANA_TEST_JDBC_URL` (analítica). Cada escenario necesita su propio clúster vacío; no apuntar varias variables al mismo clúster ni reutilizar uno ya migrado. Se conserva el patrón existente, sin instalar un runner nuevo. [Resultados y limitaciones del entorno](../pruebas/PRUEBAS.md#qa-01--contexto-backend-aislado)

## Evidencia y condiciones para operar

### Recorrido integrado de caja

Construir el frontend con `npm.cmd run build` desde `frontend/`. Preparar un clúster PostgreSQL desechable vacío con el usuario de fixture indicado arriba, restringido a loopback y con un puerto libre. Desde `backend/`, asignar `$env:POS_TEST_JDBC_URL = 'jdbc:postgresql://127.0.0.1:PUERTO/postgres'` reemplazando `PUERTO`, y ejecutar `.\mvnw.cmd -o -B -ntp '-Dtest=PosBrowserTests' test`. La variable es independiente de las demás integraciones: no compartir su base con otros casos ni apuntarla a la base de trabajo. Sin ella, la prueba se omite.

La prueba aplica 000–002 tras rechazar tablas preexistentes en public, crea tres cuentas y variantes sintéticas y arranca Spring en perfil test, con configuración del classpath y puerto aleatorio de loopback. Invoca `frontend/tests/live-pos-browser.mjs` con Node; este sirve el bundle y reenvía `/api` al servidor real mediante un proxy del mismo origen que conserva Host, Origin, cookies y CSRF. No simula la API. La cadena de seguridad permanece intacta: el backend continúa sin servir la interfaz directamente.

Se requiere Node disponible en PATH y Edge instalado; por defecto se usa `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`. Para otro ejecutable compatible con CDP, definir `POS_BROWSER_PATH` con su ruta; solo Edge fue verificado. Las credenciales de prueba son aleatorias y se transmiten al proceso hijo sin registrarlas. El único fallo de red inducido trunca una respuesta de venta `201` después de que el servidor haya confirmado la transacción. Para catálogo, CDP modifica dos solicitudes antes de enviarlas: precio cero en el alta y omisión de una variante existente en la edición. Las respuestas proceden del servidor real. El recorrido también crea, edita y recarga el catálogo y ajusta stock desde otra solicitud mientras el formulario conserva su saldo anterior. [Cobertura de catálogo](../pruebas/PRUEBAS.md#qa-01--recorrido-integrado-de-catálogo)

El runner cierra Spring, el proxy y el navegador y elimina su perfil temporal al terminar normalmente. Tras Maven, detener el clúster externo, eliminar exclusivamente su carpeta temporal y quitar `POS_TEST_JDBC_URL` del proceso. Para repetir, recrear un clúster vacío. El log del navegador y las capturas quedan en `backend/target/pos-browser/`, ignorado por Git; las aserciones JDBC comprueban el estado confirmado antes de cerrar Spring. Este montaje usa HTTP local: no acredita el proxy HTTPS ni el teléfono del destino. [Evidencia y cobertura](../pruebas/PRUEBAS.md#qa-01--recorrido-integrado-de-caja)

### Medición de lecturas sin datos de trabajo

La regresión `ReadPerformanceTests` requiere su propio clúster PostgreSQL desechable vacío, con el usuario de fixture descrito arriba. En `backend/`, asignar `$env:PERF_TEST_JDBC_URL = 'jdbc:postgresql://127.0.0.1:PUERTO/postgres'` y ejecutar `.\mvnw.cmd -o -B -ntp '-Dtest=ReadPerformanceTests' test`. Reemplazar `PUERTO` por el puerto de loopback del clúster. La prueba rechaza un esquema público con tablas antes de migrar y luego trunca exclusivamente su fixture para alternar escenarios de 100 y 1.000 productos. Nunca usar una base de trabajo o compartida. Para repetir, recrear el clúster; al terminar, detenerlo y quitar `PERF_TEST_JDBC_URL` del proceso.

La prueba imprime volumen, número de consultas y mediana y máximo de tres muestras después de un calentamiento. Los límites automatizados son una consulta para catálogo e historial y tres para analítica, con sesiones nuevas y Open EntityManager in View desactivado. Los tiempos no son límites de CI ni garantías de producción. No activar estadísticas de Hibernate en producción para instalar este cambio. La fixture SQL vive en `src/test/resources/read-performance-fixture.sql`; no es una migración. [Evidencia](../pruebas/PRUEBAS.md#perf-01--lecturas-sin-n1)

### Arranque local en Windows

Para la base de trabajo existente, completar `backend/config/application.properties`, excluido de Git, con URL JDBC, usuario y contraseña de PostgreSQL. La plantilla versionada es [application.properties.example](../../../backend/config/application.properties.example); en otra copia del repositorio, copiarla como `application.properties` en la misma carpeta. No guardar credenciales en `src/main/resources`, que se empaqueta con la aplicación. En archivos properties, una barra inversa literal se escribe como `\\`.

Desde pgAdmin, seleccionar el servidor y abrir Properties → Connection para consultar Host name/address, Port y Username. El nombre de la base de la aplicación aparece bajo Databases; Maintenance database puede ser otra base. La URL tiene formato `jdbc:postgresql://HOST:PUERTO/BASE`. La contraseña es la del usuario de PostgreSQL, definida al instalarlo o crear ese rol; no es la contraseña de acceso al POS ni la contraseña maestra de pgAdmin.

Con PostgreSQL activo y Java 25, abrir una terminal en `backend/` y ejecutar `.\mvnw.cmd spring-boot:run` en PowerShell o `./mvnw spring-boot:run` en Git Bash. El primer arranque puede descargar dependencias; usar `-o` solo cuando todas estén en caché. Spring carga automáticamente `config/application.properties` desde ese directorio. Las variables `SPRING_DATASOURCE_*`, si existen en el proceso, tienen prioridad sobre el archivo. No activar `demo` ni repetir migraciones para revisar la base de trabajo ya preparada.

En otra terminal, desde `frontend/`, ejecutar `npm run dev` y abrir la URL que indique Vite (normalmente `http://localhost:5173`). Si faltan dependencias, ejecutar antes `npm ci`. Vite reenvía `/api` a `localhost:8080`. Iniciar sesión con una cuenta existente; ADMIN permite revisar analítica y administración. Detener ambos procesos con Ctrl+C. Para una base vacía, seguir primero la instalación del esquema y el aprovisionamiento descritos abajo.

Si `./mvnw` falla con `execvpe(/bin/bash) failed`, abrir PowerShell y usar `.\mvnw.cmd spring-boot:run` desde `backend/`: el Bash de WSL puede estar disponible sin una distribución Linux funcional. En PowerShell, `npm.cmd run dev` desde `frontend/` permite invocar explícitamente el ejecutable Windows. Abrir la URL solo después de que Vite indique `ready`; arrancar el backend no inicia el frontend.

Usar **http://localhost:5173** para la revisión local. La política CORS actual permite ese origen; las peticiones con `Origin: http://127.0.0.1:5173` reciben 403 aunque las peticiones sin Origin respondan. Las cuentas adicionales de revisión `local-admin` (ADMIN) y `local-cashier` (CASHIER), creadas por solicitud del responsable, se documentan con sus claves en `backend/config/LOCAL_ACCESS.md`, archivo privado excluido de Git. Son datos de la base local; no se recrean ni se cambian sus claves al reiniciar. La documentación versionada no contiene contraseñas.

### Instalación y actualización del esquema

- **Base vacía.** Ejecutar con `psql -X -v ON_ERROR_STOP=1` los archivos [000](../../../backend/db/migrations/000-initial-schema.sql), [001](../../../backend/db/migrations/001-sale-idempotency.sql) y [002](../../../backend/db/migrations/002-sale-and-stock-integrity.sql), en ese orden, antes de arrancar Spring.
- **Base existente.** En una copia representativa, ejecutar primero la [consulta de conciliación](../../../backend/db/checks/002-preflight.sql). Resolver cualquier conteo distinto de cero salvo el de ventas históricas sin propietario, que se conserva. Con el esquema base ya presente, ejecutar `001` si falta y aplicar `002` una sola vez. Verificar que Hibernate arranque con `validate`, que el conteo de ventas históricas se conserve y que las restricciones estén presentes. Para aplicar en la base de trabajo, coordinar la parada de escrituras, contar con un respaldo restaurable y obtener autorización.

`002` aplica sus cambios en una transacción. Si falla una restricción sobre datos existentes, PostgreSQL conserva el estado anterior. Las ventas sin empleado siguen visibles solo para ADMIN. En la base de trabajo están aplicadas `001` y `002`. Antes de aplicar `002` allí se restauró y cotejó un respaldo en un PostgreSQL temporal. El respaldo se conserva en el directorio privado de copias locales. Actualizar juntos la API y el frontend, porque la API exige `Idempotency-Key` para cobrar. [Pruebas de esquema](../pruebas/PRUEBAS.md#db-01--esquema-versionado)

El trabajo actual se realiza en local. El recorrido HTTPS en loopback y la prueba de direcciones reenviadas sirven como evidencia local. La comprobación del proxy de destino y del teléfono se retomará cuando se defina el entorno de publicación. [Registro de pruebas](../pruebas/PRUEBAS.md#registro-de-resultados)

El límite de login por dirección usa la dirección de cliente que Spring expone al controlador. Comprobar en el destino que el proxy de confianza sustituye también las cabeceras de dirección del cliente y que Spring distingue clientes detrás del proxy. El contador es local a una instancia. Si se despliegan varias réplicas, aplicar un límite común antes de publicar el servicio. [Diseño de identidad](../analisis-diseno/DISENO.md#d-03-identidad-y-permisos)

Si un proxy termina TLS, configurar el backend para reconocer el esquema y host públicos. En la prueba aislada funcionó `SERVER_FORWARD_HEADERS_STRATEGY=framework` con el proxy reenviando el host público y `X-Forwarded-Proto: https`. En el entorno de destino, restringir el acceso directo al backend y configurar el proxy de confianza para sustituir las cabeceras de reenvío recibidas del cliente. [Prueba integrada](../pruebas/PRUEBAS.md#sec-01--pv-04-y-venta-autenticada)

La sesión Servlet vive en una instancia del backend. Un reinicio requiere volver a iniciar sesión. El perfil prod fuerza la cookie Secure. Verificar en el navegador de destino HTTPS, HttpOnly, Secure, SameSite=Lax y el enrutamiento del mismo origen. Alojamiento y operación con múltiples instancias quedan pendientes. [Perfil de producción](../../../backend/src/main/resources/application-prod.properties) · [Pruebas](../pruebas/PRUEBAS.md)

Antes de documentar comandos de instalación o puesta en marcha, confirmar el destino, la topología y los orígenes de frontend y API, el acceso desde el teléfono y el mecanismo de custodia de credenciales. Para la base, confirmar la instancia y versión de PostgreSQL, el entorno desechable de pruebas y quién gestiona copias de seguridad, restauración y migraciones. Los valores secretos se gestionan fuera de esta documentación.

La validación operativa deberá cubrir dominios y HTTPS según el entorno, configuración de sesión y CORS, ausencia de datos de demostración, comportamiento del POS desde un teléfono y aceptación de los controles de permisos e integridad en aislamiento. En el proxy real, verificar con dos conexiones autorizadas que el backend recibe direcciones distintas. Comprobar desde el teléfono el login, la recuperación de sesión al recargar y el logout sobre HTTPS. Registrar cada resultado en [Pruebas](../pruebas/PRUEBAS.md).

### Aprovisionamiento y cuentas de demostración

- En una base migrada sin administrador activo, inyectar `TORRES_BOOTSTRAP_ADMIN_USERNAME`, `TORRES_BOOTSTRAP_ADMIN_FULL_NAME` y `TORRES_BOOTSTRAP_ADMIN_PASSWORD` en el proceso de aprovisionamiento junto con las variables de PostgreSQL. Ejecutar el JAR una vez con `SPRING_PROFILES_ACTIVE=prod,bootstrap-admin`. La contraseña se guarda con BCrypt y admite hasta 72 bytes. El proceso termina sin abrir el servidor HTTP y falla si encuentra otro administrador activo o el nombre de usuario ya existe. Después, retirar las variables de aprovisionamiento y usar el perfil `prod` para el arranque habitual. [Aprovisionamiento](../../../backend/src/main/java/com/shoestore/inventory/user/infrastructure/adapters/in/cli/BootstrapAdmin.java)
- Usar `demo` con una base desechable. Inyectar `TORRES_DEMO_ADMIN_PASSWORD` y `TORRES_DEMO_CASHIER_PASSWORD` para crear `demo-admin` y `demo-cashier`. Los perfiles `prod`, `test` y `bootstrap-admin` excluyen esa siembra. La configuración principal deja desactivado el SQL detallado. [Inicializador](../../../backend/src/main/java/com/shoestore/inventory/shared/config/DataInitializer.java)
- Antes de publicar con una base existente, confirmar que otro administrador real puede iniciar sesión y desactivar las cuentas de demostración identificadas mediante un procedimiento autorizado que preserve su historial. La cuenta de nombre `admin` tiene protección de desactivación en la API. Coordinar también la rotación de la credencial de PostgreSQL y la actualización de sus consumidores. [Auditoría SEC-02](../../AUDIT_REMEDIATION.md)


### Actualización del flujo de clientes

La corrección DATA-01 no requiere migraciones ni cambios de credenciales. Actualizar API y frontend para habilitar la selección explícita por `customerId`. Las ventas pendientes de clientes anteriores sin ese campo conservan su huella de idempotencia. La columna `customers.total_purchases` permanece intacta; las lecturas de la API calculan pares desde ventas completadas. No conciliarla ni fusionar clientes para instalar esta versión. Si se necesita corregir asociaciones históricas, preparar una conciliación independiente con respaldo y autorización. [Diseño D-09](../analisis-diseno/DISENO.md#d-09-identidad-explícita-de-cliente-y-pares-netos)

### Calendario comercial y fechas históricas

La aplicación fija America/Lima para el historial diario, las fechas nuevas de venta y variante y las ventanas de analítica. No depende de la zona predeterminada de la JVM para esas operaciones. Mantiene timestamp sin zona y el formato de fecha/hora local del contrato HTTP; no convierte datos existentes ni requiere una migración de esquema.

Antes de considerar conciliado el histórico real, confirmar en qué zona se ejecutaron los procesos que crearon sus ventas y variantes y contrastar fechas conocidas con sus registros originales. Los timestamps actuales no guardan esa procedencia. Si hubo procesos en otra zona, preparar una conciliación específica con respaldo y autorización antes de modificar fechas; esta entrega conserva los valores tal como estaban. Las pruebas con JVM Asia/Tokyo y PostgreSQL America/Lima se ejecutaron únicamente en clústeres desechables. [Decisión D-08](../analisis-diseno/DISENO.md#d-08-día-comercial-de-lima-y-fechas-existentes)
