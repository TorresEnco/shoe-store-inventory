// Invoked by PosBrowserTests against its disposable backend; never use a working environment.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer, request } from 'node:http';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

const backend = new URL(process.argv[2]);
assert.equal(backend.protocol, 'http:');
assert.equal(backend.hostname, '127.0.0.1');
assert.ok(backend.port && /^jdbc:postgresql:\/\/127\.0\.0\.1:[0-9]+\/postgres$/.test(process.env.POS_TEST_JDBC_URL ?? ''));
for (const name of ['POS_ADMIN_USERNAME', 'POS_CASHIER_USERNAME', 'POS_OTHER_USERNAME', 'POS_TEST_PASSWORD', 'POS_TEST_ARTIFACT_DIR']) {
  assert.ok(process.env[name], 'Missing disposable fixture setting: ' + name);
}
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    // Preserve the external Host and Origin, as a same-origin reverse proxy does.
    const upstream = request(new URL(req.url, backend), { method: req.method, headers: req.headers }, response => {
      res.writeHead(response.statusCode, response.headers); response.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(upstream);
    return;
  }
  try {
    const path = resolve(dist, url.pathname === '/' ? 'index.html' : '.' + url.pathname);
    if (!path.startsWith(resolve(dist) + sep)) { res.writeHead(404); res.end(); return; }
    res.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : path.endsWith('.png') ? 'image/png' : 'text/html');
    res.end(await readFile(path));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = new URL('http://127.0.0.1:' + server.address().port);
const profile = await mkdtemp(join(tmpdir(), 'torres-live-pos-edge-'));
const edge = spawn(process.env.POS_BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
let ws;
let captureFailure;
const deadline = setTimeout(() => { edge.kill(); server.closeAllConnections(); server.close(); process.exit(2); }, 90000);
async function until(check) {
  for (let i = 0; i < 160; i++) { if (await check().catch(() => false)) return; await delay(50); }
  throw new Error('Timed out: ' + check.toString());
}
try {
  let port;
  await until(async () => { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0]; return port; });
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  let id = 0;
  const pending = new Map();
  const saleRequests = [];
  const catalogResponses = [];
  let rejectCatalog;
  let rejectYape = false;
  let truncated = false;
  let pageLoads = 0;
  let interceptionError;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
  });
  ws.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data);
    if (reply.method === 'Page.loadEventFired') pageLoads++;
    if (reply.method === 'Network.responseReceived' && reply.params.response.url.endsWith('/catalog')) {
      catalogResponses.push(reply.params.response.status);
    }
    if (reply.method === 'Network.requestWillBeSent' && reply.params.request.url === origin.origin + '/api/sales'
      && reply.params.request.method === 'POST') {
      const { headers, postData } = reply.params.request;
      saleRequests.push({ key: Object.entries(headers).find(([name]) => name.toLowerCase() === 'idempotency-key')?.[1], body: postData });
    }
    if (reply.method === 'Fetch.requestPaused') {
      const { requestId, responseStatusCode, request } = reply.params;
      if (request.url.endsWith('/api/sales') && rejectYape && !responseStatusCode) {
        rejectYape = false;
        const payload = JSON.parse(request.postData);
        payload.items[0].quantity = 0;
        void send('Fetch.continueRequest', { requestId, postData: Buffer.from(JSON.stringify(payload)).toString('base64') })
          .catch(error => { interceptionError = error; });
      } else if (request.url.endsWith('/catalog') && rejectCatalog) {
        // Send invalid content to the real API; its validation and transaction remain in charge.
        const payload = JSON.parse(request.postData);
        if (rejectCatalog === 'price') payload.variants[0].catalogPrice = 0;
        else payload.variants = payload.variants.filter(variant => !variant.id);
        rejectCatalog = undefined;
        void send('Fetch.continueRequest', { requestId, postData: Buffer.from(JSON.stringify(payload)).toString('base64') })
          .catch(error => { interceptionError = error; });
      } else if (responseStatusCode === 201 && !truncated) {
        truncated = true;
        void send('Fetch.fulfillRequest', { requestId, responseCode: 201,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from('{').toString('base64') })
          .then(() => send('Fetch.disable')).catch(error => { interceptionError = error; });
      } else void send('Fetch.continueRequest', { requestId }).catch(error => { interceptionError = error; });
    }
    if (reply.method === 'Page.javascriptDialogOpening') void send('Page.handleJavaScriptDialog', { accept: true });
    if (!pending.has(reply.id)) return;
    const { resolve, reject } = pending.get(reply.id); pending.delete(reply.id);
    reply.error ? reject(reply.error) : resolve(reply.result);
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const text = () => evaluate('document.body.innerText');
  const click = label => evaluate("[...document.querySelectorAll('button')].find(x=>x.textContent.includes(" + JSON.stringify(label) + ')).click()');
  const clickSelector = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const type = (selector, value) => evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const api = path => evaluate(`fetch(${JSON.stringify('/api' + path)}).then(async response=>{const text=await response.text();return {status:response.status,body:text?JSON.parse(text):null};})`);
  const mutate = (path, method, body) => evaluate(`(async()=>{const csrf=await(await fetch('/api/auth/csrf')).json();const response=await fetch(${JSON.stringify('/api' + path)},{method:${JSON.stringify(method)},headers:{[csrf.headerName]:csrf.token,'Content-Type':'application/json'},body:${JSON.stringify(body === undefined ? undefined : JSON.stringify(body))}});return response.status;})()`);
  const screenshot = async name => {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(process.env.POS_TEST_ARTIFACT_DIR, name + '.png'), Buffer.from(shot.data, 'base64'));
  };
  captureFailure = () => screenshot('failure');
  async function login(username) {
    await until(() => evaluate("Boolean(document.querySelector('#username'))"));
    await type('#username', username); await type('#password', process.env.POS_TEST_PASSWORD);
    await click('Iniciar sesión');
    await until(() => evaluate("Boolean(document.querySelector('article button[aria-label^=Talla]'))"));
  }
  async function logout() {
    await clickSelector('[aria-label="Perfil de usuario"]'); await click('Cerrar Sesión');
    await until(() => evaluate("Boolean(document.querySelector('#username'))"));
  }
  async function reload() {
    const previous = pageLoads;
    await send('Page.reload');
    await until(async () => pageLoads > previous);
    await until(() => evaluate("Boolean(document.querySelector('article button[aria-label^=Talla]'))"));
  }
  async function stock(color, size, amount) {
    await evaluate(`[...document.querySelectorAll('article[aria-label^="Calzado de prueba integrada"] button')].find(button=>button.textContent.trim()===${JSON.stringify(color)}).click()`);
    await until(() => evaluate(`Boolean(document.querySelector('article button[aria-label^="Talla ${size}, ${amount} en stock"]'))`));
  }
  async function openCatalogEdit(name) {
    await clickSelector('[aria-label="Inventario"]');
    await type('[placeholder="Buscar calzado por modelo o marca..."]', name);
    await until(() => evaluate(`[...document.querySelectorAll('button')].some(button=>button.textContent.includes(${JSON.stringify(name)}))`));
    await click(name); await click('Editar Calzado / Precios');
    await until(() => evaluate("Boolean(document.querySelector('#model-name'))"));
    assert.equal(await evaluate("document.querySelector('#model-name').value"), name);
  }
  await send('Page.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: origin.origin });
  await login(process.env.POS_CASHIER_USERNAME);
  assert.equal((await api('/users')).status, 403);
  await clickSelector('[aria-label="Perfil de usuario"]');
  assert.ok(!(await text()).includes('Gestionar Empleados'));
  assert.ok(!(await text()).includes('Directorio de Clientes'));
  await clickSelector('[aria-label="Perfil de usuario"]');
  assert.equal(await mutate('/products/catalog', 'POST', {}), 403);
  assert.equal(await mutate('/products/1/catalog', 'PUT', {}), 403);
  await clickSelector('[aria-label="Inventario"]');
  assert.ok(!(await text()).includes('Nuevo Calzado'));
  assert.ok(!(await text()).includes('Editar Calzado / Precios'));
  await clickSelector('[aria-label="Venta Rápida"]');
  for (const [color, quantity, price] of [['Negro', '2', '9.50'], ['Marrón', '1', '11.75']]) {
    await click(color); await clickSelector('article button[aria-label^="Talla 40,"]');
    await until(() => evaluate("Boolean(document.querySelector('#drawer-unit-price'))"));
    await type('[aria-label="Cantidad de pares"]', quantity); await type('#drawer-unit-price', price);
    await click('Agregar a la Venta');
    await until(() => evaluate("!document.querySelector('#drawer-unit-price')"));
  }
  await click('COBRAR');
  await until(async () => (await text()).includes('Confirmar cobro en efectivo (S/. 30.75)'));
  await send('Fetch.enable', { patterns: [{ urlPattern: origin.origin + '/api/sales', requestStage: 'Response' }] });
  await click('Confirmar cobro');
  await until(async () => (await text()).includes('Reintentar el mismo cobro'));
  assert.equal(interceptionError, undefined);
  assert.equal(truncated, true);
  assert.ok(await evaluate("document.querySelector('#customer-mode').matches(':disabled')"));
  const beforeRetry = (await api('/sales/today')).body;
  assert.equal(beforeRetry.length, 1);
  assert.equal(beforeRetry[0].total, 30.75);
  const saleId = beforeRetry[0].id;
  const quantities = (await api('/products')).body[0].variants;
  assert.deepEqual(quantities.map(variant => [variant.id, variant.stock]).sort((a, b) => a[0] - b[0]), [[77, 3], [78, 3], [79, 3]]);
  await click('Reintentar el mismo cobro');
  await until(async () => (await text()).includes('Resumen de venta #' + saleId));
  assert.equal(saleRequests.length, 2); assert.ok(saleRequests[0].key);
  assert.deepEqual(saleRequests[0], saleRequests[1]);
  assert.ok((await text()).includes('S/. 30.75'));
  await screenshot('confirmed-sale'); await click('Volver a Venta Rápida');
  await reload(); await stock('Negro', 40, 3); await stock('Marrón', 40, 3);
  await clickSelector('[aria-label="Ver historial de ventas y caja"]');
  await until(async () => (await text()).includes('30.75'));
  assert.ok(!(await text()).includes('Anular Venta'));
  assert.equal(await mutate('/sales/' + saleId + '/cancel', 'PATCH'), 403);
  await clickSelector('[aria-label="Cerrar historial"]'); await logout();
  await login(process.env.POS_OTHER_USERNAME);
  assert.deepEqual((await api('/sales/today')).body, []);
  assert.equal((await api('/sales/' + saleId)).status, 404);
  await clickSelector('[aria-label="Ver historial de ventas y caja"]');
  await until(() => evaluate("Boolean(document.querySelector('[aria-label=\"Cerrar historial\"]'))"));
  assert.ok(!(await text()).includes('30.75'));
  await clickSelector('[aria-label="Cerrar historial"]'); await logout();
  await login(process.env.POS_ADMIN_USERNAME);
  await clickSelector('[aria-label="Perfil de usuario"]');
  await click('Directorio de Clientes');
  await until(async () => (await text()).includes('Aún no hay clientes registrados.'));
  await clickSelector('[aria-label="Cerrar directorio"]');
  await clickSelector('[aria-label="Perfil de usuario"]');
  await click('Gestionar Empleados');
  await until(async () => (await text()).includes('Registrar Nuevo Empleado'));
  await type('[placeholder="Nombre Completo"]', 'Empleado QA integración');
  await type('[placeholder="Usuario"]', 'qa-merge-employee');
  await type('[aria-label="Contraseña"]', 'clave-corta');
  await click('+ Registrar Empleado');
  await until(async () => (await text()).includes('La contraseña debe tener al menos 15 caracteres.'));
  await type('[aria-label="Contraseña"]', process.env.POS_TEST_PASSWORD);
  await click('+ Registrar Empleado');
  await until(async () => (await text()).includes('@qa-merge-employee'));
  const employee = (await api('/users')).body.find(user => user.username === 'qa-merge-employee');
  assert.equal(employee.role, 'CASHIER');
  assert.equal(employee.active, true);
  await evaluate("[...document.querySelectorAll('p')].find(item => item.textContent === '@qa-merge-employee').parentElement.parentElement.querySelector('button').click()");
  await click('Sí, desactivar');
  await until(async () => (await api('/users')).body.find(user => user.id === employee.id).active === false);
  await clickSelector('[aria-label="Cerrar modal"]');
  await clickSelector('[aria-label="Ver historial de ventas y caja"]');
  await until(async () => (await text()).includes('Anular Venta'));
  await click('Anular Venta');
  await until(async () => (await text()).includes('Anulada'));
  await screenshot('cancelled-sale'); await clickSelector('[aria-label="Cerrar historial"]');
  assert.equal(await mutate('/sales/' + saleId + '/cancel', 'PATCH'), 409);
  await reload(); await stock('Negro', 40, 5); await stock('Marrón', 40, 4);
  await clickSelector('[aria-label="Inventario"]');
  await until(() => evaluate("Boolean(document.querySelector('[aria-label=\"Cantidad ingresada para talla 40\"]'))"));
  await click('Negro');
  await type('[aria-label="Cantidad ingresada para talla 40"]', '6');
  await type('[aria-label="Cantidad ingresada para talla 41"]', '2');
  assert.ok(await evaluate("![...document.querySelectorAll('button')].find(button=>button.textContent.includes('Guardar Cambios')).disabled"));
  await click('Guardar Cambios');
  await until(async () => (await text()).includes('Ajustes registrados.'));
  await screenshot('compensated-adjustment');
  await reload(); await stock('Negro', 40, 6); await stock('Negro', 41, 2); await stock('Marrón', 40, 4);
  assert.equal((await api('/sales/today')).body.length, 1);
  assert.equal((await api('/sales/' + saleId)).body.status, 'CANCELLED');

  catalogResponses.length = 0;
  await clickSelector('[aria-label="Inventario"]');
  await click('Nuevo Calzado');
  await until(() => evaluate("Boolean(document.querySelector('#model-name'))"));
  await type('#model-name', 'Modelo QA catálogo');
  await type('#model-subtitle', 'Alta integrada');
  await type('#model-price', '45.25');
  await click('Guardar Calzado');
  await until(() => evaluate("Boolean(document.querySelector('dialog [role=alert]'))"));
  assert.equal((await api('/products')).body.length, 1);
  await evaluate("[...document.querySelectorAll('dialog button')].find(button=>button.textContent.trim()==='38').click()");
  await type('[aria-label="Stock talla 38"]', '3');
  await send('Fetch.enable', { patterns: [{ urlPattern: origin.origin + '/api/products/*catalog', requestStage: 'Request' }] });
  rejectCatalog = 'price';
  await click('Guardar Calzado');
  await until(async () => catalogResponses.length === 1);
  await until(() => evaluate("Boolean(document.querySelector('dialog [role=alert]'))"));
  assert.equal(catalogResponses[0], 400);
  assert.ok((await text()).includes('Revisa los datos del catálogo'));
  assert.equal((await api('/products')).body.length, 1);
  assert.equal(await evaluate("document.querySelector('#model-name').value"), 'Modelo QA catálogo');
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Stock talla 38\"]').value"), '3');
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Precio talla 38\"]').value"), '45.25');
  await screenshot('catalog-create-rejected');
  await click('Guardar Calzado');
  await until(() => evaluate("!document.querySelector('#model-name')"));
  const createdProduct = (await api('/products')).body.find(product => product.name === 'Modelo QA catálogo');
  assert.ok(createdProduct?.id);
  assert.equal(createdProduct.description, 'Alta integrada');
  assert.equal(createdProduct.variants.length, 1);
  const originalVariant = createdProduct.variants[0];
  assert.equal(originalVariant.stock, 3); assert.equal(originalVariant.catalogPrice, 45.25);
  await reload(); await openCatalogEdit(createdProduct.name);
  assert.equal(await evaluate("document.querySelector('#model-subtitle').value"), 'Alta integrada');
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Stock talla 38\"]').value"), '3');
  assert.ok(await evaluate("document.querySelector('[aria-label=\"Stock talla 38\"]').matches(':disabled')"));
  await evaluate("[...document.querySelectorAll('dialog button')].find(button=>button.textContent.trim()==='38').click()");
  assert.ok(await evaluate("Boolean(document.querySelector('[aria-label=\"Stock talla 38\"]'))"));
  // A second writer adjusts stock while the editor still holds its earlier snapshot.
  assert.equal(await mutate('/products/variants/' + originalVariant.id + '/stock', 'PATCH', { delta: -1 }), 200);
  await type('#model-name', 'Modelo QA catálogo editado');
  await type('#model-subtitle', 'Edición integrada');
  await type('[aria-label="Precio talla 38"]', '55.50');
  await type('[placeholder="Nuevo color (ej. Miel, Negro)"]', 'Negro'); await click('+ Agregar Color');
  await clickSelector('[aria-label="Eliminar color Marrón Caramelo"]');
  await until(async () => (await text()).includes('Conserva los colores registrados'));
  await type('[aria-label="Stock talla 38"]', '4');
  await type('[aria-label="Precio talla 38"]', '60.25');
  await evaluate("[...document.querySelectorAll('dialog button')].find(button=>button.textContent.trim()==='39').click()");
  await type('[aria-label="Stock talla 39"]', '1');
  await type('[aria-label="Precio talla 39"]', '65.75');
  rejectCatalog = 'omit-existing';
  await click('Guardar Calzado');
  await until(async () => catalogResponses.length === 3);
  await until(() => evaluate("Boolean(document.querySelector('dialog [role=alert]'))"));
  const rejectedProduct = (await api('/products/' + createdProduct.id)).body;
  assert.equal(rejectedProduct.name, createdProduct.name);
  assert.equal(rejectedProduct.description, createdProduct.description);
  assert.deepEqual(rejectedProduct.variants, [{ ...originalVariant, stock: 2 }]);
  assert.equal(await evaluate("document.querySelector('#model-name').value"), 'Modelo QA catálogo editado');
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Precio talla 39\"]').value"), '65.75');
  await screenshot('catalog-edit-rejected');
  await click('Guardar Calzado');
  await until(() => evaluate("!document.querySelector('#model-name')"));
  const editedProduct = (await api('/products/' + createdProduct.id)).body;
  assert.equal(editedProduct.name, 'Modelo QA catálogo editado');
  assert.equal(editedProduct.description, 'Edición integrada');
  assert.equal(editedProduct.variants.length, 3);
  assert.deepEqual(editedProduct.variants.find(variant => variant.id === originalVariant.id),
    { ...originalVariant, stock: 2, catalogPrice: 55.50 });
  assert.deepEqual(editedProduct.variants.filter(variant => variant.id !== originalVariant.id)
    .map(variant => [variant.colorName, variant.size, variant.stock, variant.catalogPrice]).sort((a, b) => a[1] - b[1]),
  [['Negro', 38, 4, 60.25], ['Negro', 39, 1, 65.75]]);
  assert.deepEqual(catalogResponses, [400, 201, 400, 200]);
  assert.equal(interceptionError, undefined);
  await send('Fetch.disable');
  await reload(); await openCatalogEdit(editedProduct.name);
  await evaluate("[...document.querySelectorAll('dialog [role=tab]')].find(tab=>tab.textContent.includes('Marrón Caramelo')).click()");
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Stock talla 38\"]').value"), '2');
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Precio talla 38\"]').value"), '55.5');
  await screenshot('catalog-edited-reloaded');
  await clickSelector('[aria-label="Cerrar modal"]');

  await clickSelector('[aria-label="Venta Rápida"]');
  await evaluate("[...document.querySelectorAll('article[aria-label^=\"Calzado de prueba integrada\"] button')].find(button=>button.textContent.trim()==='Negro').click()");
  await until(() => evaluate("[...document.querySelectorAll('article[aria-label^=\"Calzado de prueba integrada\"] button')].some(button=>button.textContent.trim()==='Negro' && button.getAttribute('aria-pressed')==='true')"));
  await clickSelector('article[aria-label^="Calzado de prueba integrada"] button[aria-label^="Talla 40,"]');
  await until(() => evaluate("Boolean(document.querySelector('#drawer-unit-price'))"));
  await click('Agregar a la Venta');
  await until(() => evaluate("!document.querySelector('#drawer-unit-price')"));
  await click('COBRAR');
  await until(() => evaluate("Boolean(document.querySelector('input[value=CASH]'))"));
  assert.ok(await evaluate("document.querySelector('input[value=CASH]').checked"));
  const finishDisabled = () => evaluate("[...document.querySelectorAll('dialog button')].find(button=>button.textContent.includes('Confirmar cobro')).disabled");
  const qrPattern = { urlPattern: origin.origin + '/payments/yape-estilo-torres.png', requestStage: 'Request' };
  await send('Network.setBlockedURLs', { urls: [qrPattern.urlPattern] });
  await clickSelector('input[value=YAPE_PLIN]');
  await until(async () => (await text()).includes('No se pudo cargar el QR'));
  assert.ok(await finishDisabled());
  assert.ok(await evaluate("document.querySelector('#yape-received').matches(':disabled')"));
  assert.equal(saleRequests.length, 2);
  await send('Network.setBlockedURLs', { urls: [] });
  await clickSelector('input[value=CASH]'); await clickSelector('input[value=YAPE_PLIN]');
  await until(() => evaluate("document.querySelector('#yape-received') && !document.querySelector('#yape-received').matches(':disabled')"));
  assert.ok(await finishDisabled());
  await click('Confirmar cobro');
  assert.equal(saleRequests.length, 2);
  assert.ok(await evaluate("document.querySelector('img[alt^=\"QR de Yape\"]').naturalWidth > 0"));
  await evaluate("document.querySelector('img[alt^=\"QR de Yape\"]').scrollIntoView({block:'start'})");
  await screenshot('yape-qr');
  await evaluate("document.querySelector('#yape-received').focus()");
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  assert.ok(!(await finishDisabled()));
  await clickSelector('input[value=CASH]'); await clickSelector('input[value=YAPE_PLIN]');
  await until(() => evaluate("!document.querySelector('#yape-received').matches(':disabled')"));
  assert.ok(await finishDisabled());
  await clickSelector('#yape-received');
  await clickSelector('dialog [aria-label="Volver"]');
  await click('COBRAR');
  await until(() => evaluate("Boolean(document.querySelector('input[value=CASH]'))"));
  assert.ok(await evaluate("document.querySelector('input[value=CASH]').checked"));
  await clickSelector('input[value=YAPE_PLIN]');
  await until(() => evaluate("!document.querySelector('#yape-received').matches(':disabled')"));
  assert.ok(await finishDisabled());
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate("document.documentElement.style.fontSize='200%'");
  assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth && document.querySelector('dialog').scrollWidth <= innerWidth"));
  assert.ok(await evaluate("[...document.querySelectorAll('dialog fieldset')].every(element=>element.scrollWidth <= element.clientWidth)"));
  await evaluate("document.querySelector('section[aria-label=\"Método de pago\"]').scrollIntoView({block:'start'})");
  await screenshot('yape-narrow');
  await evaluate("document.documentElement.style.fontSize=''");
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await clickSelector('#yape-received');
  await until(async () => !(await finishDisabled()));
  await evaluate("document.querySelector('dialog [aria-label=Volver]').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  assert.ok(await evaluate("document.activeElement.textContent.includes('Confirmar cobro')"));
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"), 'Volver');
  // A confirmed rejection keeps the form; a committed response loss reuses only its new key.
  rejectYape = true; truncated = false;
  await send('Fetch.enable', { patterns: [
    { urlPattern: origin.origin + '/api/sales', requestStage: 'Request' },
    { urlPattern: origin.origin + '/api/sales', requestStage: 'Response' },
  ] });
  await click('Confirmar cobro');
  await until(() => evaluate("Boolean(document.querySelector('dialog [role=alert]'))"));
  assert.equal((await api('/sales/today')).body.length, 1);
  assert.ok(await evaluate("document.querySelector('input[value=YAPE_PLIN]').checked && document.querySelector('#yape-received').checked"));
  await click('Confirmar cobro');
  await until(async () => (await text()).includes('Reintentar el mismo cobro'));
  assert.ok(await evaluate("document.querySelector('input[value=CASH]').matches(':disabled') && document.querySelector('#yape-received').matches(':disabled')"));
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  assert.ok(await evaluate("Boolean(document.querySelector('dialog[open][aria-label=\"Cobro y pago\"]'))"));
  const yapeSale = (await api('/sales/today')).body.find(sale => sale.paymentType === 'YAPE_PLIN');
  assert.equal(yapeSale.total, 10);
  assert.equal((await api('/products/1')).body.variants.find(variant => variant.id === 77).stock, 5);
  await click('Reintentar el mismo cobro');
  await until(async () => (await text()).includes('Resumen de venta #' + yapeSale.id));
  assert.equal(saleRequests.length, 5);
  assert.notEqual(saleRequests[2].key, saleRequests[3].key);
  assert.deepEqual(saleRequests[3], saleRequests[4]);
  assert.equal(JSON.parse(saleRequests[3].body).paymentType, 'YAPE_PLIN');
  assert.equal(interceptionError, undefined);
  await screenshot('yape-confirmed'); await click('Volver a Venta Rápida');
  await reload(); await stock('Negro', 40, 5);
  assert.equal((await api('/sales/' + yapeSale.id)).body.paymentType, 'YAPE_PLIN');
  assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
  await logout();
  console.log('PASS: real login/CSRF, sale retry, role scope, cancellation, adjustment and catalog persistence; Yape QR load failure, manual receipt, keyboard, rejected sale, same-key retry, persisted payment and stock after reload.');
} catch (error) {
  await captureFailure?.().catch(() => {});
  throw error;
} finally {
  clearTimeout(deadline); ws?.close();
  const stopped = new Promise(resolve => edge.once('exit', resolve));
  edge.kill(); server.closeAllConnections(); server.close();
  await Promise.race([stopped, delay(3000)]);
  const resolvedProfile = resolve(profile);
  assert.ok(resolvedProfile.startsWith(resolve(tmpdir()) + sep) && basename(resolvedProfile).startsWith('torres-live-pos-edge-'));
  await rm(resolvedProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
