/* Nova voice assistant: one interface, four engines.
   engine "artifact"  – Claude artifact runtime: dictation + Claude (sample, with tools) + tts. No keys.
   engine "gemini"    – Gemini Live API over WebSocket, ephemeral token from your server (cfg.tokenUrl).
   engine "realtime"  – self-hosted full-duplex server speaking OpenAI-Realtime-style events
                        (Kyutai Unmute at /v1/realtime, or a Nemotron/Moshi gateway you run on a GPU).
   engine "claude"    – browser speech recognition + speech synthesis + your /api/claude proxy.
   All engines share the same tools, so the assistant can drive the catalog and the listing flow. */
(function(){
"use strict";
const b64FromBytes=u8=>{let s="";for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(s)};
const bytesFromB64=b=>{const s=atob(b),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u};
const f32ToPcm16=f=>{const o=new Int16Array(f.length);for(let i=0;i<f.length;i++){const v=Math.max(-1,Math.min(1,f[i]));o[i]=v<0?v*0x8000:v*0x7fff}return o};
const pcm16ToF32=u8=>{const i16=new Int16Array(u8.buffer,u8.byteOffset,u8.byteLength>>1),o=new Float32Array(i16.length);for(let i=0;i<i16.length;i++)o[i]=i16[i]/0x8000;return o};

/* Microphone → 16-bit PCM chunks at a chosen rate (AudioWorklet, no libraries) */
async function startMic(rate,onChunk){
  const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
  const ctx=new AudioContext({sampleRate:rate});
  const code=`class P extends AudioWorkletProcessor{constructor(){super();this.b=[];this.n=0}process(i){const c=i[0][0];if(c){this.b.push(new Float32Array(c));this.n+=c.length;if(this.n>=${Math.round(rate/10)}){const o=new Float32Array(this.n);let k=0;for(const x of this.b){o.set(x,k);k+=x.length}this.port.postMessage(o,[o.buffer]);this.b=[];this.n=0}}return true}}registerProcessor("nova-mic",P)`;
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code],{type:"text/javascript"})));
  const node=new AudioWorkletNode(ctx,"nova-mic");node.port.onmessage=e=>onChunk(f32ToPcm16(e.data));
  ctx.createMediaStreamSource(stream).connect(node);
  return ()=>{stream.getTracks().forEach(t=>t.stop());ctx.close()};
}
/* Gapless PCM playback queue that can be flushed on barge-in */
function player(rate){const ctx=new AudioContext({sampleRate:rate});let t=0,srcs=[];
  return{play(f32){const b=ctx.createBuffer(1,f32.length,rate);b.copyToChannel(f32,0);const s=ctx.createBufferSource();s.buffer=b;s.connect(ctx.destination);t=Math.max(t,ctx.currentTime+0.03);s.start(t);t+=b.duration;srcs.push(s);s.onended=()=>{srcs=srcs.filter(x=>x!==s)}},
    flush(){srcs.forEach(s=>{try{s.stop()}catch(e){}});srcs=[];t=0},close(){this.flush();ctx.close()}}}

/* Tool schema shared by every engine. tools = {name:{description, params, run(args)}} */
const toGemini=tools=>[{functionDeclarations:Object.entries(tools).map(([name,t])=>({name,description:t.description,parameters:{type:"OBJECT",properties:Object.fromEntries(Object.entries(t.params||{}).map(([k,v])=>[k,{type:"STRING",description:v}])),required:[]}}))}];
const toJsonSchema=t=>({type:"object",properties:Object.fromEntries(Object.entries(t.params||{}).map(([k,v])=>[k,{type:"string",description:v}]))});
const toAnthropic=tools=>Object.entries(tools).map(([name,t])=>({name,description:t.description,input_schema:toJsonSchema(t)}));
async function runTool(tools,name,args){const t=tools[name];if(!t)return{error:"unknown tool "+name};try{return{result:await t.run(args||{})}}catch(e){return{error:String(e&&e.message||e)}}}
/* Engines without native tool calls use action tags: the model writes [[tool_name {"arg":"value"}]] */
const TAG=/\[\[(\w+)\s*(\{[^\]]*\})?\]\]/g;
const tagInstructions=tools=>"\nTo act on the page, write a tag on its own like [[tool_name {\"arg\":\"value\"}]]. Tools: "+Object.entries(tools).map(([n,t])=>`${n}(${Object.keys(t.params||{}).join(", ")}): ${t.description}`).join("; ");

