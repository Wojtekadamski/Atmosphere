import test from 'node:test';
import assert from 'node:assert/strict';
import { independentSources } from '../lib/independent-sources';

test('MET Norway direct service is disabled by default; failures elsewhere remain isolated',async()=>{
  const prior = process.env.MET_NORWAY_ENABLED;
  const original = globalThis.fetch;
  delete process.env.MET_NORWAY_ENABLED;
  const calls:string[]=[];
  globalThis.fetch = async (input) => { calls.push(String(input)); return new Response('unavailable',{status:503}); };
  try {
    const data=await independentSources({lat:'51.11',lon:'17.03'});
    assert.equal(data.metNorway.status,'disabled');
    assert.equal(data.metNorway.forecast,null);
    assert.equal(data.imgw.status,'unavailable');
    assert.equal(data.metar.status,'unavailable');
    assert.deepEqual(data.observations,[]);
    assert.equal(calls.some(url=>url.includes('api.met.no')),false);
  } finally { globalThis.fetch=original; if(prior===undefined)delete process.env.MET_NORWAY_ENABLED;else process.env.MET_NORWAY_ENABLED=prior; }
});
