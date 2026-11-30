const {test} = require('node:test');
const assert = require('node:assert/strict');
const {occurrences, recommend} = require('../artrapport');

test('sökningen följer sidor, filtrerar cirkeln och räknar varje närvarofynd en gång', async t => {
  const obs = {key:1, decimalLatitude:60, decimalLongitude:15, occurrenceStatus:'DETECTED'};
  const pages = [
    [obs, {...obs, key:2, occurrenceStatus:'ABSENT'}],
    [obs, {...obs, key:3, decimalLatitude:60.004, decimalLongitude:15.008}]
  ];
  const offsets = [];
  t.mock.method(globalThis, 'fetch', async url => {
    offsets.push(new URL(url).searchParams.get('offset'));
    const results = pages.shift();
    return {ok:true, json:async () => ({results, endOfRecords:!pages.length})};
  });
  const report = await occurrences(60, 15, 500, undefined, () => {});
  assert.deepEqual(offsets, ['0','2']);
  assert.deepEqual([...report.points.keys()], [1]);
  assert.equal(report.partial, false);
});

test('Dyntaxa-matchade inhemska arter rangordnas med Växtvals poäng och avstånd', () => {
  const plants = ['a','b','c','d','e'].map((name,i) => ({
    'Scientific name':name, 'Dyntaxa ID number':String(i), 'Time of immigration':i===4?'1':'0'
  }));
  const points = [0,0,1,2,3,4,5].map((id,i) => ({
    obs:{taxonID:'urn:lsid:dyntaxa.se:Taxon:'+id, decimalLatitude:60, decimalLongitude:15},
    meters:[20,12,30,10,1,1,2][i]
  }));
  const result = recommend(points, plants, p => ({total:p===plants[1]?20:10, excluded:p===plants[3]}));
  assert.deepEqual(result.map(r=>r.plant['Scientific name']), ['b','c','a']);
  assert.equal(result[2].locations.length,2);
  assert.equal(result[2].nearest,12);
});