class Base{constructor(o){Object.assign(this,o);this.state="idle"}
  set(s,why){this.state=s;this.onState&&this.onState(s,why)}
  say(role,text,final){this.onTranscript&&this.onTranscript(role,text,final)}}

/* ── 1. Claude artifact runtime ─────────────────────────────── */
class ArtifactEngine extends Base{
  static async available(){if(!window.claude||!window.claude.use)return false;const t=new Promise(r=>setTimeout(()=>r([null,null]),8000));const [d,s]=await Promise.race([Promise.all([window.claude.use("dictation"),window.claude.use("sample")]),t]);return !!s}
  async open(){[this.d,this.s,this.t]=await Promise.all(["dictation","sample","tts"].map(n=>window.claude.use(n)));this.history=[];
    if(this.d){this.d.onPartial(({text})=>this.say("user",text,false));
    this.d.onFinal(({text})=>{if(text&&text.trim()){this.say("user",text,true);this.ask(text)}});
    this.d.onState(({state,reason})=>{if(state==="idle"&&this.state==="listening")this.set("idle",reason)})}}
  start(){if(!this.d)throw new Error("Voice input isn't available here; type instead.");this.set("listening");return this.d.start().catch(e=>{this.set("idle",e&&e.code);throw e})}
  async stop(){try{this.d&&await this.d.stop()}catch(e){}this.t&&this.t.stop&&this.t.stop();this.set("idle")}
  async ask(text){this.history.push({role:"user",content:text});this.set("thinking");
    const tools=Object.entries(this.tools).map(([name,t])=>({name,description:t.description,inputSchema:toJsonSchema(t),execute:async a=>(await runTool(this.tools,name,a))}));
    try{const msgs=this.history.slice(-11).map(m=>({...m}));msgs[0]={role:"user",content:this.system+"\n\nVisitor: "+msgs[0].content};
      const r=await this.s(msgs,{tools,cache:false,modelTier:"quick"});const reply=(r.text||"").trim();
      this.history.push({role:"assistant",content:reply});this.say("assistant",reply,true);
      if(this.t&&reply){this.set("speaking");try{await this.t.speak(reply.slice(0,1900))}catch(e){}}
    }catch(e){this.say("assistant","Sorry, I couldn't answer that just now.",true)}
    this.set("idle")}
  typed(text){this.say("user",text,true);return this.ask(text)}
}

