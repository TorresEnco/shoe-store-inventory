# 📋 MASTER PROJECT PLAN: COMERCIAL TORRES

> Plan de alcance y seguimiento, actualizado el 4 de diciembre de 2026 contra el código y la evidencia registrada. `[x]` indica que el alcance del paso está implementado y tiene evidencia de verificación; `[ ]` indica trabajo pendiente. Completar los pasos de desarrollo no acredita la preparación para producción: los cierres pendientes figuran en la sección 5. Consulta el [backlog técnico](AUDIT_REMEDIATION.md), los [requisitos vigentes](rup/requisitos/REQUISITOS.md) y la [evidencia de pruebas](rup/pruebas/PRUEBAS.md). Para navegar por toda la documentación, usa el [índice](README.md).

## 1. Business & Domain Overview
- **Store Name:** "Comercial Torres" (Peruvian retail shoe store).
- **Core Operations:**
  1. Fast Mobile Point-of-Sale (POS) with editable negotiated prices and cash/Yape payments.
  2. Inventory Restock & Manual Adjustment when physical shoe boxes arrive.
  3. Pareto (ABC) Inventory Rotation Analysis for the store owner.
  4. New Product & Size Run Catalog Registration.
- **Currency:** Peruvian Soles (`S/.`).
- **Language Policy:**
  - User Interface (labels, alerts, buttons): 100% Spanish.
  - Code (Java, TypeScript, DB columns, commits): 100% English.

---

## 2. Technical Stack
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4.
  - Custom Palette:
    - Leather Brown: `#5C3D28` (`bg-leather`, `text-leather`)
    - Dark Leather: `#3E2718` (`bg-leather-dark`)
    - Warm Cream Background: `#FAF8F5` (`bg-cream`)
    - Amber Accent: `#D97706` (`text-amber-accent`)
- **Backend:** Java 25, Spring Boot 4.1.1, Maven, PostgreSQL.
  - Pattern: Hexagonal Architecture (Modular Monolith: `product`, `sale`, `analytics`, `user`).

---

## 3. Database Schema Contract (PostgreSQL)

### Catalogs & Inventory
- `Category` (id, description)
- `Brand` (id, name)
- `Color` (id, name)
- `Product` (id, category_id, brand_id, name, description, status, created_at)
  - *Note:* `created_at` (TIMESTAMP DEFAULT NOW()) is MANDATORY to differentiate brand-new arrivals from real dead stock.
- `ProductVariant` (id, product_id, color_id, size, catalog_price, stock, created_at)

### Customers & Authentication
- `Customer` (id, name, phone)
  - *Note:* Optional in sales. If blank, defaults to "Público General".
- `User` (id, full_name, username, password_hash, role)
  - `role`: 'ADMIN' | 'CASHIER'
  - `full_name`: Display name on POS and tickets.

### Sales & Details
- `Sale` (id, user_id, customer_id [nullable], date, total, payment_type)
  - `payment_type`: 'CASH' | 'YAPE_PLIN' (Card payments removed per owner request).
- `SaleItem` (id, sale_id, variant_id, unit_price, quantity, subtotal)
  - *Note:* `unit_price` is the actual sold price (allows negotiated retail discounts).

---

## 4. Development Checklist

### Phase 1: Frontend UI Prototype (React + Vite)
- [x] Step 1: Layout Shell & Navigation (`BottomNavBar.tsx`, `Header.tsx`)
- [x] Step 2: POS Shoe Catalog & Category Filtering (`ShoeCard.tsx`, `PosView.tsx`)
- [x] Step 3: Quantity Drawer with Editable Negotiated Price (`QuantityDrawer.tsx`)
- [x] Step 4: Floating Cart Bar & Checkout Modal with Yape/Plin QR (`CheckoutModal.tsx`)
  - QR de muestra y cobro en efectivo verificados. La activación de Yape corresponde al paso 17.
- [x] Step 5: Ajuste de Existencias View (`InventoryView.tsx`)
  - Model & Color selector.
  - Delta indicators (`+2 nuevos pares`, `vuelve a stock`, `sin variación`).
  - Reception summary sanity check before saving.
- [x] Step 6: Rotación y Análisis ABC Pareto View (`MetricsView.tsx`)
  - Class A (80% revenue), Class B (15%), Class C (5% dead stock).
  - Velocity run rate (`pares/día`).
  - Liquidation opportunities (evaluating items > 45 days old using `created_at`).
- [x] Step 7: Alta y Edición de Calzado (`ProductFormModal.tsx`)
  - Reusable modal for creating new shoes AND editing prices, names, and colors.
- [x] Step 8: Minimalist Login View (`LoginView.tsx`)
  - 2 inputs: Usuario and Contraseña.

