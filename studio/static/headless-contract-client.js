/* One transparent transport for Studio Scene's shared native HTTP endpoints. */
(function(root){
  'use strict';
  const BOOT='/api/headless/discovery/contract',HEADER='X-Trazo-Contract';
  const RETRY=new Set(['CONTRACT_REQUIRED','CONTRACT_INVALID','CONTRACT_EXPIRED','CONTRACT_STALE']);
  let receipt=null,expires=0,pending=null;
  const responses=new WeakMap();
  async function bootstrap(){
    const response=await root.fetch(BOOT,{cache:'no-store'});
    if(!response.ok)throw new Error('Could not load the current Headless contract.');
    const boot=await response.json();
    if(!boot.manifest||typeof boot.manifest.guide!=='string'||typeof boot.contract_digest!=='string'||typeof boot.challenge!=='string')throw new Error('Incomplete Headless contract.');
    const ack=await root.fetch(BOOT+'/ack',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge:boot.challenge,contract_digest:boot.contract_digest}),cache:'no-store'});
    if(!ack.ok)throw new Error('Could not acknowledge the current Headless contract.');
    const data=await ack.json();
    if(typeof data.receipt!=='string'||data.contract_digest!==boot.contract_digest||!Number.isFinite(data.expires_in_seconds)||data.expires_in_seconds<=0)throw new Error('Invalid Headless contract receipt.');
    receipt=Object.freeze({token:data.receipt,digest:data.contract_digest});expires=Date.now()+Math.max(0,data.expires_in_seconds-5)*1000;
    return receipt;
  }
  async function current(){
    if(receipt&&Date.now()<expires)return receipt;
    if(!pending)pending=bootstrap().finally(()=>{pending=null;});
    return pending;
  }
  async function send(path,options={}){
    if(typeof path!=='string'||!path.startsWith('/api/headless/'))throw new Error('Only local Headless routes are accepted.');
    const abort=()=>{if(options.signal?.aborted)throw new DOMException('Cancelled','AbortError');};
    async function attempt(session){abort();const headers=new Headers(options.headers||{});headers.set(HEADER,session.token);const response=await root.fetch(path,{...options,headers});responses.set(response,session.digest);return response;}
    abort();let token=await current();let response=await attempt(token);
    // Only an explicit contract rejection is safe to retry. Network failures,
    // ordinary validation errors and uncertain edits are never retried here.
    if(response.status===428||response.status===409){
      let code;try{code=(await response.clone().json()).detail?.code;}catch{}
      if(RETRY.has(code)){
        if(receipt===token){receipt=null;expires=0;}
        abort();token=await current();response=await attempt(token);
      }
    }
    return response;
  }
  // Optional delivery receipt validation, without changing historical transport
  // behavior or retaining tokens in a response receipt. Every response is bound
  // to the digest of the session that actually admitted the request (incl retry).
  function contractEvidence(response,{publicRead=false}={}){
    const expected=responses.get(response);
    if(!expected||!response.ok)throw new Error('No acknowledged native response available.');
    const mode=response.headers.get('X-Trazo-Contract-Mode'),digest=response.headers.get('X-Trazo-Contract-Digest');
    if(publicRead&&mode===null&&digest===null)return Object.freeze({mode:'public',digest:null});
    if(mode==='legacy'&&digest===null)return Object.freeze({mode:'legacy',digest:null});
    if(mode!=='required'||!/^[a-f0-9]{64}$/.test(digest)||digest!==expected)throw new Error('Native response contract digest does not match the acknowledged contract.');
    return Object.freeze({mode,digest});
  }
  root.TrazoHeadless=Object.freeze({fetch:send,contractEvidence});
})(globalThis);
