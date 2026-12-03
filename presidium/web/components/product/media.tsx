'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Download,FileText} from 'lucide-react';
import {toast} from 'sonner';
import {useMatrixConnection} from '@/components/matrix-connection';
import {VoicePlayer} from '@/components/voice-player';
import {read,type Message} from '@/lib/presidium';
import type {TransferProgress} from '@/lib/argon-matrix-contract';

export function useBlob(id?:string){const [url,setUrl]=useState('');useEffect(()=>{let active=true,objectUrl='';setUrl('');if(id)read<Blob>('blobs',id).then(blob=>{if(active&&blob){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl)}}).catch(()=>toast.error('Не удалось открыть вложение'));return()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl)}},[id]);return url}
export const transferLabel=(p:TransferProgress)=>p.stage==='optimizing'?'Оптимизируем изображение…':p.stage==='encrypting'?'Шифруем…':p.stage==='uploading'?`Загружаем${p.total?' '+Math.round(p.loaded/p.total*100)+'%':''}…`:p.stage==='publishing'?'Публикуем…':p.stage==='downloading'?`Скачиваем${p.total?' '+Math.round(p.loaded/p.total*100)+'%':''}…`:p.stage==='decrypting'?'Расшифровываем…':'Готовим вложение…';
export function NetworkMedia({message}:{message:Message}){
 const network=useMatrixConnection();
 const roomId=message.network?.roomId,eventId=message.network?.eventId,autoload=message.network?.autoload;
 const [url,setUrl]=useState('');const [state,setState]=useState<'idle'|'loading'|'error'>('idle');const [percent,setPercent]=useState(0);const [problem,setProblem]=useState('');
 const abort=useRef<AbortController|null>(null);
 const load=useCallback(async()=>{
  const engine=network.engine;if(!engine||!roomId||!eventId)return;
  abort.current?.abort();const controller=new AbortController();abort.current=controller;setState('loading');setProblem('');
  try{const blob=await engine.downloadAttachment(roomId,eventId,p=>{if(!controller.signal.aborted)setPercent(p.total?Math.min(100,Math.round(p.loaded/p.total*100)):0)},controller);if(controller.signal.aborted)return;setUrl(URL.createObjectURL(blob));setState('idle')}
  catch(e){if(controller.signal.aborted)return;setState('error');setProblem(e instanceof Error?e.message:'Не удалось расшифровать вложение')}
 },[network.engine,roomId,eventId]);
 useEffect(()=>{if(autoload)void load();return()=>{abort.current?.abort()}},[autoload,load]);
 useEffect(()=>()=>{if(url)URL.revokeObjectURL(url)},[url]);
 if(!roomId||!eventId)return null;
 if(url){if(message.kind==='audio')return <VoicePlayer src={url} duration={message.voice?.duration} waveform={message.voice?.waveform} name={message.fileName||'voice'}/>;if(message.kind==='video')return <video className="round-video" controls playsInline src={url} preload="metadata"/>;return <>{message.mime?.startsWith('image/')&&<img src={url} className="media-img" alt={message.fileName||'Вложение'}/>}<a className="file-link" href={url} download={message.fileName}><FileText/><span>{message.fileName}</span><Download size={15}/></a></>}
 if(state==='loading')return <small>Расшифровываем вложение…{percent?` ${percent}%`:''}</small>;
 return <button className="secondary-btn" onClick={()=>void load()}>{state==='error'?problem:'Открыть зашифрованное вложение'}</button>
}
export function Media({message}:{message:Message}){if(message.network)return <NetworkMedia message={message}/>;const url=useBlob(message.blobId);if(!message.blobId)return null;if(!url)return <small>Открываем вложение…</small>;if(message.kind==='audio')return <VoicePlayer src={url} duration={message.voice?.duration} waveform={message.voice?.waveform} name={message.fileName||'voice'}/>;if(message.kind==='video')return <video className="round-video" controls playsInline src={url} preload="metadata"/>;return <>{message.mime?.startsWith('image/')&&<img src={url} className="media-img" alt={message.fileName||'Вложение'}/>}<a className="file-link" href={url} download={message.fileName}><FileText/><span>{message.fileName}</span><Download size={15}/></a></>}
