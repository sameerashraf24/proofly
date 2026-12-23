// Smoke test: boots server on a temp data file, checks REST + MCP + QR.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const PORT = 3219, base = `http://localhost:${PORT}`;
fs.rmSync('/tmp/proofly-test.json', { force: true });
const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT, DATA_FILE: '/tmp/proofly-test.json' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0; const check = (name, ok) => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + name); if (!ok) fails++; };
try {
  await wait(1500);
  const health = await (await fetch(base + '/api/health')).json();
  check('health + no AI inside', health.ok && health.ai_inside === false);
  const created = await (await fetch(base + '/api/repairs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customer_name: 'Smoke', device: 'Phone', issue: 'Cracked', repair_done: 'Display replaced', cost_inr: 1000, warranty_days: 90 }) })).json();
  check('REST create', !!created.id && created.public_url.includes(created.id));
  const mcp = async (body) => (await (await fetch(base + '/mcp', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' }, body: JSON.stringify(body) })).text());
  check('MCP initialize', (await mcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } } })).includes('proofly'));
  const tools = await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  check('MCP tools/list (3 primary + aliases)', ['create_service_record', 'list_service_records', 'update_service_record', 'create_repair_record', 'list_repairs', 'update_warranty_status'].every(t => tools.includes(t)));
  const call = await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_service_record',
    arguments: { customer_name: 'MCP User', device: 'TV', issue: 'No picture', repair_done: 'Backlight replaced', warranty_days: 180 } } });
  check('MCP create_service_record', call.includes('public_url'));
  const mcpId = (call.match(/PRF-[A-Z0-9]+/) || [])[0];
  const listCall = await mcp({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_service_records', arguments: { query: 'MCP User' } } });
  check('MCP list_service_records search', listCall.includes(mcpId));
  const updCall = await mcp({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'update_service_record', arguments: { id: mcpId, cost_inr: 3500, status: 'claimed' } } });
  check('MCP update_service_record', updCall.includes('3500') && updCall.includes('claimed'));
  const stats = await (await fetch(base + '/api/stats')).json();
  check('REST stats', stats.total >= 2 && stats.claimed >= 1);
  const search = await (await fetch(base + '/api/repairs?q=smoke')).json();
  check('REST search', search.length === 1 && search[0].customer_name === 'Smoke');
  const qr = await fetch(`${base}/api/repairs/${created.id}/qr.png`);
  check('QR png', qr.status === 200 && qr.headers.get('content-type').includes('png'));
  check('dashboard + record page', (await fetch(base + '/')).status === 200 && (await fetch(base + '/record.html?id=' + created.id)).status === 200);
} finally { srv.kill(); }
process.exit(fails ? 1 : 0);
