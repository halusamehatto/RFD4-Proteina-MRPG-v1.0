'use strict';
// Displays hash-verified committed coordinates with the bundled 3Dmol renderer.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
  else Object.defineProperty(root,'MRPGMoleculeViewer',{value:Object.freeze(api),writable:false});
})(typeof globalThis==='object'?globalThis:this,function(){
  const MAX_BYTES=2*1024*1024;
  async function decodeVerified(packet, expected){
    const expectedId=typeof expected==='string'?expected:expected?.artifact_id;
    if(!packet||packet.artifact_id!==expectedId||!['pdb','cif'].includes(packet.format)
      ||!/^[0-9a-f]{64}$/.test(packet.sha256)||!Number.isInteger(packet.bytes)
      ||packet.bytes<1||packet.bytes>MAX_BYTES||typeof packet.data_base64!=='string'
      ||packet.data_base64.length!==4*Math.ceil(packet.bytes/3)
      ||!/^[A-Za-z0-9+/]*={0,2}$/.test(packet.data_base64))throw Error('Invalid bounded structure reply');
    // Actual UI reads bind the response to the selected committed catalog.
    if(typeof expected!=='string'&&(!expected||typeof expected!=='object'||Array.isArray(expected)
      ||expected.kind!=='structure'||typeof expected.run_id!=='string'||!expected.run_id
      ||!(expected.plan_id===null||typeof expected.plan_id==='string'&&!!expected.plan_id)
      ||!/^[0-9a-f]{64}$/.test(expected.sha256)||!Number.isInteger(expected.bytes)
      ||expected.bytes<1||expected.bytes>MAX_BYTES||packet.run_id!==expected.run_id
      ||packet.plan_id!==expected.plan_id||packet.sha256!==expected.sha256||packet.bytes!==expected.bytes
      ||packet.scope!=='READ_ONLY_COMMITTED_COORDINATES_NO_SCIENTIFIC_REQUALIFICATION'))
      throw Error('Structure catalog identity mismatch');
    const binary=atob(packet.data_base64),raw=Uint8Array.from(binary,c=>c.charCodeAt(0));
    if(raw.length!==packet.bytes)throw Error('Structure byte count changed');
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),n=>n.toString(16).padStart(2,'0')).join('');
    if(digest!==packet.sha256)throw Error('Structure SHA256 verification failed');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(raw);
    if(text.includes('\0'))throw Error('Invalid text coordinates');
    return text;
  }
  class SelectionController{
    constructor({load,render,error=()=>{},valid=()=>true}){this.load=load;this.render=render;this.error=error;this.valid=valid;this.generation=0;}
    clear(){this.generation++;}
    async select(id,token,artifact=null){
      const expected=artifact===null?id:{artifact_id:artifact.artifact_id,kind:artifact.kind,
        run_id:artifact.run_id,plan_id:artifact.plan_id,sha256:artifact.sha256,bytes:artifact.bytes};
      const generation=++this.generation;
      const current=()=>generation===this.generation&&this.valid(token);
      try{
        if(!current())return false;
        const packet=await this.load(id);
        if(!current())return false;
        const text=await decodeVerified(packet,expected);
        if(!current())return false;
        await this.render(packet,text,current);
        return current();
      }catch(error){if(current())this.error(error);return false;}
    }
  }
  function mount(root,{load,valid,words=(ja,en)=>ja,library=()=>globalThis.$3Dmol||globalThis['3Dmol']}){
    const node=id=>root.querySelector('#'+id),select=node('structure-artifact'),frames=node('structure-frame');
    const style=node('structure-style'),canvas=node('molecule-canvas'),status=node('structure-status');
    let viewer=null,items=[],token=null,signature='',loaded=null,frameGeneration=0;
    const say=value=>{status.textContent=String(value);};
    const controller=new SelectionController({load,valid,error(error){
      loaded=null;if(viewer){viewer.clear();viewer.render();}
      say(words('構造の表示に失敗しました。','Structure rendering failed. ')+(error.message||String(error)));
    },render:async(packet,text,current)=>{
      const mol=library();if(!mol||typeof mol.createViewer!=='function')throw Error('Offline molecular renderer is unavailable');
      if(!viewer)viewer=mol.createViewer(canvas,{backgroundColor:'white',antialias:true});
      viewer.clear();
      const model=viewer.addModelsAsFrames(text,packet.format,{doAssembly:false});
      const atoms=model.selectedAtoms({}),count=viewer.getNumFrames();
      if(!atoms.length||atoms.length>50000||!Number.isInteger(count)||count<1||count>128
        ||atoms.some(a=>![a.x,a.y,a.z].every(Number.isFinite)))throw Error('Unsupported atom/model count or coordinates');
      if(!current()){viewer.clear();return;}
      frames.replaceChildren();
      for(let i=0;i<count;i++){const option=document.createElement('option');option.value=String(i);
        option.textContent=words('モデル ','Model ')+(i+1);frames.append(option);}
      frames.disabled=count<2;
      loaded={packet,current,atoms:atoms.length};applyStyle();
      viewer.resize();viewer.zoomTo();viewer.render();
      say(`${atoms.length.toLocaleString()} atoms · ${count} models · ${packet.scientific_qualification} · SHA256 ${packet.sha256}`);
    }});
    function applyStyle(){
      if(!viewer||!loaded||!loaded.current())return;
      viewer.setStyle({},{});
      if(style.value==='stick')viewer.setStyle({},{stick:{radius:0.15,colorscheme:'Jmol'}});
      else if(style.value==='sphere')viewer.setStyle({},{sphere:{scale:0.35,colorscheme:'Jmol'}});
      else{viewer.setStyle({},{cartoon:{color:'spectrum'}});viewer.addStyle({hetflag:true},{stick:{radius:0.15,colorscheme:'Jmol'}});}
      viewer.render();
    }
    async function choose(id){
      const artifact=items.find(item=>item.artifact_id===id);
      if(!artifact||!valid(token))return false;
      select.value=id;loaded=null;say(words('ハッシュを確認して構造を読み込み中…','Verifying and loading committed coordinates…'));
      return controller.select(id,token,artifact);
    }
    select.addEventListener('change',()=>choose(select.value));style.addEventListener('change',applyStyle);
    frames.addEventListener('change',async()=>{
      const current=loaded,frame=Number(frames.value),generation=++frameGeneration;
      if(!current||!current.current()||!Number.isInteger(frame)||frame<0||frame>=viewer.getNumFrames())return;
      await viewer.setFrame(frame);
      if(generation===frameGeneration&&loaded===current&&current.current())viewer.render();
    });
    node('structure-fit').addEventListener('click',()=>{if(viewer&&loaded?.current()){viewer.zoomTo();viewer.render();}});
    const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>{
      if(viewer&&!root.hidden&&loaded?.current()&&canvas.clientWidth>0){viewer.resize();viewer.render();}
    }):null;
    observer?.observe(canvas);
    function clear(){controller.clear();frameGeneration++;items=[];token=null;signature='';loaded=null;root.hidden=true;
      select.replaceChildren();frames.replaceChildren();say('');if(viewer){viewer.clear();viewer.render();}}
    function setArtifacts(artifacts,nextToken){
      const structures=artifacts.filter(a=>a.kind==='structure');
      const next=JSON.stringify(structures.map(a=>[a.artifact_id,a.sha256]));
      if(next===signature&&token&&valid(token))return;
      clear();items=structures;token=nextToken;signature=next;root.hidden=!items.length;
      for(const artifact of items){const option=document.createElement('option');option.value=artifact.artifact_id;
        option.textContent=artifact.bindings.map(b=>`${b.stage} / ${b.name}`).join(', ');select.append(option);}
      if(items.length)say(words('構造を選択して表示してください。','Choose a committed structure to display.'));
    }
    return Object.freeze({clear,setArtifacts,select:choose});
  }
  return {decodeVerified,SelectionController,mount,MAX_BYTES};
});
