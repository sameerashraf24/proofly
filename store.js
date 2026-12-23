import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = process.env.DATA_FILE || path.join(root, 'data', 'repairs.json');

const seed = [
  {
    id: 'PRF-DEMO01', shop_name: 'Sri Sai Mobile Care, Tirupati', customer_name: 'Ramesh Kumar',
    customer_phone: '', device: 'Redmi Note 12', issue: 'Display cracked, touch not working',
    repair_done: 'Display unit replaced, touch tested OK', parts: 'Original display unit',
    cost_inr: 3499, warranty_days: 90, status: 'active',
    created_at: new Date(Date.now() - 6 * 864e5).toISOString(),
    warranty_until: new Date(Date.now() + 84 * 864e5).toISOString(), notes: 'Demo record'
  },
  {
    id: 'PRF-DEMO02', shop_name: 'Sri Sai Mobile Care, Tirupati', customer_name: 'Priya Sharma',
    customer_phone: '', device: 'HP Pavilion Laptop', issue: 'Battery swelling, backup 40 minutes',
    repair_done: 'Battery replaced, charging cycle tested', parts: '41Wh battery',
    cost_inr: 2899, warranty_days: 180, status: 'active',
    created_at: new Date(Date.now() - 2 * 864e5).toISOString(),
    warranty_until: new Date(Date.now() + 178 * 864e5).toISOString(), notes: 'Demo record'
  }
];

function load() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch { /* first run */ }
  save(seed);
  return structuredClone(seed);
}
function save(records) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(records, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}
let records = load();

export function listRepairs(status) {
  const all = [...records].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return status ? all.filter(r => r.status === status) : all;
}
export function getRepair(id) {
  return records.find(r => r.id.toLowerCase() === String(id).toLowerCase()) || null;
}
export function createRepair(input) {
  const now = new Date();
  const warrantyDays = Number(input.warranty_days ?? 90);
  const rec = {
    id: 'PRF-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
    shop_name: input.shop_name || 'Sri Sai Mobile Care, Tirupati',
    customer_name: input.customer_name, customer_phone: input.customer_phone || '',
    device: input.device, issue: input.issue, repair_done: input.repair_done,
    parts: input.parts || '', cost_inr: Number(input.cost_inr ?? 0),
    warranty_days: warrantyDays, status: 'active',
    created_at: now.toISOString(),
    warranty_until: new Date(now.getTime() + warrantyDays * 864e5).toISOString(),
    notes: input.notes || ''
  };
  records.unshift(rec); save(records);
  return rec;
}
const EDITABLE = ['shop_name','customer_name','customer_phone','device','issue','repair_done','parts','cost_inr','warranty_days','status','notes'];
export function updateRepair(id, patch) {
  const rec = getRepair(id);
  if (!rec) return null;
  for (const k of EDITABLE) if (patch[k] !== undefined) rec[k] = patch[k];
  if (patch.warranty_days !== undefined) {
    rec.warranty_until = new Date(new Date(rec.created_at).getTime() + Number(rec.warranty_days) * 864e5).toISOString();
  }
  rec.updated_at = new Date().toISOString();
  save(records);
  return rec;
}
export function deleteRepair(id) {
  const before = records.length;
  records = records.filter(r => r.id !== id);
  if (records.length !== before) { save(records); return true; }
  return false;
}
