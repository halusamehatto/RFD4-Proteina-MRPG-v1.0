'use strict';
// Reported global scalars only; no model, file/network I/O or qualification.
(function(root,factory){
  const evidence=typeof module==='object'&&module.exports?require('./run_evidence.js'):root.MRPGRunEvidence;
  const api=factory(evidence);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else Object.defineProperty(root,'MRPGStructureMetrics',{value:Object.freeze(api),writable:false});
})(typeof globalThis==='object'?globalThis:this,function(evidence){
  const SCOPE='READ_ONLY_REPORTED_STRUCTURE_METRICS_NO_SCIENTIFIC_REQUALIFICATION';
  const PRIMARY=Object.freeze([
    ['confidence_score','Confidence'],['ptm','pTM'],['iptm','ipTM'],
    ['complex_plddt','pLDDT (global reported value)'],['complex_pde','PDE (global reported value)']
  ]);
  const OPTIONAL=Object.freeze([
    ['complex_iplddt','Interface pLDDT'],['complex_ipde','Interface PDE'],
    ['ligand_iptm','Ligand ipTM'],['protein_iptm','Protein ipTM']
  ]);
  const id=value=>typeof value==='string'&&value.length>0&&value.length<=256;
  const sha=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
  function confidenceNames(artifact){
    const values=[artifact.path,artifact.filename,artifact.name,
      ...(Array.isArray(artifact.bindings)?artifact.bindings.map(row=>row?.name):[])];
    return [...new Set(values.filter(value=>typeof value==='string'&&value.length<=4096)
      .map(value=>value.split(/[\\/]/).pop())
      .filter(value=>value==='confidence_input_model_0.json'))];
  }
  function metric(definition,data,recognized,source){
    const [field,label]=definition,has=recognized&&Object.hasOwn(data,field),value=has?data[field]:null;
    const reported=has&&typeof value==='number'&&Number.isFinite(value)&&value>=0;
    return Object.freeze({field,label,status:reported?'REPORTED':'UNKNOWN',value:reported?value:null,
      unit:'UNKNOWN',value_representation:'RAW_PRODUCER_NUMBER_NO_CONVERSION',
      reason:reported?'REPORTED_IN_VERIFIED_SOURCE_UNITS_NOT_DECLARED':
        !recognized?'UNRECOGNIZED_CONFIDENCE_DOCUMENT':!has?'FIELD_NOT_REPORTED':'NOT_FINITE_NONNEGATIVE_NUMBER',
      applicability:'UNKNOWN',applicability_reason:'NO_CHAIN_APPLICABILITY_INFERENCE',source});
  }
  async function read(packet,artifact){
    if(!artifact||artifact.kind!=='research'||!sha(artifact.artifact_id)||!id(artifact.run_id)
      ||!(artifact.plan_id===null||id(artifact.plan_id))||!sha(artifact.sha256)
      ||!Number.isSafeInteger(artifact.bytes)||artifact.bytes<1||!packet
      ||packet.plan_id!==artifact.plan_id)throw Error('Structure metrics catalog identity mismatch');
    if(!evidence||typeof evidence.verifyEvaluation!=='function')throw Error('Existing evaluation verifier is required');
    // Existing verifier binds artifact/run/SHA/bytes/scope and checks actual raw bytes.
    // The additional plan identity check above also applies to imported null plans.
    const raw=await evidence.verifyEvaluation(packet,artifact);
    const data=JSON.parse(raw); // Never read packet.data as a separately trusted representation.
    const names=confidenceNames(artifact);
    const recognized=names.length>0&&data!==null&&typeof data==='object'&&!Array.isArray(data);
    const source=Object.freeze({artifact_id:artifact.artifact_id,run_id:artifact.run_id,
      plan_id:artifact.plan_id,sha256:artifact.sha256,bytes:artifact.bytes,
      logical_names:Object.freeze(names),reader:'artifacts.evaluation',
      binding:'EXACT_SELECTED_CATALOG_ARTIFACT_RUN_PLAN_SHA_BYTES'});
    const metrics=Object.freeze(PRIMARY.map(def=>metric(def,data,recognized,source)));
    const optional_metrics=Object.freeze(OPTIONAL.map(def=>metric(def,data,recognized,source)));
    const reported=metrics.filter(value=>value.status==='REPORTED').length;
    return Object.freeze({raw,scope:SCOPE,status:reported===PRIMARY.length?'REPORTED':reported?'PARTIAL':'UNKNOWN',
      document_kind:recognized?'BOLTZ_CONFIDENCE_REPORTED_GLOBAL_SCALARS':'UNKNOWN_SCHEMA',
      scientific_qualification:'UNQUALIFIED',source,metrics,optional_metrics,
      qm_mm:Object.freeze({status:'NOT_EVALUATED',value:null,unit:'UNKNOWN',source:null,
        computation_started:false,reason:'NO_QM_MM_EVALUATION_ARTIFACT_OR_COMPUTATION'}),
      relationship_to_displayed_structure:'NOT_ESTABLISHED_BY_THIS_GLOBAL_SCALAR_READER',
      interpretation:'GLOBAL_REPORTED_SCALARS_ONLY_NO_THRESHOLDS_PER_RESIDUE_MAPPING_OR_SUCCESS_INFERENCE'});
  }
  return{read,SCOPE};
});