Evidencia de los pasos 1–8: [trazabilidad de interfaz y flujos](rup/implementacion/IMPLEMENTACION.md), [catálogo](rup/pruebas/PRUEBAS.md#pos-01--persistencia-del-catálogo), [analítica](rup/pruebas/PRUEBAS.md#ana-01-y-ana-02--analítica-real) y [caja integrada con login y ajustes](rup/pruebas/PRUEBAS.md#qa-01--recorrido-integrado-de-caja). Las comprobaciones de dispositivo y accesibilidad pendientes se conservan en el paso 18.

### Phase 2: Backend Core (Spring Boot + Hexagonal)
- [x] Step 9: PostgreSQL setup & external connection configuration.
- [x] Step 10: `product` Hexagonal Module (Domain Models, Ports, JPA Entities, Mappers).
- [x] Step 11: `sale` Hexagonal Module (Atomic sale transaction & stock decrement).
- [x] Step 12: `analytics` Hexagonal Module (Pareto ABC queries & rotation metrics).
- [x] Step 13: `user` Hexagonal Module (Authentication, server session, CSRF & role/resource authorization).
  - La sesión Servlet sustituyó al JWT previsto originalmente por la [decisión acordada D-03](rup/analisis-diseno/DISENO.md#d-03-identidad-y-permisos).

Evidencia de los pasos 9–13: [configuración y aprovisionamiento](rup/pruebas/PRUEBAS.md#sec-02--configuración-y-aprovisionamiento), [esquema versionado](rup/pruebas/PRUEBAS.md#db-01--esquema-versionado), [concurrencia de stock](rup/pruebas/PRUEBAS.md#tx-01--pv-06-y-concurrencia-de-stock), catálogo, analítica y recorrido integrado enlazados arriba. La validación del destino sigue pendiente en los pasos 19 y 22.

### Phase 3: Integration
- [x] Step 14: Connect React frontend fetch services to Spring Boot REST endpoints.
- [x] Step 15: End-to-end testing of real sale flow and stock updates.

Evidencia: [integración observada](rup/implementacion/IMPLEMENTACION.md#integración-observada) y [recorrido real de caja](rup/pruebas/PRUEBAS.md#qa-01--recorrido-integrado-de-caja), que cubre venta, reintento sin duplicados, historial por empleado, anulación única y ajuste con recarga. La [ampliación de catálogo del paso 16](rup/pruebas/PRUEBAS.md#qa-01--recorrido-integrado-de-catálogo) también está verificada; las comprobaciones de dispositivo y destino mantienen sus pasos abiertos.

## 5. Cierres pendientes

Estos pasos recogen los pendientes ya identificados en el backlog. Las casillas se marcan al completar su alcance y registrar la evidencia; no basta con implementar una parte ni con omitir una prueba por falta de entorno.

- [x] Step 16: Ampliar el recorrido automatizado integrado al alta y edición de catálogo, con recarga, preservación de variantes y stock, y fallos de escritura adicionales. [Evidencia QA-01 y POS-01](rup/pruebas/PRUEBAS.md#qa-01--recorrido-integrado-de-catálogo).
- [x] Step 17: Habilitar Yape como único medio por QR, con el QR del comercio comprobado por el responsable y confirmación manual de recepción. El recorrido integrado verificó bloqueo, rechazo y reintento sin duplicados. [POS-02](AUDIT_REMEDIATION.md#pos-02--high--verified--p5b--media) · [Evidencia](rup/pruebas/PRUEBAS.md#pos-02--yape-con-confirmación-manual).
- [ ] Step 18: Comprobar el flujo en teléfono físico y con lector de pantalla, incluidos diálogos, teclado, sesión y recarga. [UX-01](AUDIT_REMEDIATION.md#ux-01--medium--fixed--p6--baja) y [SEC-01](AUDIT_REMEDIATION.md#sec-01--critical--in_progress--p1--media).
- [ ] Step 19: Confirmar acceso del administrador operativo y coordinar la desactivación autorizada de cuentas de demostración y la rotación de credenciales PostgreSQL en el destino. [SEC-02](AUDIT_REMEDIATION.md#sec-02--high--fixed--p5a--media).
- [ ] Step 20: Confirmar la zona horaria de origen de los timestamps históricos y documentar el resultado; cualquier conciliación necesaria requiere respaldo y autorización. [HIST-01](AUDIT_REMEDIATION.md#hist-01--medium--fixed--p7a--baja).
- [ ] Step 21: Acordar volumen operativo y presupuesto de respuesta HTTP, medir con ese alcance y decidir si hacen falta paginación u otros ajustes. [PERF-01](AUDIT_REMEDIATION.md#perf-01--medium--fixed--p7b--media).
- [ ] Step 22: Validar empaquetado y operación en el destino con HTTPS, frontend y API del mismo origen, proxy y controles de sesión. Registrar las comprobaciones antes de publicar. [Despliegue](rup/despliegue/DESPLIEGUE.md).