/* ── 2. Gemini Live (bidirectional audio) ───────────────────── */
class GeminiEngine extends Base{
  async open(){const r=await fetch(this.cfg.tokenUrl,{method:"POST"});if(!r.ok)throw new Error("token "+r.status);const {token}=await r.json();
    const url=(this.cfg.wsUrl||"wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained")+"?access_token="+encodeURIComponent(token);
    this.out=player(this.cfg.outRate||24000);
    await new Promise((res,rej)=>{const ws=this.ws=new WebSocket(url);
      ws.onopen=()=>ws.send(JSON.stringify({setup:{model:"models/"+(this.cfg.model||"gemini-3.8-live"),generationConfig:{responseModalities:["AUDIO"]},systemInstruction:{parts:[{text:this.system}]},tools:toGemini(this.tools),inputAudioTranscription:{},outputAudioTranscription:{}}}));
      ws.onerror=()=>rej(new Error("Gemini Live connection failed"));
      ws.onclose=e=>{this.set("idle","closed "+e.code);this.stopMic&&this.stopMic()};
      ws.onmessage=async ev=>{const m=JSON.parse(typeof ev.data==="string"?ev.data:await ev.data.text());
        if(m.setupComplete)res();
        const sc=m.serverContent;
        if(sc){if(sc.interrupted)this.out.flush();
          (sc.modelTurn&&sc.modelTurn.parts||[]).forEach(p=>{if(p.inlineData&&/audio/.test(p.inlineData.mimeType||"")){this.set("speaking");this.out.play(pcm16ToF32(bytesFromB64(p.inlineData.data)))}});
          if(sc.inputTranscription&&sc.inputTranscription.text)this.say("user",sc.inputTranscription.text,!!sc.turnComplete);
          if(sc.outputTranscription&&sc.outputTranscription.text)this.say("assistant",sc.outputTranscription.text,false);
          if(sc.turnComplete){this.say("assistant","",true);this.set("listening")}}
        if(m.toolCall){const functionResponses=[];for(const c of m.toolCall.functionCalls||[])functionResponses.push({id:c.id,name:c.name,response:await runTool(this.tools,c.name,c.args)});ws.send(JSON.stringify({toolResponse:{functionResponses}}))}
        if(m.goAway)this.say("system","Session ending soon",true)}})}
  async start(){this.stopMic=await startMic(this.cfg.inRate||16000,pcm=>{if(this.ws&&this.ws.readyState===1)this.ws.send(JSON.stringify({realtimeInput:{audio:{mimeType:"audio/pcm;rate="+(this.cfg.inRate||16000),data:b64FromBytes(new Uint8Array(pcm.buffer))}}}))});this.set("listening")}
  async stop(){this.stopMic&&this.stopMic();this.stopMic=null;if(this.ws&&this.ws.readyState===1)this.ws.send(JSON.stringify({realtimeInput:{audioStreamEnd:true}}));this.set("idle")}
  typed(text){this.say("user",text,true);this.ws.send(JSON.stringify({realtimeInput:{text}}))}
  close(){this.stop();this.ws&&this.ws.close();this.out&&this.out.close()}
}

/* ── 3. Self-hosted full-duplex (Unmute / Nemotron / Moshi gateway) ─ */
class RealtimeEngine extends Base{
  async open(){const c=this.cfg;this.buf="";this.out=player(c.outRate||24000);
    /* Audio codec hooks. Default is raw PCM16; Unmute expects Opus at 24 kHz, so pass encode/decode from an Opus library there. */
    this.enc=c.encode||(i16=>b64FromBytes(new Uint8Array(i16.buffer)));this.dec=c.decode||(b=>pcm16ToF32(bytesFromB64(b)));
    await new Promise((res,rej)=>{const ws=this.ws=new WebSocket(c.wsUrl,["realtime"]);
      ws.onopen=()=>{ws.send(JSON.stringify({type:"session.update",session:{instructions:this.system+tagInstructions(this.tools),voice:c.voice,allow_recording:false}}));res()};
      ws.onerror=()=>rej(new Error("voice server unreachable"));ws.onclose=()=>{this.set("idle","closed");this.stopMic&&this.stopMic()};
      ws.onmessage=ev=>{const m=JSON.parse(ev.data);
        if(m.type==="response.audio.delta"){this.set("speaking");this.out.play(this.dec(m.delta))}
        else if(m.type==="conversation.item.input_audio_transcription.delta")this.say("user",m.delta,false);
        else if(m.type==="response.text.delta"){this.buf+=m.delta;this.say("assistant",m.delta.replace(TAG,""),false);this.flushTags()}
        else if(m.type==="unmute.interrupted_by_vad"||m.type==="input_audio_buffer.speech_started")this.out.flush();
        else if(m.type==="response.created"&&m.response&&m.response.status==="completed"){this.say("assistant","",true);this.buf="";this.set("listening")}
        else if(m.type==="error"&&m.error&&m.error.type==="fatal")this.say("system",m.error.message||"Voice server error",true)}})}
  flushTags(){let m;TAG.lastIndex=0;while((m=TAG.exec(this.buf))){let a={};try{a=m[2]?JSON.parse(m[2]):{}}catch(e){}runTool(this.tools,m[1],a)}this.buf=this.buf.replace(TAG,"")}
  async start(){this.stopMic=await startMic(this.cfg.inRate||24000,pcm=>{if(this.ws.readyState===1)this.ws.send(JSON.stringify({type:"input_audio_buffer.append",audio:this.enc(pcm)}))});this.set("listening")}
  async stop(){this.stopMic&&this.stopMic();this.stopMic=null;this.set("idle")}
  typed(text){this.say("user",text,true);this.say("system","This voice server takes speech only.",true)}
  close(){this.stop();this.ws&&this.ws.close();this.out&&this.out.close()}
}

