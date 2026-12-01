// Run after npm run build. Uses Edge and a synthetic API; never writes to the working database.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const customers = [
  { id: 12, name: 'Cliente de prueba', phone: '5550101', totalPurchases: 2 },
  { id: 13, name: 'Cliente de prueba', phone: '5550102', totalPurchases: 3 },
];
const sales = [];
const searches = [];
let firstSearchError = true;
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = (body, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (url.pathname.startsWith('/api/')) {
    if (url.pathname === '/api/auth/csrf') return json({ headerName: 'X-CSRF-TOKEN', token: 'fixture' });
    if (url.pathname === '/api/auth/me') return json({ id: 1, fullName: 'Empleado de prueba', username: 'fixture', role: 'CASHIER' });
    if (url.pathname === '/api/products') return json([{
      id: 1, name: 'Calzado de prueba', brandName: 'Marca', categoryName: 'Casual', status: true,
      variants: [{ id: 77, colorId: 1, colorName: 'Negro', size: 40, stock: 10, catalogPrice: 10 }],
    }]);
    if (url.pathname === '/api/customers/search') {
      const query = url.searchParams.get('q');
      searches.push(query);
      if (query === 'error' && firstSearchError) { firstSearchError = false; return json({}, 503); }
      if (query === 'antigua') { await delay(700); return json([{ ...customers[0], name: 'Resultado antiguo' }]); }
      return json(query === 'vacío' ? [] : customers);
    }
    if (url.pathname === '/api/sales' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      sales.push({ key: req.headers['idempotency-key'], body: JSON.parse(body) });
      if (sales.length === 1) return json({ detail: 'Stock insuficiente de prueba.' }, 400);
      if (sales.length === 2) return json({ id: 41 }, 201);
      if (sales.length === 3) return json({}, 503);
      return json({ id: 41, total: 19.98, status: sales.length === 6 ? 'CANCELLED' : 'COMPLETED', paymentType: 'CASH',
        items: [{ id: 1, variantId: 77, quantity: 2, unitPrice: 9.99, subtotal: 19.98 }] }, 201);
    }
    return json({}, 404);
  }
  try {
    const path = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    res.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(await readFile(join(dist, path)));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const profile = await mkdtemp(join(tmpdir(), 'torres-customer-edge-'));
const edge = spawn(process.env.CUSTOMER_BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
let ws;
const deadline = setTimeout(() => { edge.kill(); server.close(); process.exit(2); }, 55000);
async function until(check) {
  for (let i = 0; i < 150; i++) { if (await check().catch(() => false)) return; await delay(50); }
  throw new Error('Timed out: ' + check.toString());
}
try {
  let port;
  await until(async () => { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0]; return port; });
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  const pending = new Map();
  let id = 0;
  ws.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data);
    if (!pending.has(reply.id)) return;
    const { resolve, reject } = pending.get(reply.id);
    pending.delete(reply.id);
    reply.error ? reject(reply.error) : resolve(reply.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true });
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const text = () => evaluate('document.body.innerText');
  const click = label => evaluate("[...document.querySelectorAll('button')].find(x=>x.textContent.includes(" + JSON.stringify(label) + ')).click()');
  const select = (selector, value) => evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const type = (selector, value) => evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const confirmEnabled = () => evaluate("![...document.querySelectorAll('button')].find(x=>x.textContent.includes('Confirmar cobro')).disabled");
  async function checkout() {
    await until(() => evaluate("Boolean(document.querySelector('article button[aria-label^=Talla]'))"));
    await evaluate("document.querySelector('article button[aria-label^=Talla]').click()");
    await until(async () => (await text()).includes('Agregar a la Venta'));
    await click('Agregar a la Venta');
    await until(() => evaluate("Boolean(document.querySelector('[aria-label=\"Resumen de orden flotante\"]'))"));
    await click('COBRAR');
    await until(() => evaluate("Boolean(document.querySelector('#customer-mode'))"));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port });
  await checkout();
  assert.ok(!(await text()).includes('Boleta Electrónica'));
  assert.ok(!(await text()).includes('IGV'));
  assert.ok(!(await text()).includes('WhatsApp'));
  assert.ok(await confirmEnabled());
  await select('#customer-mode', 'existing');
  assert.ok(!(await confirmEnabled()));
  await type('#customer-search', 'vacío');
  await until(async () => (await text()).includes('Sin coincidencias'));
  await type('#customer-search', 'error');
  await until(async () => (await text()).includes('Reintentar búsqueda'));
  await click('Reintentar búsqueda');
  await until(() => evaluate("Boolean(document.querySelector('#customer-id'))"));
  await type('#customer-search', 'antigua');
  await until(async () => searches.includes('antigua'));
  await type('#customer-search', 'actual');
  await until(() => evaluate("Boolean(document.querySelector('#customer-id'))"));
  await delay(750);
  assert.ok(!(await text()).includes('Resultado antiguo'));
  assert.equal(await evaluate("document.querySelectorAll('#customer-id option').length"), 3);
  await select('#customer-id', '13');
  assert.ok(await confirmEnabled());
  await evaluate("document.querySelector('#customer-search').focus()");
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.equal(await evaluate('document.activeElement.id'), 'customer-id');
  for (const width of [390, 320, 768, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await evaluate("document.querySelector('#customer-id').scrollIntoView({block:'end'})");
    await delay(100);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(tmpdir(), 'torres-customer-' + width + '.png'), Buffer.from(shot.data, 'base64'));
  }
  await click('Confirmar cobro');
  await until(async () => (await text()).includes('Stock insuficiente de prueba.'));
  assert.ok(await confirmEnabled());
  assert.ok(!(await evaluate("document.querySelector('#customer-mode').matches(':disabled')")));
  await click('Confirmar cobro');
  await until(async () => (await text()).includes('Reintentar el mismo cobro'));
  assert.ok(await evaluate("document.querySelector('#customer-mode').matches(':disabled')"));
  assert.ok(!(await text()).includes('Compartir resumen'));
  await click('Reintentar el mismo cobro');
  await until(async () => sales.length === 3 && (await text()).includes('Reintentar el mismo cobro'));
  await click('Reintentar el mismo cobro');
  await until(() => evaluate("!document.querySelector('#customer-mode')"));
  assert.equal(sales[0].body.customerId, 13);
  assert.equal(sales[0].body.customerName, undefined);
  assert.notEqual(sales[0].key, sales[1].key);
  assert.deepEqual(sales[1], sales[2]);
  assert.deepEqual(sales[2], sales[3]);
  assert.ok((await text()).includes('Resumen de venta #41'));
  assert.ok((await text()).includes('S/. 19.98'));
  const shared = await evaluate("document.querySelector('a[href^=\"https://wa.me/\"]').href");
  const message = new URL(shared).searchParams.get('text');
  assert.ok(message.includes('Venta registrada'));
  assert.ok(message.includes('19.98'));
  assert.ok(message.includes('2 pares'));
  assert.ok(message.includes('no es un comprobante de pago'));
  for (const width of [320, 390, 768, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await delay(100);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(tmpdir(), 'torres-sale-summary-' + width + '.png'), Buffer.from(shot.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate("document.documentElement.style.fontSize='200%'");
  assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
  const enlarged = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(tmpdir(), 'torres-sale-summary-zoom.png'), Buffer.from(enlarged.data, 'base64'));
  await evaluate("[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Volver a Venta Rápida')).scrollIntoView({block:'end'})");
  await delay(100);
  const enlargedEnd = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(tmpdir(), 'torres-sale-summary-zoom-end.png'), Buffer.from(enlargedEnd.data, 'base64'));
  const finalControl = await evaluate("(()=>{const r=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Volver a Venta Rápida')).getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:innerHeight};})()");
  assert.ok(finalControl.top >= -1 && finalControl.bottom <= finalControl.height + 1, JSON.stringify(finalControl));
  await evaluate("document.documentElement.style.fontSize=''");
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.ok(await evaluate("document.activeElement.textContent.includes('Compartir resumen')"));
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.ok(await evaluate("document.activeElement.textContent.includes('Volver a Venta Rápida')"));
  await click('Volver a Venta Rápida');
  await checkout();
  await select('#customer-mode', 'new');
  assert.ok(!(await confirmEnabled()));
  await type('#customer-name', 'Cliente nuevo de prueba');
  await type('#customer-phone', '5550103');
  assert.ok(await confirmEnabled());
  await click('Confirmar cobro');
  await until(() => evaluate("!document.querySelector('#customer-mode')"));
  assert.equal(sales[4].body.customerName, 'Cliente nuevo de prueba');
  assert.equal(sales[4].body.customerPhone, '5550103');
  assert.equal(sales[4].body.customerId, undefined);
  await click('Volver a Venta Rápida');
  await checkout();
  await click('Confirmar cobro');
  await until(() => evaluate("!document.querySelector('#customer-mode')"));
  assert.equal(sales[5].body.customerName, 'Público General');
  assert.equal(sales[5].body.customerId, undefined);
  assert.ok((await text()).includes('Venta anulada'));
  assert.ok(!(await text()).includes('Venta registrada'));
  assert.ok(new URL(await evaluate("document.querySelector('a[href^=\"https://wa.me/\"]').href")).searchParams.get('text').includes('Venta anulada'));
  await click('Volver a Venta Rápida');
  console.log('PASS: customer identity, rejection, invalid/unknown result, same-key retry, persisted summary and share link, cancellation, keyboard, responsive layout and 200% text.');
} finally {
  clearTimeout(deadline); ws?.close(); edge.kill(); server.closeAllConnections(); server.close();
}
