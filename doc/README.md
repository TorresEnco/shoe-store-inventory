# Documentación de Comercial Torres

Este directorio reúne la documentación mantenida del proyecto. El código y las pruebas son la evidencia del comportamiento; los resultados de sesiones anteriores no equivalen a una nueva verificación.

## Por dónde empezar

| Necesidad | Fuente |
| --- | --- |
| Retomar el trabajo, conocer pendientes y próximo paso | [Continuación en local](AUDIT_REMEDIATION.md#continuación-en-local) |
| Consultar alcance, pasos completados y cierres pendientes | [Plan maestro](PLAN.md) |
| Consultar estado técnico y remediaciones | [Auditoría y backlog](AUDIT_REMEDIATION.md) |
| Elegir skills y herramientas | [Guía y evaluación de skills](SKILLS.md) |
| Ejecutar frontend y consultar sus comandos | [Desarrollo frontend](desarrollo/FRONTEND.md) |
| Preparar entorno, arrancar y ejecutar pruebas aisladas | [Despliegue](rup/despliegue/DESPLIEGUE.md) |
| Consultar requisitos y criterios de aceptación | [Requisitos](rup/requisitos/REQUISITOS.md) |
| Entender arquitectura y decisiones | [Análisis y diseño](rup/analisis-diseno/DISENO.md) |
| Localizar módulos y trazabilidad | [Implementación](rup/implementacion/IMPLEMENTACION.md) |
| Consultar verificaciones ejecutadas y sus límites | [Pruebas](rup/pruebas/PRUEBAS.md) |
| Entender la organización académica por disciplinas | [Adaptación de RUP](rup/README.md) |

## Reglas y ubicaciones especiales

Los [AGENTS.md generales](../AGENTS.md), de [backend](../backend/AGENTS.md) y de [frontend](../frontend/AGENTS.md) permanecen junto al código para que los agentes descubran las instrucciones y apliquen su alcance. Son la fuente de reglas; no se duplican aquí.

Las skills instaladas pertenecen al entorno de cada colaborador. [SKILLS.md](SKILLS.md) documenta su uso y las propuestas del proyecto, sin copiar instalaciones personales. Los archivos de configuración, migraciones y pruebas ejecutables permanecen en sus módulos. Los documentos privados de acceso local siguen excluidos de Git y fuera de esta carpeta.

## Mantenimiento

Guarda la nueva documentación del proyecto en `doc/` y enlázala desde este índice. Actualiza la fuente correspondiente en lugar de copiar contenido entre planes, backlog y disciplinas. El plan conserva el alcance original y sus casillas reflejan los pasos completados con evidencia, según la [regla del README raíz](../README.md). Registra el estado técnico detallado y el relevo de sesiones en la auditoría. Al mover un documento, corrige también sus enlaces al código y las referencias que lo señalan.
