import {setStorageOwner} from './storage';
import type {MatrixTransport as ExistingTransport,MatrixSession as ExistingSession} from '../src/core/messaging/MatrixTransport';
import type {RoomMessageEventContent} from 'matrix-js-sdk/lib/@types/events';
import type {EncryptedFile} from 'matrix-js-sdk/lib/@types/media';
import type {MessageEvent} from '../src/core/messaging/MessagingTransport';
import type {NetworkMessage,TransferProgress,TransportState} from './argon-matrix-contract';
import {defaultEfficiency,efficiencyPreferences,MEDIA_POLICY,type EfficiencyPreferences,type MediaMode} from './efficiency-config';
import {attachmentRevision} from './matrix-room-content';
import {boundedMedia,mediaDownloadPath,previewMime,safeFileName,validateFileSize} from './matrix-media';
import {matrixCrypto} from './matrix-crypto';
import {SharedTransfers} from './media-transfers';
import {validateVoice,type VoiceMetadata} from './matrix-voice';
import {validateVideo,type VideoMetadata} from './matrix-video';

export const unavailable=async():Promise<never>=>{throw Error('Эта функция исходного интерфейса пока не подключена к локальному транспорту. Операция не выполнена.');};
type Session=ExistingSession&{baseUrl:string;username:string;cryptoPrefix:string;storageKey:number[];displayName?:string};
export class LocalMatrix {
  core?:ExistingTransport;
  session?:Session;
  private value:TransportState={phase:'disconnected',rooms:[]};
  private listeners=new Set<(value:TransportState)=>void>();
  private rows=new Map<string,NetworkMessage>(); // UI projection only; history/keys remain with Matrix SDK.
  private drafts=new Map<string,string>();
  private replyDrafts=new Map<string,string>();
  private edits=new Map<string,{body:string;revision:string;timestamp:number}>(); // keyed by target event id
  private redactions=new Set<string>();
  private off?:()=>void;
  private timer?:ReturnType<typeof setInterval>;
  private connecting?:Promise<void>;
  private preferences:EfficiencyPreferences={...defaultEfficiency};
  private uploads=new Map<string,AbortController>();
  private transfers=new SharedTransfers<Blob,TransferProgress>();
  private mediaCache=new Map<string,{blob:Blob;size:number}>();
  private mediaCacheBytes=0;
  snapshot=()=>this.value;
  subscribe=(listener:(value:TransportState)=>void)=>{this.listeners.add(listener);listener(this.value);return()=>{this.listeners.delete(listener)}};
  private emit(patch:Partial<TransportState>={}){this.value={...this.value,...patch};for(const fn of this.listeners)fn(this.value)}
  private ingest(event:MessageEvent){
    if(!event.eventId||event.eventId.startsWith('~'))return;
    if(event.redactionTarget){
      this.redactions.add(event.redactionTarget);
      this.rows.delete(event.redactionTarget);
      this.edits.delete(event.redactionTarget);
      return;
    }
    if(event.editTarget){
      const existing=this.edits.get(event.editTarget);
      if(existing&&existing.timestamp>event.timestamp)return;
      this.edits.set(event.editTarget,{body:event.body,revision:event.eventId,timestamp:event.timestamp});
      const row=this.rows.get(event.editTarget);
      if(row&&!this.redactions.has(event.editTarget)){
        row.body=event.body;row.edited=true;row.editRevision=event.eventId;
      }
      return;
    }
    if(this.redactions.has(event.eventId))return;
    const room=this.value.rooms.find(r=>r.id===event.roomId);
    const own=event.sender===this.session?.userId;
    const row:NetworkMessage={id:event.eventId,body:event.body,sender:event.sender,time:event.timestamp,own,
      status:'received',encrypted:!!room?.encrypted,failed:false,delivery:'accepted',readable:true,replyable:true,editable:own,deletable:own,edited:!!event.edited,editRevision:event.editRevision??event.eventId};
    if(event.attachment)row.attachment=event.attachment;
    if(event.replyTo)row.reply={id:event.replyTo,available:false};
    const edit=this.edits.get(event.eventId);
    if(edit){row.body=edit.body;row.edited=true;row.editRevision=edit.revision}
    // room association is view metadata, not another message store.
    Object.assign(row,{roomId:event.roomId});
    this.rows.set(event.eventId,row);
  }
  private refresh=()=>{
    if(!this.core||!this.session)return;
    const rooms=this.core.listConversations().map(room=>({...room,preview:this.messages(room.id).at(-1)?.body||'Пока нет сообщений'})).sort((a,b)=>b.lastTime-a.lastTime);
    this.emit({rooms,phase:this.core.connectionPhase()});
  };
  async connect(input:{baseUrl:string;username:string;password:string;displayName?:string;register?:boolean}) {
    if(this.connecting)return this.connecting;
    this.connecting=this.login(input);try{await this.connecting}finally{this.connecting=undefined}
  }
  async register(input:{baseUrl:string;username:string;password:string;displayName?:string}){await this.connect({...input,register:true} as Parameters<LocalMatrix['connect']>[0])}
  private async login(input:{baseUrl:string;username:string;password:string;displayName?:string;register?:boolean}){
    this.stop();this.emit({phase:'connecting',error:undefined});
    const {MatrixTransport}=await import('../src/core/messaging/MatrixTransport');
    const baseUrl=new URL(input.baseUrl).href.replace(/\/$/,''),core=new MatrixTransport(baseUrl);this.core=core;
    try{
      let saved:ExistingSession;
      if(input.password){
        const key=`presidium_matrix_session_${encodeURIComponent(baseUrl)}_${encodeURIComponent(input.username.trim().toLowerCase())}`;
        let deviceId:string|undefined;try{deviceId=JSON.parse(localStorage.getItem(key)||'null')?.deviceId}catch{}
        if(!deviceId)for(const oldKey of Object.keys(localStorage)){if(!oldKey.startsWith('presidium_matrix_session_'))continue;try{const old=JSON.parse(localStorage.getItem(oldKey)!);if(old.userId===`@${input.username.trim().toLowerCase()}:presidium.local`){deviceId=old.deviceId;break}}catch{}}
        let attempt:string|undefined;
        if(input.register){const attemptKey='presidium_registration_attempt:'+input.username;attempt=sessionStorage.getItem(attemptKey)||crypto.randomUUID();sessionStorage.setItem(attemptKey,attempt)}
        const value=await authRequest(input.register?'register':'login',{username:input.username,password:input.password,display_name:input.displayName||'',device_id:deviceId,...(attempt?{idempotency_key:attempt}:{})});
        if(input.register)sessionStorage.removeItem('presidium_registration_attempt:'+input.username);
        saved=await core.login(input.username,'',{userId:value.user_id,deviceId:value.device_id,accessToken:value.access_token});
      }else{
        const value=await authRequest('session');
        saved=await core.login(input.username,'',{userId:value.user_id,deviceId:value.device_id,accessToken:value.access_token});
      }
      this.session={...saved,baseUrl,username:input.username,cryptoPrefix:saved.cryptoDatabasePrefix??`presidium_${encodeURIComponent(baseUrl)}_${encodeURIComponent(saved.userId)}_${encodeURIComponent(saved.deviceId)}`,storageKey:[]};
      setStorageOwner(saved.userId);
      localStorage.setItem('presidium_product_owner',saved.userId);
      if(input.password)localStorage.setItem('presidium_auth_changed',String(Date.now()));
      localStorage.setItem('presidium_matrix_active_server',baseUrl);
      localStorage.setItem(`presidium_active_user_${encodeURIComponent(baseUrl)}`,input.username);
      for(const key of Object.keys(localStorage)){if(key.startsWith('presidium_matrix_session_')){try{const old=JSON.parse(localStorage.getItem(key)!);if(old.accessToken){delete old.accessToken;localStorage.setItem(key,JSON.stringify(old))}}catch{}}}
      if(input.register&&input.displayName){
        const account=await fetch('/api/account',{cache:'no-store'}).then(r=>r.json());
        if(account.profile)await fetch('/api/account',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({...account.profile,name:input.displayName})});
      }
      const profile=await fetch('/api/account',{cache:'no-store'}).then(r=>r.ok?r.json():null);
      if(profile?.profile)this.session.displayName=profile.profile.name;
      this.emit({phase:'online',session:this.session,outbox:[]});this.refresh();
      this.off=core.subscribeToMessages(null,event=>{this.ingest(event);this.refresh()});
      let checks=0;this.timer=setInterval(()=>{this.refresh();if(++checks%3===0)void this.validateSession()},1500);
      await Promise.all(this.value.rooms.filter(r=>r.membership==='join').map(async r=>{for(const event of await core.getMessages(r.id))this.ingest(event)}));
      this.refresh();
    }catch(error){await core.stop();this.core=undefined;this.session=undefined;this.emit({phase:'disconnected',rooms:[],error:error instanceof Error?error.message:'Ошибка входа'});throw error}
  }
  async validateSession(){try{const value=await authRequest('session');if(this.session&&(value.user_id!==this.session.userId||value.device_id!==this.session.deviceId))this.clearActive()}catch(e){if((e as {status?:number}).status===401)this.clearActive()}}
  async resume(){
    if(this.session)return;
    const value=await authRequest('session');
    const baseUrl=window.location.origin,username=value.user_id.slice(1).split(':')[0];
    await this.connect({baseUrl,username,password:''});
  }
  messages(roomId:string){
    const rows=[...this.rows.values()].filter(row=>(row as NetworkMessage&{roomId:string}).roomId===roomId).sort((a,b)=>a.time-b.time);
    for(const row of rows){
      if(!row.reply)continue;
      const target=this.rows.get(row.reply.id),available=!!target&&!this.redactions.has(row.reply.id);
      row.reply.available=available;
      if(target&&available){row.reply.sender=target.sender;row.reply.body=target.body}
    }
    return rows;
  }
  async activateRoom(roomId:string,signal?:AbortSignal){if(signal?.aborted)return;for(const event of await this.core!.getMessages(roomId))this.ingest(event);this.refresh()}
  deactivateRoom(){/* View only; the shared transport remains active. */}
  async history(roomId:string){for(const event of await this.core!.loadHistory(roomId))this.ingest(event);this.refresh()}
  historyAvailable(){return true}
  draft(roomId:string,value?:string){if(value!==undefined)this.drafts.set(roomId,value);return this.drafts.get(roomId)||''}
  replyDraft(roomId:string,value?:string){if(value!==undefined){if(value)this.replyDrafts.set(roomId,value);else this.replyDrafts.delete(roomId)}return this.replyDrafts.get(roomId)||''}
  async editMessage(roomId:string,eventId:string,body:string,revision:string){
    const id=await this.core!.editTextMessage(roomId,eventId,body,revision);
    const text=body.trim();
    this.edits.set(eventId,{body:text,revision:id,timestamp:Date.now()});
    const row=this.rows.get(eventId);
    if(row){row.body=text;row.edited=true;row.editRevision=id}
    this.refresh();
    return {event_id:id};
  }
  async deleteMessage(roomId:string,eventId:string){
    const id=await this.core!.deleteTextMessage(roomId,eventId);
    this.redactions.add(eventId);this.rows.delete(eventId);this.edits.delete(eventId);this.refresh();
    return id?{event_id:id}:undefined;
  }
  async send(roomId:string,text:string,replyTo?:string){
    if(!text.trim())throw Error('Введите сообщение.');
    if(this.core?.connectionPhase()!=='online')throw Error('Нет связи с Matrix. Текст сохранён в поле ввода; повторите отправку после подключения.');
    const room=this.core!.listConversations().find(r=>r.id===roomId);
    if(!room?.encrypted)throw Error('Отправка в комнату без E2EE запрещена.');
    if(room.kind==='chat')await this.core!.sendTextMessage(roomId,text,room.recipient,replyTo);
    else await this.core!.sendGroupMessage(roomId,text,replyTo);
    this.replyDrafts.delete(roomId);
    await this.activateRoom(roomId);
  }
  async sellerRoom(userId:string,baseUrl:string){if(baseUrl.replace(/\/$/,'')!==this.session?.baseUrl)throw Error('Другой homeserver не подключён.');const id=await this.core!.createDirectConversation(userId);this.refresh();return id}
  async createRoom(name:string,users:string[]){const id=await this.core!.createGroupConversation(name,users);this.refresh();return id}
  async join(roomId:string){await this.core!.joinGroupConversation(roomId);this.refresh()}
  async roomSecurityStatus(roomId:string){const room=this.core!.listConversations().find(r=>r.id===roomId);return {roomEncrypted:!!room?.encrypted,cryptoReady:!!room?.encrypted,ownDeviceSigned:false,ownDeviceVerified:false,unverifiedUsers:[],unsignedMembers:[],sendBlockedReason:room?.encrypted?null:'Комната без сквозного шифрования'}}
  async profileName(name:string){if(this.session){this.session.displayName=name;this.emit({session:this.session});await this.core!.setDisplayName(name)}}
  async deviceSecurity(){return this.core!.deviceSecurity()}
  async ownKey(){return await this.core?.deviceKey()??{ed25519:'',curve25519:''}}
  async devices(){return []}
  async closed(){/* ExistingTransport.stop owns SDK shutdown. */}
  async clearLocalData(){/* Never erase existing message/crypto stores from a UI adapter. */}
  stop(){this.off?.();this.off=undefined;if(this.timer)clearInterval(this.timer);for(const controller of this.uploads.values())controller.abort();this.uploads.clear();this.transfers.abortAll();void this.core?.stop();this.core=undefined;this.session=undefined;this.rows.clear();this.drafts.clear();this.replyDrafts.clear();this.edits.clear();this.redactions.clear();this.emit({phase:'disconnected',rooms:[],session:undefined})}
  async logout(){
    await authRequest('logout',{});
    this.clearActive();
    localStorage.setItem('presidium_auth_changed',String(Date.now()));
  }
  async disconnect(){await this.logout()}
  clearActive(){
    if(this.session)localStorage.removeItem(`presidium_active_user_${encodeURIComponent(this.session.baseUrl)}`);
    setStorageOwner('anonymous');this.stop();
  }
  subscribeVerification(){return()=>{}}
  efficiency(){return {...this.preferences}}
  async setEfficiency(value:Partial<EfficiencyPreferences>){this.preferences=efficiencyPreferences({...this.preferences,...value});this.trimCache();this.refresh()}
  get mediaMode(){return this.preferences.mode}
  async cacheSize(){return this.mediaCacheBytes}
  async clearMediaCache(){this.transfers.abortAll();this.mediaCache.clear();this.mediaCacheBytes=0}
  forgetUpload(id:string){const controller=this.uploads.get(id);if(!controller)return;this.uploads.delete(id);controller.abort()}
  private cacheKey(revision:string,thumbnail:boolean){return JSON.stringify([revision,thumbnail])}
  private trimCache(){for(const [key,entry] of this.mediaCache){if(this.mediaCacheBytes<=this.preferences.cacheBytes)break;this.mediaCache.delete(key);this.mediaCacheBytes-=entry.size}}
  private storeCache(key:string,blob:Blob){if(!key||blob.size<=0||blob.size>this.preferences.cacheBytes||this.mediaCache.has(key))return;this.mediaCache.set(key,{blob,size:blob.size});this.mediaCacheBytes+=blob.size;this.trimCache()}
  canAutoload(message:NetworkMessage){const revision=attachmentRevision(message);if(!revision||!message.attachment)return false;const mime=previewMime(message.attachment.mime);if(mime.startsWith('image/'))return this.preferences.autoPhotos&&this.networkAllows();if(mime.startsWith('video/'))return this.preferences.autoVideos&&this.networkAllows();return false}
  private networkAllows(){if(!this.preferences.wifiOnly)return true;if(typeof navigator==='undefined')return true;const connection=(navigator as Navigator&{connection?:{type?:string}}).connection;return connection?.type!=='cellular'}
  async preloadMedia(roomId:string,message:NetworkMessage,signal:AbortSignal){
    const revision=attachmentRevision(message);
    if(!revision||!this.canAutoload(message)||this.mediaCache.has(this.cacheKey(revision,false)))return;
    const controller=new AbortController(),abort=()=>controller.abort();
    signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted)controller.abort();
    try{await this.downloadAttachment(roomId,message.id,()=>{},controller,revision)}catch{}finally{signal.removeEventListener('abort',abort)}
  }
  private async optimizeImage(file:File,mode:MediaMode):Promise<File>{
    if(typeof createImageBitmap!=='function'||typeof document==='undefined')return file;
    let bitmap:ImageBitmap;try{bitmap=await createImageBitmap(file)}catch{return file}
    try{
      const policy=MEDIA_POLICY[mode],scale=Math.min(1,policy.maxEdge/Math.max(bitmap.width,bitmap.height));
      const width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale));
      const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
      const context=canvas.getContext('2d');if(!context)return file;
      context.drawImage(bitmap,0,0,width,height);
      const blob=await new Promise<Blob|undefined>(resolve=>canvas.toBlob(value=>resolve(value??undefined),'image/webp',policy.quality));
      if(!blob||blob.size<=0||blob.size>=file.size)return file;
      return new File([blob],safeFileName(file.name).replace(/\.[^.]+$/,'')+'.webp',{type:'image/webp'});
    }catch{return file}finally{bitmap.close?.()}
  }
  private async transmit(roomId:string,source:File,id:string,msgtype:'m.image'|'m.video'|'m.audio'|'m.file',onProgress:(progress:TransferProgress)=>void,controller:AbortController,meta:{voice?:VoiceMetadata;video?:VideoMetadata;optimize?:boolean},replyTo?:string):Promise<{event_id:string}>{
    const core=this.core;
    if(core?.connectionPhase()!=='online')throw Error('Нет связи с Matrix. Вложение не отправлено; повторите после подключения.');
    const room=core.listConversations().find(r=>r.id===roomId);
    if(!room)throw Error('Диалог не найден.');
    if(!room.encrypted)throw Error('Отправка в комнату без E2EE запрещена.');
    validateFileSize(source.size);
    this.uploads.set(id,controller);
    try{
      let payload=source;
      if(meta.optimize){onProgress({stage:'optimizing',loaded:0,total:source.size});payload=await this.optimizeImage(source,this.preferences.mode)}
      onProgress({stage:'encrypting',loaded:0,total:payload.size});
      const bytes=await payload.arrayBuffer();
      const encrypted=await matrixCrypto<{bytes:ArrayBuffer;info:Omit<EncryptedFile,'url'>}>({op:'encrypt-file',bytes},controller.signal);
      onProgress({stage:'uploading',loaded:0,total:payload.size});
      const url=await core.uploadMedia(encrypted.bytes,{type:'application/octet-stream',onProgress:value=>onProgress({stage:'uploading',loaded:value.loaded,total:value.total}),abortController:controller});
      const file:EncryptedFile={...encrypted.info,url};
      const info:Record<string,unknown>={mimetype:previewMime(payload.type),size:payload.size};
      const content:Record<string,unknown>={msgtype,body:payload.name,file,info};
      if(meta.video){info.duration=meta.video.duration;info.w=meta.video.width;info.h=meta.video.height;content['org.presidium.video_message']={}}
      if(meta.voice){info.duration=meta.voice.duration;content['org.matrix.msc3245.voice']={};content['org.matrix.msc1767.audio']={duration:meta.voice.duration,waveform:[...meta.voice.waveform]}}
      if(replyTo)content['m.relates_to']={'m.in_reply_to':{event_id:replyTo}};
      onProgress({stage:'publishing',loaded:payload.size,total:payload.size});
      const eventId=await core.sendEncryptedMedia(roomId,content as unknown as RoomMessageEventContent,room.kind,room.recipient);
      if(replyTo)this.replyDrafts.delete(roomId);
      return {event_id:eventId};
    }catch(error){
      if(error instanceof DOMException&&error.name==='AbortError')throw Error('Отправка вложения отменена.');
      throw error;
    }finally{this.uploads.delete(id)}
  }
  async sendAttachment(roomId:string,source:File,id:string,onProgress:(progress:TransferProgress)=>void,controller:AbortController,replyTo?:string,original?:boolean){
    const preview=previewMime(source.type),isImage=preview.startsWith('image/')&&preview!=='image/gif';
    const result=await this.transmit(roomId,source,id,isImage?'m.image':'m.file',onProgress,controller,{optimize:isImage&&original!==true},replyTo);
    await this.activateRoom(roomId);
    return result;
  }
  async sendVoice(roomId:string,source:File,id:string,metadata:VoiceMetadata,onProgress:(progress:TransferProgress)=>void,controller:AbortController,replyTo?:string){
    const checked=validateVoice(source,metadata);
    const result=await this.transmit(roomId,source,id,'m.audio',onProgress,controller,{voice:checked},replyTo);
    await this.activateRoom(roomId);
    return result;
  }
  async sendVideo(roomId:string,source:File,id:string,metadata:VideoMetadata,onProgress:(progress:TransferProgress)=>void,controller:AbortController,replyTo?:string){
    const checked=validateVideo(source,metadata);
    const result=await this.transmit(roomId,source,id,'m.video',onProgress,controller,{video:checked},replyTo);
    await this.activateRoom(roomId);
    return result;
  }
  async downloadAttachment(roomId:string,eventId:string,onProgress:(progress:TransferProgress)=>void,controller:AbortController,expectedRevision?:string,thumbnailOnly?:boolean):Promise<Blob>{
    if(this.core?.connectionPhase()!=='online')throw Error('Нет связи с Matrix. Вложение будет доступно после подключения.');
    const session=this.session;if(!session)throw Error('Сессия не найдена. Войдите заново.');
    const attachment=this.rows.get(eventId)?.attachment,revision=attachmentRevision(this.rows.get(eventId));
    if(!attachment||!revision)throw Error('Вложение недоступно.');
    if(expectedRevision&&expectedRevision!==revision)throw Error('Вложение изменилось. Откройте его заново.');
    const thumbnail=thumbnailOnly?attachment.thumbnail:undefined,key=this.cacheKey(revision,!!thumbnail);
    const cached=this.mediaCache.get(key);if(cached)return cached.blob;
    const file=thumbnail?.file??attachment.file,mime=previewMime(thumbnail?.mime??attachment.mime),size=thumbnail?.size||attachment.size;
    const blob=await this.transfers.run(key,async(signal,report)=>{
      report({stage:'downloading',loaded:0,total:size});
      const response=await fetch(mediaDownloadPath(file.url),{headers:{Authorization:`Bearer ${session.accessToken}`},cache:'no-store',signal});
      const encrypted=await boundedMedia(response,(loaded,total)=>report({stage:'downloading',loaded,total:total??size}),signal);
      report({stage:'decrypting',loaded:encrypted.byteLength,total:encrypted.byteLength});
      const plain=await matrixCrypto<ArrayBuffer>({op:'decrypt-file',bytes:encrypted,info:file},signal);
      return new Blob([plain],{type:mime});
    },controller.signal,onProgress);
    this.storeCache(key,blob);
    return blob;
  }
  readReceipt=unavailable;verify=unavailable;setupCrossSigning=unavailable;verifyDevice=unavailable;
}
export const localMatrix=new LocalMatrix();
let engine:LocalMatrix|undefined;
export function supportedEngine(){return engine??=new Proxy(localMatrix,{get(target,key){const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value===undefined?unavailable:value}})}

export async function authRequest(action:string,body?:unknown){
 const response=await fetch('/api/auth/'+action,{method:body===undefined?'GET':'POST',headers:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
 const value=await response.json();if(!response.ok)throw Object.assign(Error(value.error||'Не удалось выполнить запрос'),{status:response.status});return value;
}
if(typeof window!=='undefined')window.addEventListener('storage',event=>{if(event.key==='presidium_auth_changed'){localMatrix.clearActive();window.location.reload()}});
