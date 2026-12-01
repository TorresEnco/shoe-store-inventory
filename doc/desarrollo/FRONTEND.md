# Desarrollo frontend

El código vive en [frontend/](../../frontend/). Usa React 19, TypeScript 6, Vite y Tailwind CSS v4. Los scripts y dependencias vigentes se consultan en [package.json](../../frontend/package.json); las reglas están en [frontend/AGENTS.md](../../frontend/AGENTS.md).

## Ejecución y verificación

Desde `frontend/`, con las dependencias instaladas:

| Comando | Propósito |
| --- | --- |
| `npm run dev` | Servidor de desarrollo en `http://localhost:5173`. |
| `npm run build` | Comprobación TypeScript con `tsc -b` y bundle de producción en `frontend/dist/`. |
| `npm run lint` | Análisis ESLint. |
| `npm run preview` | Previsualización local del bundle construido. |
| `node node_modules/typescript/bin/tsc -b --force` | Comprobación de tipos por separado. |

La [configuración de Vite](../../frontend/vite.config.ts) reenvía `/api` al backend local en `http://localhost:8080` durante desarrollo. El arranque completo, configuración de PostgreSQL y condiciones de despliegue se mantienen en [Despliegue](../rup/despliegue/DESPLIEGUE.md#arranque-local-en-windows).

## Organización y pruebas

Las pantallas están en `frontend/src/views/`, los componentes en `frontend/src/components/` y los contratos HTTP y mapeos en `frontend/src/services/`. El [mapa de implementación](../rup/implementacion/IMPLEMENTACION.md) describe los módulos y la trazabilidad.

`package.json` todavía no define un script general de pruebas frontend. Hay comprobaciones HTTP con Node y un recorrido integrado con backend real: consulta el [procedimiento de caja](../rup/despliegue/DESPLIEGUE.md#recorrido-integrado-de-caja) y el [registro de resultados](../rup/pruebas/PRUEBAS.md). Esta guía sustituye al README genérico de la plantilla Vite; sus comandos se contrastaron con la configuración, sin volver a ejecutar build o lint en la reorganización documental.
