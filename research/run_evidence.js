'use strict';
// Display facts only. No scientific work, artifact synthesis or success inference.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
  else Object.defineProperty(root,'MRPGRunEvidence',{value:Object.freeze(api),writable:false});
})(typeof globalThis==='object'?globalThis:this,function(){
  function facts(run,plan){
    const product=run?.product&&typeof run.product==='object'?run.product:{};
    const status=typeof product.status==='string'&&product.status?product.status:(run?'NOT_OBSERVED':'NOT_STARTED');
    const scope=typeof product.scope==='string'?product.scope:'UNKNOWN';
    const fixture=scope==='software-fixture'||status==='COMPLETE_SOFTWARE_FIXTURE';
    const historical=run?.imported===true||run?.new_scientific_execution===false;
    const recordedComplete=['COMPLETE_EXECUTION_UNQUALIFIED','COMPLETE_SOFTWARE_FIXTURE'].includes(status);
    const complete=!historical&&recordedComplete;
    const unrecognizedCompletion=status.startsWith('COMPLETE_')&&!recordedComplete;
    const rows=product.stages&&typeof product.stages==='object'&&!Array.isArray(product.stages)?product.stages:{};
    const stages=Object.entries(rows).map(([id,value])=>{
      const row=value&&typeof value==='object'?value:{};
      return{id,status:typeof row.status==='string'?row.status:'UNKNOWN',
        seconds:typeof row.seconds==='number'&&Number.isFinite(row.seconds)&&row.seconds>=0?row.seconds:null,
        reason:typeof row.reason==='string'?row.reason:null};
    });
    const failed=stages.filter(row=>['FAILED','BLOCKED'].includes(row.status));
    const category=historical?'historical_evidence':unrecognizedCompletion?'unknown':fixture?'software_fixture':status==='NOT_OBSERVED'?'unknown':complete?'complete_unqualified':
      failed.length||/^FAILED(?:_|$)/.test(status)?'failed':status==='INCOMPLETE'?'incomplete':'execution';
    // A selected newer plan is not evidence for a historical run's evaluation route.
    const samePlan=!historical&&!!run&&!!plan&&run.plan_id===plan.plan_id;
    const required=samePlan&&Array.isArray(plan.product?.required_evaluations)?plan.product.required_evaluations:[];
    const evaluations=required.map(id=>({id,status:stages.find(row=>row.id===id)?.status||'NOT_OBSERVED'}));
    const recordedQualifiedEnzymes=Number.isInteger(product.qualified_enzymes)&&product.qualified_enzymes>=0?product.qualified_enzymes:null;
    return{status,scope,category,fixture,complete,historical,historicalComplete:historical&&recordedComplete,unrecognizedCompletion,stages,evaluations,
      scientificQualification:typeof product.scientific_qualification==='string'?product.scientific_qualification:'UNKNOWN',
      recordedQualifiedEnzymes,qualifiedEnzymes:historical?null:recordedQualifiedEnzymes,
      ownerUnknown:Array.isArray(run?.attempts)&&run.attempts.some(row=>typeof row.observed_state==='string'&&row.observed_state.includes('UNKNOWN'))};
  }
  function activity(run,plan,options={}){
    // Display-only. A recorded stage count is never overall progress or liveness.
    const record=facts(run,plan),result={state:'unknown',mode:'static',titleKey:'activityUnknown',
      currentStage:null,steps:null,wholeComplete:false,fixture:record.fixture,
      scientificQualification:record.scientificQualification};
    const show=(state,mode='static')=>({...result,state,mode,titleKey:'activity'+state[0].toUpperCase()+state.slice(1)});
    if(!run)return show('idle','idle');
    if(options?.statusUnconfirmed===true||record.ownerUnknown)return show('unknown');
    if(record.historical)return show('historical');
    if(options?.paused===true||run.human_halt===true||run.interaction?.paused===true||run.interaction?.paused===1
      ||record.status==='PAUSED')return show('paused');
    if(record.category==='failed')return show('failed');
    if(record.status==='CANCELLED'||record.status.startsWith('CANCELLED_'))return show('cancelled');
    if(record.fixture)return show('fixture');
    const identified=typeof run.run_id==='string'&&!!run.run_id&&typeof run.plan_id==='string'&&!!run.plan_id;
    if(!identified||record.unrecognizedCompletion)return show('unknown');
    if(record.complete){
      if(!record.stages.length||record.stages.some(row=>row.status!=='COMPLETE'))return show('unknown');
      return{...show('complete','complete'),wholeComplete:true};
    }
    if(record.status==='NOT_STARTED')return show('idle','idle');
    if(record.status==='INCOMPLETE')return show('incomplete');
    if(record.status!=='RUNNING')return show('unknown');
    const running=record.stages.filter(row=>row.status==='RUNNING');
    const samePlan=plan?.plan_id===run.plan_id;
    const planned=samePlan&&Array.isArray(plan.product?.stages)?plan.product.stages:[];
    if(running.length===1){
      const stage=running[0],matches=planned.filter(row=>row?.id===stage.id);
      result.currentStage={id:stage.id,status:stage.status,
        kind:matches.length===1&&typeof matches[0].kind==='string'?matches[0].kind:null};
    }
    const progress=run.observed_progress;
    const observed=samePlan&&progress&&typeof progress==='object'&&!Array.isArray(progress)
      &&progress.run_id===run.run_id&&progress.plan_id===run.plan_id
      &&progress.status==='OBSERVED'&&progress.scope==='LAST_RECORDED_WORKER_PROGRESS_NOT_LIVENESS_COMPLETION_OR_QUALIFICATION'
      &&progress.phase==='GENERATION_STEP_RECORD'&&progress.stage_status==='RUNNING'
      &&result.currentStage!==null&&progress.stage_id===result.currentStage.id
      &&Number.isSafeInteger(progress.completed_steps)&&progress.completed_steps>=0
      &&Number.isSafeInteger(progress.total_steps)&&progress.total_steps>0&&progress.completed_steps<=progress.total_steps;
    if(observed)result.steps={completed:progress.completed_steps,total:progress.total_steps,
      scope:'RECORDED_GENERATION_STAGE_STEPS_ONLY'};
    return show('running',observed?'determinate':'indeterminate');
  }
  function artifactProvenance(artifact,catalog,run){
    // This association uses committed API identities only. It does not infer a
    // candidate/sequence relationship from filenames or manufacture FASTA.
    const hash=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
    if(!run||typeof run.run_id!=='string'||!run.run_id||!(run.plan_id===null||typeof run.plan_id==='string'&&!!run.plan_id)
      ||!artifact||artifact.run_id!==run.run_id||artifact.plan_id!==run.plan_id
      ||!hash(artifact.artifact_id)||!hash(artifact.sha256)||!Number.isInteger(artifact.bytes)||artifact.bytes<0
      ||!Array.isArray(artifact.bindings)||!Array.isArray(catalog))throw Error('Artifact run/plan identity mismatch');
    const stages=new Set(artifact.bindings.filter(b=>b&&typeof b.stage==='string').map(b=>b.stage));
    const manifests=catalog.filter(row=>row?.kind==='research'&&row.run_id===artifact.run_id&&row.plan_id===artifact.plan_id
      &&hash(row.artifact_id)&&hash(row.sha256)&&Number.isInteger(row.bytes)&&row.bytes>=0&&Array.isArray(row.bindings)
      &&row.bindings.some(b=>b&&stages.has(b.stage)&&b.name==='manifest.json'));
    return{artifact_id:artifact.artifact_id,run_id:artifact.run_id,plan_id:artifact.plan_id,
      bindings:artifact.bindings,sha256:artifact.sha256,bytes:artifact.bytes,
      scientific_qualification:artifact.scientific_qualification,
      same_stage_committed_manifests:manifests.map(row=>({artifact_id:row.artifact_id,sha256:row.sha256,bytes:row.bytes,
        bindings:row.bindings.filter(b=>b&&stages.has(b.stage)&&b.name==='manifest.json')})),
      association_scope:'SAME_RUN_PLAN_AND_STAGE_ONLY',
      candidate_identity_source:'ACTUAL_SHA_VERIFIED_EVALUATION_JSON_IF_PRESENT'};
  }
  function artifactLabel(kind,language){
    const labels={sequence:['FASTA 配列','FASTA sequence'],structure:['構造','Structure'],research:['研究・評価ファイル','Research / evaluation file'],log:['実行ログ','Execution log']};
    return (labels[kind]||['成果物','Artifact'])[language==='en'?1:0];
  }
  const MAX_EVALUATION_BYTES=2*1024*1024;
  function isEvaluation(artifact){
    return artifact?.kind==='research'&&Array.isArray(artifact.bindings)&&artifact.bindings.some(row=>{
      if(typeof row.name!=='string')return false;
      const name=row.name.split(/[\\/]/).pop().toLowerCase();
      return /^(?:evaluation|assessment|score|scores|structure-qa|confidence_input_model_0)\.json$/.test(name)||/^(?:evaluation|assessment|score|scores)-.+\.json$/.test(name);
    });
  }
  async function verifyEvaluation(packet,artifact){
    if(!packet||packet.artifact_id!==artifact?.artifact_id||packet.run_id!==artifact.run_id
      ||packet.sha256!==artifact.sha256||packet.bytes!==artifact.bytes||!/^[0-9a-f]{64}$/.test(packet.sha256)
      ||!Number.isInteger(packet.bytes)||packet.bytes<1||packet.bytes>MAX_EVALUATION_BYTES
      ||packet.scope!=='READ_ONLY_ACTUAL_EVALUATION_NO_REQUALIFICATION'
      ||typeof packet.data_base64!=='string'||packet.data_base64.length!==4*Math.ceil(packet.bytes/3)
      ||!/^[A-Za-z0-9+/]*={0,2}$/.test(packet.data_base64))throw Error('Invalid bounded evaluation reply');
    const binary=atob(packet.data_base64),raw=Uint8Array.from(binary,c=>c.charCodeAt(0));
    if(raw.length!==packet.bytes)throw Error('Evaluation byte count changed');
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),n=>n.toString(16).padStart(2,'0')).join('');
    if(digest!==packet.sha256)throw Error('Evaluation SHA256 verification failed');
    const value=new TextDecoder('utf-8',{fatal:true}).decode(raw);
    JSON.parse(value); // Validate syntax only. Never interpret a quality/schema success.
    return value;
  }
  return{facts,activity,artifactProvenance,artifactLabel,isEvaluation,verifyEvaluation,MAX_EVALUATION_BYTES};
});
