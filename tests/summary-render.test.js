const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const PlantListScore=require('../list-score.js');
const PlantDataView=require('../data-view.js');
test('planner summary integrates data, exclusions, dates, totals and circle styling',()=>{
  const elements=new Map();
  const getElementById=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',dataset:{}});return elements.get(id);};
  const ctx=vm.createContext({document:{getElementById},window:{addEventListener(){}},PlantListScore,PlantDataView});
  const run=s=>vm.runInContext(s,ctx);
  run(fs.readFileSync(path.join(__dirname,'../planner.js'),'utf8'));
  run(`national={taxa:{}}; eu=new Map(); risks=new Map(); plannerRedlist={taxa:{a:{category:'LC'}}};
    traits={taxa:{a:{species:'Sorbus aucuparia'}},species:{'Sorbus aucuparia':{
      values:{nectar_production:7,dispersal_vector:'Bird'},imputed:['nectar_production']}}};
    byName.set('a',{'Dyntaxa ID number':'a','Svenskt namn':'A','Biodiversity relevance':8,'Seed disperser':'AirW'});
    rows=[{name:'a'},{name:'a'}]; renderListSummary();`);
  let html=getElementById('listSummary').innerHTML;
  const bonus=PlantListScore.dispersalWeights.Bird, total=113+bonus;
  assert.match(html,/1 växtart/);assert.match(html,/score-positive/);assert.ok(html.includes('+'+total+'<span>'));assert.match(html,/--score-border:hsl/);
  assert.match(html,/<th>Rödlistning<\/th>/);assert.match(html,/LC · 0/);
  assert.match(html,new RegExp('Bär och frukt för djur</span>\\s*<strong>\\+'+bonus+'</strong>'));
  assert.ok(html.includes('<td>+49*</td><td>+'+bonus+'</td><td>LC · 0</td>'));
  const card=run('renderCardScore(rows[0])');
  assert.match(html,/klass²/);assert.ok(card.includes('+'+total+'</strong>'));
  assert.ok(card.includes('Nektarproduktion: 49\nBiodiversitetsrelevans: 64\nBär och frukt för djur: '+bonus+'"'));
  run(`national.taxa.a={}; renderListSummary();`);
  html=getElementById('listSummary').innerHTML;
  assert.match(html,/score-negative/);assert.match(html,/−20<span>/);assert.equal((html.match(/Räknas inte/g)||[]).length,4);
  assert.match(run('renderCardScore(rows[0])'),/data-tooltip="Invasivitetsavdrag: −20"/);
  assert.match(html,/0 nektarvärden är modellskattade/);
  run(`national.taxa={}; eu.set('a',{'Gäller från':'2999-01-01'});renderListSummary();`);
  html=getElementById('listSummary').innerHTML;
  assert.match(html,/score-neutral/);assert.match(html,/kommande EU-förbud/);
  assert.doesNotMatch(run('renderCardScore(rows[0])'),/data-tooltip/);
  run(`eu.set('a',{'Gäller från':'2000-01-01'});renderListSummary();`);
  assert.match(getElementById('listSummary').innerHTML,/−30<span>/);
  run('rows=[];renderListSummary()');assert.equal(getElementById('listSummary').innerHTML,'');
});

test('fruit scoring uses direct dispersal data before parent data and respects cultivar boundaries', () => {
  const ctx = vm.createContext({
    document: {getElementById: () => ({})}, window: {addEventListener() {}}, PlantListScore, PlantDataView
  });
  const run = code => vm.runInContext(code, ctx);
  run(fs.readFileSync(path.join(__dirname, '../planner.js'), 'utf8'));
  run(`traits = {
    taxa: {a: {species: 'Sorbus aucuparia'}, b: {species: 'Sorbus aucuparia ssp. glabrata'}},
    species: {
      'Sorbus aucuparia': {values: {dispersal_vector: 'Bird'}, imputed: ['dispersal_vector']},
      'Sorbus aucuparia ssp. glabrata': {values: {dispersal_vector: null}, imputed: []}
    }
  };
  byName.set('underart', {'Dyntaxa ID number': 'b', 'Scientific name': 'Sorbus aucuparia ssp. glabrata'});
  byName.set('sort', {'Dyntaxa ID number': 'sort', 'Scientific name': 'Sorbus aucuparia fk EXEMPEL', nursery: {}});
  byName.set('csv', {'Dyntaxa ID number': 'c', 'Seed disperser': 'Bird'});`);
  const item = name => run('PlantListScore.calculate([scoreEntry({name:'+JSON.stringify(name)+'})]).items[0]');
  assert.equal(item('underart').fruitFood, PlantListScore.dispersalWeights.Bird);
  assert.equal(item('underart').dispersalImputed, true);
  run(`byName.get('underart')['Seed disperser'] = 'Myr'`);
  assert.equal(item('underart').fruitFood, 0);
  assert.equal(item('underart').dispersalImputed, false);
  assert.doesNotMatch(run(`renderCardScore({name:'underart'})`), /Bär och frukt för djur/);
  assert.equal(item('sort').fruitFood, null);
  run('traits = null');
  assert.equal(item('csv').fruitFood, PlantListScore.dispersalWeights.Bird);
  assert.equal(item('csv').dispersalImputed, false);
  assert.equal(item('okänd').fruitFood, null);
});
