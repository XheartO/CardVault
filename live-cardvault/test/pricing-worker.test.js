import test from 'node:test'; import assert from 'node:assert'; import fs from 'node:fs';
const m=fs.readFileSync(new URL('../migrations/0050_pricing_worker_priority.sql',import.meta.url),'utf8');
test('priority lanes listed>collection>scanned',()=>{assert.match(m,/'listed'/);assert.match(m,/order by priority asc/);assert.ok(m.indexOf("'listed'")<m.indexOf("'collection'"));});
test('12h TTL + bounded batch + worker-only',()=>{assert.match(m,/12 hours/);assert.match(m,/least\(coalesce\(p_limit,25\), 100\)/);assert.match(m,/assert_scan_worker/);assert.match(m,/revoke all on function public\.enqueue_stale_price_refreshes/);});
test('exact variant dedupe, no borrowing',()=>{assert.match(m,/coalesce\(j\.variant_id/);assert.match(m,/never borrow/);});
