import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { listRepairs, getRepair, createRepair, updateRepair, deleteRepair } from './store.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;
app.set('trust proxy', true);
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(root, 'public')));

const baseUrl = (req) => (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
const recordUrl = (req, id) => `${baseUrl(req)}/record.html?id=${encodeURIComponent(id)}`;
const fmt = (r, req) => ({
  ...r,
  public_url: req ? recordUrl(req, r.id) : `/record.html?id=${r.id}`,
  qr_url: req ? `${baseUrl(req)}/api/repairs/${r.id}/qr.png` : `/api/repairs/${r.id}/qr.png`,
  warranty_active: r.status === 'active' && new Date(r.warranty_until) > new Date()
});

// ---------- REST API (used by the web app; no AI anywhere) ----------
app.get('/api/health', (req, res) => res.json({ ok: true, app: 'Proofly', ai_inside: false, mcp: `${baseUrl(req)}/mcp` }));
app.get('/api/repairs', (req, res) => {
  let rows = listRepairs(req.query.status);
  const q = String(req.query.q || '').trim().toLowerCase();
  if (q) rows = rows.filter(r => [r.id, r.customer_name, r.customer_phone, r.device, r.issue, r.repair_done, r.shop_name].join(' ').toLowerCase().includes(q));
  res.json(rows.map(r => fmt(r, req)));
});
app.get('/api/stats', (req, res) => {
  const all = listRepairs(); const now = Date.now();
  const active = all.filter(r => r.status === 'active' && new Date(r.warranty_until) > now);
  res.json({ total: all.length, active_warranties: active.length,
    expiring_soon: active.filter(r => new Date(r.warranty_until) - now <= 30 * 864e5).length,
    claimed: all.filter(r => r.status === 'claimed').length,
    completed: all.filter(r => r.status === 'completed').length,
    revenue_inr: all.reduce((a, r) => a + (Number(r.cost_inr) || 0), 0) });
});
app.get('/api/repairs/:id', (req, res) => {
  const r = getRepair(req.params.id);
  if (!r) return res.status(404).json({ error: 'Repair record not found' });
  res.json(fmt(r, req));
});
app.post('/api/repairs', (req, res) => {
  const { customer_name, device, issue, repair_done } = req.body || {};
  if (!customer_name || !device || !issue || !repair_done)
    return res.status(400).json({ error: 'customer_name, device, issue and repair_done are required' });
  res.status(201).json(fmt(createRepair(req.body), req));
});
app.patch('/api/repairs/:id', (req, res) => {
  const r = updateRepair(req.params.id, req.body || {});
  if (!r) return res.status(404).json({ error: 'Repair record not found' });
  res.json(fmt(r, req));
});
app.delete('/api/repairs/:id', (req, res) => {
  if (!deleteRepair(req.params.id)) return res.status(404).json({ error: 'Repair record not found' });
  res.json({ deleted: true });
});
app.get('/api/repairs/:id/qr.png', async (req, res) => {
  const r = getRepair(req.params.id);
  if (!r) return res.status(404).send('Not found');
  const png = await QRCode.toBuffer(recordUrl(req, r.id), { width: 480, margin: 2 });
  res.type('png').send(png);
});

// ---------- MCP server (Streamable HTTP, stateless) ----------
// Claude does the thinking/writing on the customer's own Claude plan.
// Proofly only stores records, serves QR pages and keeps them live. No AI keys here.
function buildMcpServer(req) {
  const server = new McpServer({ name: 'proofly', version: '2.0.0' });
  const text = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] });

  const createSchema = {
    customer_name: z.string().describe('Customer full name'),
    device: z.string().describe('Device repaired, e.g. Samsung washing machine'),
    issue: z.string().describe('Problem reported by the customer'),
    repair_done: z.string().describe('What the shop repaired or replaced'),
    parts: z.string().optional().describe('Parts used, e.g. Motor'),
    cost_inr: z.number().optional().describe('Amount charged in INR'),
    warranty_days: z.number().int().min(0).max(1825).optional().describe('Warranty period in days, default 90'),
    shop_name: z.string().optional().describe('Repair shop name and city'),
    customer_phone: z.string().optional().describe('Customer phone, optional'),
    notes: z.string().optional()
  };
  const doCreate = async (input) => {
    const r = createRepair(input);
    return text({ message: `Service record ${r.id} created. Share the public certificate link / QR with the customer as digital warranty proof.`, ...fmt(r, req) });
  };
  server.registerTool('create_service_record', {
    title: 'Create service record',
    description: 'Create a digital service record for a repair (phone, appliance, vehicle). Returns record ID, public certificate URL (QR page) and QR image URL to share with the customer.',
    inputSchema: createSchema
  }, doCreate);
  // Alias (previous name)
  server.registerTool('create_repair_record', { title: 'Create repair record (alias)', description: 'Alias of create_service_record.', inputSchema: createSchema }, doCreate);

  const listSchema = {
    query: z.string().optional().describe('Search text: customer name, phone, device, issue or record ID'),
    status: z.enum(['active', 'claimed', 'completed', 'expired']).optional()
  };
  const doList = async ({ query, status }) => {
    let rows = listRepairs(status);
    if (query) { const q = query.toLowerCase(); rows = rows.filter(r => [r.id, r.customer_name, r.customer_phone, r.device, r.issue, r.repair_done].join(' ').toLowerCase().includes(q)); }
    return text(rows.map(r => fmt(r, req)));
  };
  server.registerTool('list_service_records', {
    title: 'List / search service records',
    description: 'Find existing service records, newest first. Search by customer, phone, device or ID, and/or filter by status.',
    inputSchema: listSchema
  }, doList);
  server.registerTool('list_repairs', { title: 'List repairs (alias)', description: 'Alias of list_service_records.', inputSchema: listSchema }, doList);

  const updateSchema = {
    id: z.string().describe('Service record ID, e.g. PRF-AB12CD'),
    customer_name: z.string().optional(), customer_phone: z.string().optional(),
    device: z.string().optional(), issue: z.string().optional(), repair_done: z.string().optional(),
    parts: z.string().optional(), cost_inr: z.number().optional(),
    warranty_days: z.number().int().min(0).max(1825).optional(),
    shop_name: z.string().optional(), notes: z.string().optional(),
    status: z.enum(['active', 'claimed', 'completed', 'expired']).optional()
      .describe('active = warranty running, claimed, completed, expired')
  };
  const doUpdate = async ({ id, ...patch }) => {
    const r = updateRepair(id, patch);
    return r ? text({ message: `Record ${r.id} updated.`, ...fmt(r, req) }) : text(`No service record found with ID ${id}`);
  };
  server.registerTool('update_service_record', {
    title: 'Update service record',
    description: 'Edit an existing service record: customer, device, repair details, amount, warranty days, or status (e.g. mark warranty claimed).',
    inputSchema: updateSchema
  }, doUpdate);
  server.registerTool('update_warranty_status', {
    title: 'Update warranty status (alias)', description: 'Alias of update_service_record for status changes.',
    inputSchema: { id: z.string(), status: z.enum(['active', 'claimed', 'completed', 'expired']), notes: z.string().optional() }
  }, doUpdate);
  server.registerTool('get_repair_record', {
    title: 'Get service record (alias)', description: 'Get one record by ID. (Use list_service_records to search.)',
    inputSchema: { id: z.string() }
  }, async ({ id }) => { const r = getRepair(id); return r ? text(fmt(r, req)) : text(`No service record found with ID ${id}`); });

  return server;
}

app.post('/mcp', async (req, res) => {
  try {
    const server = buildMcpServer(req);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }); // stateless
    res.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP error', err);
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
  }
});
const methodNotAllowed = (req, res) => res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. Use POST /mcp (stateless Streamable HTTP).' }, id: null });
app.get('/mcp', methodNotAllowed);
app.delete('/mcp', methodNotAllowed);

app.listen(PORT, () => console.log(`Proofly live on http://localhost:${PORT}  (MCP: /mcp)`));
