'use strict';
// Prepared only. Pure metadata assertions; no service, model, DB or file export.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {facts,artifactProvenance}=require('./run_evidence.js');
const hash=n=>n.repeat(64);
function artifact(changes={}){return{artifact_id:hash('a'),kind:'sequence',run_id:'new_run',plan_id:'new_plan',
  sha256:hash('b'),bytes:42,bindings:[{stage:'generation',name:'design.fasta'}],
  scientific_qualification:'UNQUALIFIED',...changes};}

test('historical completed evidence never establishes a fresh completed run',()=>{
  const old={run_id:'import_01',plan_id:null,imported:true,original_run_id:'ordinary60A004',
    new_scientific_execution:false,product:{status:'COMPLETE_EXECUTION_UNQUALIFIED',scope:'research',
      qualified_enzymes:1,stages:{generation:{status:'COMPLETE'}}}};
  const value=facts(old,{plan_id:null,product:{required_evaluations:['generation']}});
  assert.equal(value.status,'COMPLETE_EXECUTION_UNQUALIFIED');
  assert.equal(value.category,'historical_evidence');assert.equal(value.historical,true);
  assert.equal(value.historicalComplete,true);assert.equal(value.complete,false);
  assert.equal(value.unrecognizedCompletion,false);
  assert.equal(value.qualifiedEnzymes,null);assert.deepEqual(value.evaluations,[]);
  assert.equal(value.stages[0].status,'COMPLETE');
  assert.equal(facts({...old,imported:false}).historical,true);
});

test('fresh execution uses its own run plan and retains unqualified completion',()=>{
  const run={run_id:'new_run',plan_id:'new_plan',product:{status:'COMPLETE_EXECUTION_UNQUALIFIED',
    scientific_qualification:'UNQUALIFIED',qualified_enzymes:0,stages:{assessment:{status:'COMPLETE'}}}};
  const value=facts(run,{plan_id:'new_plan',product:{required_evaluations:['assessment','archive']}});
  assert.equal(value.historical,false);assert.equal(value.complete,true);
  assert.equal(value.category,'complete_unqualified');assert.equal(value.scientificQualification,'UNQUALIFIED');
  assert.deepEqual(value.evaluations,[{id:'assessment',status:'COMPLETE'},{id:'archive',status:'NOT_OBSERVED'}]);
  assert.deepEqual(facts(run,{plan_id:'old_plan',product:{required_evaluations:['old_assessment']}}).evaluations,[]);
});

test('FASTA provenance retains exact identities and only same-stage committed manifest pins',()=>{
  const fasta=artifact();
  const manifest=artifact({artifact_id:hash('c'),kind:'research',sha256:hash('d'),bytes:123,
    bindings:[{stage:'generation',name:'manifest.json'}]});
  const catalog=[fasta,manifest,
    {...manifest,artifact_id:hash('e'),run_id:'old_run'},
    {...manifest,artifact_id:hash('f'),plan_id:'old_plan'},
    {...manifest,bindings:[{stage:'assessment',name:'manifest.json'}]},
    {...manifest,bindings:[{stage:'generation',name:'request.json'}]}];
  const value=artifactProvenance(fasta,catalog,{run_id:'new_run',plan_id:'new_plan'});
  assert.equal(value.run_id,'new_run');assert.equal(value.plan_id,'new_plan');
  assert.equal(value.sha256,fasta.sha256);assert.equal(value.bytes,42);
  assert.deepEqual(value.same_stage_committed_manifests,[{artifact_id:hash('c'),sha256:hash('d'),bytes:123,
    bindings:[{stage:'generation',name:'manifest.json'}]}]);
  assert.equal(value.association_scope,'SAME_RUN_PLAN_AND_STAGE_ONLY');
  assert.equal(value.candidate_identity_source,'ACTUAL_SHA_VERIFIED_EVALUATION_JSON_IF_PRESENT');
  assert.equal(Object.hasOwn(value,'candidate_id'),false);assert.equal(Object.hasOwn(value,'generated_sequence'),false);
});

test('cross-run or cross-plan artifacts are rejected and missing provenance stays absent',()=>{
  const fasta=artifact();
  assert.throws(()=>artifactProvenance(fasta,[fasta],{run_id:'old_run',plan_id:'new_plan'}),/identity mismatch/);
  assert.throws(()=>artifactProvenance(fasta,[fasta],{run_id:'new_run',plan_id:'old_plan'}),/identity mismatch/);
  assert.throws(()=>artifactProvenance({...fasta,sha256:'invented'},[],{run_id:'new_run',plan_id:'new_plan'}),/identity mismatch/);
  const historical=artifact({run_id:'import_01',plan_id:null});
  const value=artifactProvenance(historical,[historical],{run_id:'import_01',plan_id:null});
  assert.deepEqual(value.same_stage_committed_manifests,[]);
  assert.equal(value.run_id,'import_01');assert.equal(value.plan_id,null);
});
