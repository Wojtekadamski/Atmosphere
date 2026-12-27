import test from 'node:test';
import assert from 'node:assert/strict';
import {getBundledPolishCountyCode,countySnapshotCurrent,PRG_COUNTY_SNAPSHOT} from '../lib/prg-counties.ts';
const now=Date.parse('2026-12-27T12:00Z');
const code=(lat:number,lon:number)=>getBundledPolishCountyCode(lat,lon,now);

test('current official PRG snapshot covers widely distributed county interiors',()=>{
  const locations=[
    ['Wrocław',51.11,17.03,'0264'],
    ['Nowy Sącz',49.6249,20.6978,'1262'],
    ['Zakopane',49.299,19.949,'1217'],
    ['Warszawa',52.23,21.01,'1465'],
    ['Kraków',50.061,19.938,'1261'],
    ['Gdańsk',54.352,18.647,'2261'],
    ['Białystok',53.1325,23.1688,'2061'],
    ['Łódź',51.759,19.456,'1061'],
    ['Poznań',52.406,16.925,'3064'],
    ['Katowice',50.26,19.02,'2469'],
  ] as const;
  for(const [city,lat,lon,expected] of locations)assert.equal(code(lat,lon),expected,city);
  assert.equal(PRG_COUNTY_SNAPSHOT.verifiedCounties,380);
  assert.equal(PRG_COUNTY_SNAPSHOT.layerDate,'2026-12-03');
});
test('official source boundary vertices are deliberately not assigned to a county',()=>{
  // Original exterior-ring vertices from the official 2026-12-03 PRG
  // shapefile A02_Granice_powiatow, counties 0264, 1262, 1465, 1207, 1217.
  const actualVertices=[
    [51.07999474975793,17.114367989990797],
    [49.66406476977335,20.677319920078276],
    [52.11296155033534,21.04371389028387],
    [49.81204489035946,20.301410160350656],
    [49.363552240443596,19.94220043959865],
  ];
  for(const [lat,lon] of actualVertices)assert.equal(code(lat,lon),null);
  assert.equal(code(52,14.1),null); // west of the Polish border
  assert.equal(code(49,22),null); // outside the actual national boundary
  assert.equal(code(54.9,18.8),null); // Baltic Sea
  assert.equal(code(NaN,17),null);
  assert.equal(code(51,Infinity),null);
});
test('expiry is Polish midnight on January 1, never a silently extended old snapshot',()=>{
  const expiry=Date.parse(PRG_COUNTY_SNAPSHOT.expiresAt);
  assert.equal(expiry,Date.parse('2026-12-31T23:00:00Z'));
  assert.equal(countySnapshotCurrent(expiry-1),true);
  assert.equal(getBundledPolishCountyCode(51.11,17.03,expiry-1),'0264');
  assert.equal(countySnapshotCurrent(expiry),false);
  assert.equal(getBundledPolishCountyCode(51.11,17.03,expiry),null);
  assert.equal(getBundledPolishCountyCode(51.11,17.03,Date.parse('2026-12-01T10:00Z')),null);
});
