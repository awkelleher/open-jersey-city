import type { Preview, Proposal } from './buildingPreview';
import './notes.css';
import { CONFIG } from './config';

export interface Pin {
  place:string; mode:string; target?:string;
  lat?:number; lon?:number; heading?:number; height?:number;
}
interface Note { id:string; pin:Pin; date:string; text:string; photo?:string; proposal?:Proposal }
async function storeNote(action:'list'|'put'|'delete',note?:Note):Promise<Note[]> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('brookline-field-notes',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('notes',{keyPath:'id'});
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result, tx=db.transaction('notes',action==='list'?'readonly':'readwrite');
      const store=tx.objectStore('notes');
      if(action==='put')store.put(note!);
      if(action==='delete')store.delete(note!.id);
      const all=store.getAll();
      tx.oncomplete=()=>{db.close();resolve(all.result.reverse());};
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  });
}

// Decode only pixels, honor orientation and never keep the source filename or EXIF.
async function cleanPhoto(file:File){
  if(!/^image\/(jpeg|png|webp)$/i.test(file.type)||file.size>24*1024*1024)throw Error();
  const image=await createImageBitmap(file,{imageOrientation:'from-image'});
  try{
    const c=document.createElement('canvas'),scale=Math.min(1,2048/Math.max(image.width,image.height));
    c.width=Math.max(1,Math.round(image.width*scale));c.height=Math.max(1,Math.round(image.height*scale));
    const ctx=c.getContext('2d')!;
    ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);
    const url=c.toDataURL('image/jpeg',.88);
    if(!url.startsWith('data:image/jpeg;base64,'))throw Error();
    return url;
  }finally{image.close();}
}
export function fieldNotes(locate:()=>Pin,inspect:()=>void,active:()=>boolean,preview:(id:string)=>Preview|undefined){
  const dock=document.createElement('div');
  dock.id='field-tools';
  dock.innerHTML='<button id="inspect-place" title="Inspect the center of the view (I)">Inspect</button><button id="add-note" title="Leave a note (N)">＋ Leave a note</button>';
  const aim=document.createElement('span');aim.id='field-aim';aim.ariaHidden='true';
  const dialog=document.createElement('dialog');dialog.id='field-note';
  dialog.setAttribute('aria-labelledby','note-heading');
  dialog.innerHTML=`
    <header><h2 id="note-heading">Leave a note</h2><button id="finish-note" aria-label="Close">×</button></header>
    <strong id="note-place"></strong><div id="note-pin"></div>
    <details id="proposal"><summary>Explore or edit this building</summary>
      <canvas width="720" height="460" aria-label="Isolated model"></canvas>
      <label>Rotate <input id="orbit" type="range" min="-180" max="180" value="30"></label>
      <label>Height (m) <input id="metres" type="number" min="1" max="150" step=".1"></label>
      <label>Sign sample <input id="shop-name" maxlength="68" placeholder="Storefront name"></label>
      <label>Sign colour <input id="finish" type="color" value="#184538"></label>
      <button id="compare">Show current</button><button id="undo-edit">Reset edits</button>
      <p>Height scales the model. A single modeled sign updates in place. For other buildings, describe where the sample belongs.</p>
    </details>
    <label for="note-text">What did you notice?</label>
    <textarea autofocus id="note-text" maxlength="800" placeholder="The doorway is one bay farther left."></textarea>
    <label class="note-drop" for="note-file">＋ Add or drop a photo<input type="file" id="note-file" accept="image/jpeg,image/png,image/webp"></label>
    <div id="note-image" hidden><img alt="Review your photo"><button id="remove-photo">Remove</button><a download="brookline-photo.jpg">Save clean copy</a></div>
    <p id="photo-advice" hidden>File metadata removed. Check faces, plates, reflections and private interiors yourself. Only share photos you own and want made public.</p>
    <p id="note-status" role="status"></p>
    <footer><button id="save-note">Save on device</button><button id="review-note">Share…</button></footer>
    <details id="share-options"><summary>Export for review</summary>
      <div id="inbox-note" hidden>
        <p>Send this note, map pin and optional photo to the site operator for private review. This does not grant publication rights.</p>
        <label><input id="agree-note" type="checkbox"> I can share this material and have removed personal details.</label>
        <button id="send-note">Send for review</button>
      </div>
      <p>Download the note and photo together. Nothing is sent automatically.</p>
      <button id="export-note">Download note file</button>
      <div id="github-note"><p>GitHub issues are public. Review the note and pin first. Attach the clean copy yourself on GitHub if you want it included.</p>
        <button id="open-issue">Review text on GitHub ↗</button></div>
    </details>
    <details id="my-notes"><summary>Saved on this device</summary><div></div></details>`;
  document.body.append(dock,aim,dialog);
  const el=<T extends HTMLElement=HTMLElement>(s:string)=>dialog.querySelector<T>(s)!;
  const text=el<HTMLTextAreaElement>('textarea'),file=el<HTMLInputElement>('#note-file');
  const status=el('#note-status'),pic=el<HTMLImageElement>('img'),image=el('#note-image');
  const options=el<HTMLDetailsElement>('#share-options'),saved=el<HTMLDetailsElement>('#my-notes');
  let note:Note,dirty=false,token=0,busy=false;
  const edit=el<HTMLDetailsElement>('#proposal'),orbit=el<HTMLInputElement>('#orbit'),height=el<HTMLInputElement>('#metres');
  const title=el<HTMLInputElement>('#shop-name'),finish=el<HTMLInputElement>('#finish');
  let model:Preview|undefined,original=false;
  function refresh(){
    model?.draw(el<HTMLCanvasElement>('canvas'),+orbit.value*Math.PI/180,original?undefined:note.proposal);
    el('#compare').textContent=original?'Show proposal':'Show current';
  }
  function reset(){
    height.value=String(note.proposal?.height??model?.height??0);
    title.value=note.proposal?.sign??'';finish.value=note.proposal?.colour??'#184538';original=false;refresh();
  }
  edit.ontoggle=()=>{
    if(edit.open&&note.pin.target){model??=preview(note.pin.target);if(!model){edit.hidden=true;return}reset()}
  };
  orbit.oninput=refresh;
  el('#compare').onclick=()=>{original=!original;refresh()};
  el('#undo-edit').onclick=()=>{delete note.proposal;dirty=true;el<HTMLInputElement>('#agree-note').checked=false;reset()};
  height.onchange=title.oninput=finish.onchange=()=>{
    if(!model)return;
    if(!height.value||!height.validity.valid)height.value=String(model.height);
    note.proposal={height:+height.value,sign:title.value.trim(),colour:finish.value};
    dirty=true;original=false;el<HTMLInputElement>('#agree-note').checked=false;refresh();
  };
  dialog.onclose=()=>{model?.dispose();model=undefined};
  const showPhoto=()=>{
    image.hidden=el('#photo-advice').hidden=!note.photo;
    if(note.photo){pic.src=note.photo;el<HTMLAnchorElement>('a').href=note.photo;}
    else {pic.removeAttribute('src');el('a').removeAttribute('href');}
  };
  function loading(on:boolean){
    busy=on;
    dialog.querySelectorAll<HTMLButtonElement>('button:not(#finish-note)').forEach(b=>b.disabled=on);
  }
  function show(n:Note){
    el<HTMLInputElement>('#agree-note').checked=false;
    model?.dispose();model=undefined;edit.open=false;edit.hidden=!n.pin.target?.startsWith('bldg-');
    note=n;dirty=false;token++;loading(false);
    text.value=note.text;options.open=saved.open=false;status.textContent='';
    el('#note-place').textContent=note.pin.place;
    const p=note.pin;
    el('#note-pin').textContent=[p.mode,p.lat!=null?p.lat+', '+p.lon:'Illustrative view',p.heading!=null?p.heading+'° heading':'',n.date].filter(Boolean).join(' · ');
    showPhoto();
  }
  const discard=()=>!dirty||window.confirm('Discard the unsaved changes to this note?');
  function list(notes:Note[]){
    const root=el('#my-notes div');root.replaceChildren();
    saved.querySelector('summary')!.textContent='Saved on this device ('+notes.length+')';
    if(!notes.length)root.textContent='No saved notes yet.';
    for(const n of notes){
      const row=document.createElement('div'),open=document.createElement('button'),del=document.createElement('button');
      open.textContent=n.pin.place+' · '+(n.text.slice(0,45)||'Photo');
      open.onclick=()=>{if(discard())show(n);};
      del.textContent='Delete';del.onclick=async()=>{
        if(!confirm('Delete this saved note and its photo?'))return;
        try{list(await storeNote('delete',n));if(note.id===n.id){note.id=String(Date.now());dirty=true;status.textContent='Deleted from this device. Close to discard this copy.';}}
        catch{status.textContent='Could not delete. Try again.';}
      };
      row.append(open,del);root.append(row);
    }
  }
  function open(pin=locate()){
    if(dialog.open)return;
    show({id:String(Date.now()),date:new Date().toISOString().slice(0,10),pin,text:''});
    dialog.showModal();dialog.scrollTop=0;
    void storeNote('list').then(list).catch(()=>{status.textContent='Local storage unavailable. Use Export for review.';});
  }
  function close(){if(discard()){token++;dialog.close();}}
  dialog.oncancel=e=>{e.preventDefault();close();};
  el('#finish-note').onclick=close;
  text.oninput=()=>{el<HTMLInputElement>('#agree-note').checked=false;dirty=true;note.text=text.value;status.textContent='';};
  async function attach(f:File){
    const epoch=++token;
    loading(true);status.textContent='Preparing photo…';
    try{
      const photo=await cleanPhoto(f);if(epoch!==token)return;
      el<HTMLInputElement>('#agree-note').checked=false;note.photo=photo;dirty=true;showPhoto();status.textContent='Photo ready for review.';
    }catch{if(epoch===token)status.textContent='Choose a readable JPEG, PNG or WebP up to 24 MB.';}
    finally{if(epoch===token)loading(false);}
  }
  file.onchange=()=>{if(file.files?.[0])void attach(file.files[0]);file.value='';};
  dialog.ondragover=e=>e.preventDefault();
  dialog.ondrop=e=>{e.preventDefault();const f=e.dataTransfer?.files[0];if(f)void attach(f);};
  dialog.onpaste=e=>{const f=e.clipboardData?.files[0];if(f){e.preventDefault();void attach(f);}};
  el('#remove-photo').onclick=()=>{delete note.photo;dirty=true;showPhoto();status.textContent='';};
  function valid(){
    if(busy)return false;
    if(note.text.trim()||note.photo||note.proposal)return true;
    status.textContent='Add a note or photo first.';text.focus();return false;
  }
  el('#save-note').onclick=async()=>{
    if(!valid())return;
    const snapshot={...note};
    try{list(await storeNote('put',snapshot));
      if(snapshot.id===note.id&&snapshot.text===note.text&&snapshot.photo===note.photo&&snapshot.proposal===note.proposal){
        dirty=false;status.textContent='Saved on this device. It has not been sent.';
      }
    }catch{status.textContent='Storage unavailable or full. Download the note file instead.';options.open=true;}
  };
  el('#review-note').onclick=()=>{if(valid()){options.open=true;options.scrollIntoView({block:'nearest'});}};
  el('#export-note').onclick=()=>{
    if(!valid())return;
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(note)],{type:'application/json'}));
    a.download='brookline-'+note.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  el('#inbox-note').hidden=!import.meta.env.VITE_FIELD_INBOX;
  el('#send-note').onclick=async()=>{
    if(!valid())return;
    if(!el<HTMLInputElement>('#agree-note').checked){status.textContent='Confirm the privacy check before sending.';status.scrollIntoView({block:'nearest'});return;}
    const snapshot={...note},epoch=token;
    loading(true);status.textContent='Sending…';
    try{
      const r=await fetch(import.meta.env.BASE_URL+'field-note',{method:'POST',headers:{'Content-Type':'application/json','X-Field-Note':'1'},
        body:JSON.stringify({...snapshot,consent:true}),signal:AbortSignal.timeout(20000)});
      if(r.status!==201)throw Error();
      if(epoch!==token)return;
      if(snapshot.text===note.text&&snapshot.photo===note.photo&&snapshot.proposal===note.proposal)dirty=false;
      options.open=false;status.textContent='Received for private review. Nothing was published.';
    }catch{if(epoch===token)status.textContent='Could not confirm delivery. Save on this device or download the note.';}
    finally{if(epoch===token){loading(false);status.scrollIntoView({block:'nearest'});}}
  };
  el('#github-note').hidden=!CONFIG.repoUrl;
  el('#open-issue').onclick=()=>{
    if(!valid())return;
    const body=[note.text,'','Recorded '+note.date,JSON.stringify(note.pin),note.proposal?JSON.stringify(note.proposal):"",note.photo?'Attach the reviewed photo separately and specify its license.':''].join('\n');
    window.open(CONFIG.repoUrl+'/issues/new?'+new URLSearchParams({title:'Field note · '+note.pin.place,body}),'_blank','noopener,noreferrer');
  };
  dock.querySelector<HTMLButtonElement>('#add-note')!.onclick=()=>open();
  dock.querySelector<HTMLButtonElement>('#inspect-place')!.onclick=inspect;
  window.addEventListener('keydown',e=>{
    if(dialog.open){e.stopImmediatePropagation();return;}
    if(e.ctrlKey||e.metaKey||e.altKey||e.repeat||!active()||(e.target as HTMLElement).closest('input,textarea,select,[contenteditable]'))return;
    if(e.code==='KeyN'||e.code==='KeyI'){e.preventDefault();e.stopImmediatePropagation();if(e.code==='KeyN')open();else inspect();}
  },true);
  return {open,paused:()=>dialog.open};
}
