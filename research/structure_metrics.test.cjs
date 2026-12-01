'use strict';
// Software-only metadata fixtures. Original scalar bytes are actual committed A130
// Boltz output; catalog IDs/run/plan below are explicit unit fixtures, not A009 API proof.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
if(!globalThis.crypto)globalThis.crypto=crypto.webcrypto;
const {read}=require('./structure_metrics.js');
const fixture=fs.readFileSync(path.join(__dirname,'tests','fixtures','confidence_input_model_0.json'));
const FIXTURE_SHA='7c8f24dc87f2af02abbf466952fd23c9ef2475b87723d1fcd88e3dad22096bf4';
const expected={confidence_score:0.9724491238594055,ptm:0.9591127634048462,
  iptm:0,complex_plddt:0.9757832288742065,complex_pde:0.28822776675224304};
function bound(raw=fixture){
  const sha256=crypto.createHash('sha256').update(raw).digest('hex');
  const artifact={artifact_id:'a'.repeat(64),kind:'research',run_id:'a162-metadata-run',
    plan_id:'a162-metadata-plan',sha256,bytes:raw.length,
    path:'independent_CPU/prediction/confidence_input_model_0.json'};
  const packet={artifact_id:artifact.artifact_id,run_id:artifact.run_id,plan_id:artifact.plan_id,
    sha256,bytes:raw.length,data_base64:raw.toString('base64'),scientific_qualification:'UNQUALIFIED',
    scope:'READ_ONLY_ACTUAL_EVALUATION_NO_REQUALIFICATION'};
  return {artifact,packet};
}
test('A162 metrics reports five actual Boltz scalars with zero ipTM and bound provenance',async()=>{
  assert.equal(fixture.length,462);
  assert.equal(crypto.createHash('sha256').update(fixture).digest('hex'),FIXTURE_SHA);
  const {artifact,packet}=bound();packet.data={confidence_score:1,ptm:1,iptm:1};
  const value=await read(packet,artifact);
  assert.equal(value.status,'REPORTED');assert.equal(value.metrics.length,5);
  assert.deepEqual(Object.fromEntries(value.metrics.map(row=>[row.field,row.value])),expected);
  assert.ok(value.metrics.every(row=>row.status==='REPORTED'&&row.unit==='UNKNOWN'
    &&row.value_representation==='RAW_PRODUCER_NUMBER_NO_CONVERSION'));
  const iptm=value.metrics.find(row=>row.field==='iptm');assert.equal(iptm.value,0);
  assert.equal(iptm.status,'REPORTED');assert.equal(iptm.applicability,'UNKNOWN');
  assert.equal(value.raw,fixture.toString('utf8'));
  assert.deepEqual(value.source,{artifact_id:artifact.artifact_id,run_id:artifact.run_id,
    plan_id:artifact.plan_id,sha256:FIXTURE_SHA,bytes:462,
    logical_names:['confidence_input_model_0.json'],reader:'artifacts.evaluation',
    binding:'EXACT_SELECTED_CATALOG_ARTIFACT_RUN_PLAN_SHA_BYTES'});
  assert.ok(value.metrics.every(row=>row.source===value.source));
});
test('A162 metrics rejects plan run and SHA mismatches before JSON parsing',async()=>{
  const {artifact,packet}=bound();const corrupt=Buffer.from(fixture);corrupt[0]=0;
  const invalidJSON={...packet,data_base64:corrupt.toString('base64')};
  const examples=[
    [{...invalidJSON,plan_id:'different-plan'},/catalog identity mismatch/],
    [{...invalidJSON,run_id:'different-run'},/Invalid bounded evaluation reply/],
    [{...invalidJSON,sha256:'f'.repeat(64)},/Invalid bounded evaluation reply/],
    [invalidJSON,/SHA256 verification failed/]
  ];
  const originalParse=JSON.parse;let parsed=0;
  JSON.parse=function(...args){parsed++;return Reflect.apply(originalParse,JSON,args);};
  try{
    for(const [reply,reason]of examples)await assert.rejects(()=>read(reply,artifact),reason);
    assert.equal(parsed,0,'Invalid binding/hash must not reach the JSON parser');
  }finally{JSON.parse=originalParse;}
});
test('A162 metrics keeps missing and nonnumeric values unknown without unit conversion',async()=>{
  const data=JSON.parse(fixture.toString('utf8'));
  data.confidence_score='0.9';data.ptm=true;delete data.iptm;data.complex_plddt=-1;
  const {artifact,packet}=bound(Buffer.from(JSON.stringify(data)));
  const value=await read(packet,artifact);
  for(const field of ['confidence_score','ptm','iptm','complex_plddt']){
    const row=value.metrics.find(item=>item.field===field);
    assert.equal(row.status,'UNKNOWN');assert.equal(row.value,null);assert.equal(row.unit,'UNKNOWN');
  }
  assert.equal(value.metrics.find(row=>row.field==='iptm').reason,'FIELD_NOT_REPORTED');
  const pde=value.metrics.find(row=>row.field==='complex_pde');
  assert.equal(pde.status,'REPORTED');assert.equal(pde.value,expected.complex_pde);
  assert.equal(pde.unit,'UNKNOWN');assert.equal(value.status,'PARTIAL');
  assert.ok(value.metrics.every(row=>row.value_representation==='RAW_PRODUCER_NUMBER_NO_CONVERSION'));
});
test('A162 metrics never infers qualification interface applicability or QM MM computation',async()=>{
  const {artifact,packet}=bound();artifact.plan_id=null;packet.plan_id=null;
  packet.scientific_qualification='QUALIFIED'; // Unverified envelope label grants no science authority.
  const value=await read(packet,artifact);
  assert.equal(value.source.plan_id,null);assert.equal(value.scientific_qualification,'UNQUALIFIED');
  assert.ok(value.metrics.every(row=>row.applicability==='UNKNOWN'));
  assert.equal(value.relationship_to_displayed_structure,'NOT_ESTABLISHED_BY_THIS_GLOBAL_SCALAR_READER');
  assert.deepEqual(value.qm_mm,{status:'NOT_EVALUATED',value:null,unit:'UNKNOWN',source:null,
    computation_started:false,reason:'NO_QM_MM_EVALUATION_ARTIFACT_OR_COMPUTATION'});
  const unknown=await read(packet,{...artifact,path:'assessment.json'});
  assert.equal(unknown.document_kind,'UNKNOWN_SCHEMA');assert.equal(unknown.status,'UNKNOWN');
  assert.ok(unknown.metrics.every(row=>row.status==='UNKNOWN'&&row.value===null));
  assert.equal(unknown.scientific_qualification,'UNQUALIFIED');
  assert.equal(unknown.qm_mm.status,'NOT_EVALUATED');
});