/* ── 4. Browser speech + Claude via your proxy (works with any model behind it) ─ */
class ClaudeProxyEngine extends Base{
  async open(){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;this.history=[];
    if(SR){const r=this.rec=new SR();r.interimResults=true;r.continuous=false;r.lang=this.cfg.lang||"en-US";
      r.onresult=e=>{const x=e.results[e.results.length-1];this.say("user",x[0].transcript,x.isFinal);if(x.isFinal)this.ask(x[0].transcript)};
      r.onend=()=>{if(this.state==="listening")this.set("idle")}}}
  start(){if(!this.rec)throw new Error("Speech recognition isn't available in this browser; type instead.");speechSynthesis.cancel();this.rec.start();this.set("listening")}
  async stop(){this.rec&&this.rec.stop();speechSynthesis.cancel();this.set("idle")}
  async ask(text){this.history.push({role:"user",content:text});this.set("thinking");let reply="",said=[];
    try{for(let turn=0;turn<5;turn++){
      const r=await fetch(this.cfg.claudeUrl||"/api/claude",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({system:this.system,messages:this.history.slice(-16),tools:toAnthropic(this.tools)})});
      if(!r.ok)throw new Error("proxy "+r.status);const m=await r.json();this.history.push({role:"assistant",content:m.content});
      const uses=(m.content||[]).filter(b=>b.type==="tool_use");const t=(m.content||[]).filter(b=>b.type==="text").map(b=>b.text).join(" ").trim();if(t)said.push(t);reply=said.join(" ");
      if(!uses.length)break;
      const results=[];for(const u of uses)results.push({type:"tool_result",tool_use_id:u.id,content:JSON.stringify(await runTool(this.tools,u.name,u.input))});
      this.history.push({role:"user",content:results})}
    }catch(e){reply="Sorry, I couldn't reach the assistant."}
    this.say("assistant",reply,true);
    if(reply&&window.speechSynthesis){this.set("speaking");const u=new SpeechSynthesisUtterance(reply);u.onend=()=>this.set("idle");speechSynthesis.speak(u)}else this.set("idle")}
  typed(text){this.say("user",text,true);return this.ask(text)}
}

/* Pick an engine: explicit config first, then the artifact runtime, then the Claude proxy. */
window.NovaVoice={async create(opts){const cfg=Object.assign({},window.NOVA_VOICE||{},opts.cfg||{});const o=Object.assign({},opts,{cfg});
    let E={gemini:GeminiEngine,realtime:RealtimeEngine,claude:ClaudeProxyEngine,artifact:ArtifactEngine}[cfg.engine];
    if(!E)E=(await ArtifactEngine.available().catch(()=>false))?ArtifactEngine:(cfg.claudeUrl?ClaudeProxyEngine:null);
    if(!E)return null;const e=new E(o);e.kind=cfg.engine||(E===ArtifactEngine?"artifact":"claude");await e.open();return e}};
})();
