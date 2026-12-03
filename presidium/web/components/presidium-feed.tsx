'use client';
import {lazy,useEffect,useState,Dispatch,SetStateAction} from 'react';
import {Heart,MessageCircle,Bookmark,Plus,Maximize2,X,Play,Share2,ArrowLeft,ArrowRight,Pencil,Trash2,UserPlus,CloudUpload} from 'lucide-react';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {State,FeedPost} from '@/lib/presidium';
import {CommitState} from '@/lib/people';
import {SocialHeader,Trends} from './social-discovery';
import {PostAsset,SocialAvatar,SocialMenu,AuthorSheet} from './social-ui';
import {getFeedPosts,matchesPost,activeStoryItems} from '@/lib/social-content';
import {Story} from '@/lib/presidium';
import {PostComposer} from './post-composer';
import {PostSaveSheet} from './post-save-sheet';
import {removeFeedPost,putFeedPost} from '@/lib/feed';
import {socialApi,isOwnSocialPost,type SocialInteractions} from '@/lib/social-sync';
import {toast} from 'sonner';
import {FeedNavigation,type HomeTab} from './feed-navigation';
import {DeferredSurface} from './deferred-surface';
const CommissionkaHome=lazy(()=>import('./commissionka').then(m=>({default:m.CommissionkaHome})));
const Asset=PostAsset;
export function PresidiumFeed({data,setData,commit,onStories,onRepost,onSearch,onNotifications,onProfile,onStory,composeSignal=0,searchText='',homeTab='all',onHomeTabChange,marketCreateSignal=0,onMarketCreateHandled,onAccount,marketRefreshSignal=0,initialMarketListingId,onMarketListingHandled}:{initialMarketListingId?:string;onMarketListingHandled:()=>void;homeTab?:HomeTab;onHomeTabChange:(tab:HomeTab)=>void;marketCreateSignal?:number;onMarketCreateHandled:()=>void;onAccount:()=>void;marketRefreshSignal?:number;data:State;onSearch:()=>void;onNotifications:()=>void;onProfile:()=>void;onStory:(s:Story)=>void;composeSignal?:number;searchText?:string;commit:CommitState;setData:Dispatch<SetStateAction<State>>;onStories:()=>void;onRepost:(p:FeedPost)=>void}){
 const [author,setAuthor]=useState<string|null>(null);const [savePost,setSavePost]=useState<FeedPost|null>(null);
 const [query,setQuery]=useState(''),[editId,setEditId]=useState<string|null>(null);
 const [filter,setFilter]=useState<string>(homeTab),[create,setCreate]=useState(false),[busy,setBusy]=useState(false),[opened,setOpened]=useState<string|null>(null),[comments,setComments]=useState<string|null>(null),[reply,setReply]=useState(''),[serverPosts,setServerPosts]=useState<FeedPost[]>([]),[serverStories,setServerStories]=useState<Story[]>([]),[serverCursor,setServerCursor]=useState<string|null>(null),[viewerId,setViewerId]=useState<string|null>(null),[confirmPublish,setConfirmPublish]=useState<FeedPost|null>(null),[syncBusy,setSyncBusy]=useState(false);
 const [following,setFollowing]=useState<string[]>([]),[thread,setThread]=useState<SocialInteractions|null>(null),[threadBusy,setThreadBusy]=useState(false),[authorId,setAuthorId]=useState<string|undefined>(undefined);
 function compose(p?:FeedPost){setEditId(p?.id||null);setCreate(true)}
 function openAuthor(name:string,id?:string){setAuthor(name);setAuthorId(id)}
 useEffect(()=>{if(composeSignal)compose()},[composeSignal]);
 useEffect(()=>setQuery(searchText),[searchText]);
 useEffect(()=>setFilter(homeTab),[homeTab]);
 useEffect(()=>{
  const c=new AbortController();
  void socialApi.feed(undefined,c.signal).then(res=>{if(!c.signal.aborted){setServerPosts(res.posts);setServerStories(res.stories);setServerCursor(res.nextCursor);setViewerId(res.viewerId);setFollowing((res.following||[]).map(f=>f.id))}}).catch(()=>{});
  return()=>c.abort();
 },[marketRefreshSignal]);
 const basePosts=getFeedPosts(data);
 const seenPostIds=new Set<string>();
 const posts=[...serverPosts.map(sp=>{const localCopy=(data.feedPosts||[]).find(lp=>lp.id===sp.id);return localCopy?{...localCopy,...sp,attachments:localCopy.attachments?.length?localCopy.attachments:sp.attachments}:sp}),...basePosts].filter(p=>{if(seenPostIds.has(p.id))return false;seenPostIds.add(p.id);return true});
 const shown=posts.filter(p=>!(data.feedHidden||[]).includes(p.id)&&matchesPost(p,query)).filter(p=>filter==='reels'?p.video:filter==='saved'?(data.feedSaved||[]).includes(p.id):filter==='mine'?isOwnSocialPost(p,viewerId,data.feedPosts):filter==='following'?isFollowing(p):true);
 const sourceSpace=(id:string)=>data.spaces.find(s=>s.id===data.messages.find(m=>m.id===id)?.spaceId);
 const active=posts.find(p=>p.id===opened);
 const editingPost=editId?posts.find(p=>p.id===editId)||(data.feedPosts||[]).find(p=>p.id===editId):undefined;
 const commentPost=comments?posts.find(p=>p.id===comments):undefined;
 const serverThread=commentPost?.syncStatus==='server';
 useEffect(()=>{
  if(!comments||!serverThread){setThread(null);return}
  const c=new AbortController();
  setThreadBusy(true);
  void socialApi.interactions(comments,c.signal).then(t=>{if(!c.signal.aborted)setThread(t)}).catch(e=>{if(!c.signal.aborted)toast.error(e instanceof Error?e.message:'Не удалось загрузить комментарии')}).finally(()=>{if(!c.signal.aborted)setThreadBusy(false)});
  return()=>c.abort();
 },[comments,serverThread]);
 const toggle=(key:'feedLikes'|'feedSaved',id:string)=>setData(d=>({...d,[key]:(d[key]||[]).includes(id)?d[key]!.filter(x=>x!==id):[...(d[key]||[]),id]}));
 function isFollowing(p:FeedPost){return p.authorId?following.includes(p.authorId):(data.feedFollowing||[]).includes(p.author)}
 async function toggleFollow(p:FeedPost){
  const next=!isFollowing(p),name=p.author;
  if(!p.authorId){setData(d=>({...d,feedFollowing:next?[...new Set([...(d.feedFollowing||[]),name])]:(d.feedFollowing||[]).filter(x=>x!==name)}));return}
  const id=p.authorId;
  setFollowing(v=>next?[...v,id]:v.filter(x=>x!==id));
  setData(d=>({...d,feedFollowing:next?[...new Set([...(d.feedFollowing||[]),name])]:(d.feedFollowing||[]).filter(x=>x!==name)}));
  try{await socialApi.follow(id,next)}catch(e){setFollowing(v=>next?v.filter(x=>x!==id):[...v,id]);setData(d=>({...d,feedFollowing:next?(d.feedFollowing||[]).filter(x=>x!==name):[...new Set([...(d.feedFollowing||[]),name])]}));toast.error(e instanceof Error?e.message:'Не удалось изменить подписку')}
 }
 const likedOf=(p:FeedPost)=>p.syncStatus==='server'?!!p.liked:(data.feedLikes||[]).includes(p.id);
 const likesOf=(p:FeedPost)=>p.syncStatus==='server'?(p.likes??0):((data.feedLikes||[]).includes(p.id)?1:0);
 async function toggleLike(p:FeedPost){
  if(p.syncStatus!=='server'){toggle('feedLikes',p.id);return}
  const next=!p.liked,prev=p.likes??0;
  setServerPosts(v=>v.map(x=>x.id===p.id?{...x,liked:next,likes:Math.max(0,prev+(next?1:-1))}:x));
  try{const res=await socialApi.like(p.id,next);setServerPosts(v=>v.map(x=>x.id===p.id?{...x,liked:res.liked,likes:res.likes}:x))}catch(e){setServerPosts(v=>v.map(x=>x.id===p.id?{...x,liked:!next,likes:prev}:x));toast.error(e instanceof Error?e.message:'Не удалось сохранить реакцию')}
 }
 function actions(p:FeedPost){const server=p.syncStatus==='server',liked=likedOf(p),likes=likesOf(p);return <div className="journal-actions"><button disabled={sourceSpace(p.id)?.reactionsEnabled===false} aria-label={server?'Нравится публикация':'Нравится публикация (локально на устройстве)'} aria-pressed={liked} onClick={()=>void toggleLike(p)}><Heart fill={liked?'currentColor':'none'}/><small>{likes||''}</small></button><button disabled={sourceSpace(p.id)?.commentsEnabled===false} aria-label={server?'Комментарии':'Комментарии (локально на устройстве)'} onClick={()=>{setComments(p.id);setReply('')}}><MessageCircle/><small>{server?'':(data.feedComments?.[p.id]?.length||'')}</small></button><button aria-label="Поделиться в историю" onClick={()=>onRepost(p)}><Share2/></button><button className="journal-save" aria-label="Сохранить публикацию в капсулу" aria-pressed={(data.feedSaved||[]).includes(p.id)} onClick={()=>setSavePost(p)}><Bookmark fill={(data.feedSaved||[]).includes(p.id)?'currentColor':'none'}/></button></div>}
 function showQuery(value:string){setQuery(value);setFilter('all')}
 return <section className="feed-page journal-page"><SocialHeader data={data} onCamera={onStories} onSearch={onSearch} onNotifications={onNotifications} onProfile={onProfile}/>
 <div className="journal-width"><FeedNavigation value={(['all','following','trends','commissionka'].includes(filter)?filter:'all') as HomeTab} onChange={v=>{setFilter(v);onHomeTabChange(v);setQuery('')}}/>
 <div id="home-tab-panel" role="tabpanel" aria-labelledby={'home-tab-'+(['all','following','trends','commissionka'].includes(filter)?filter:'all')}>
 {filter==='commissionka'?<DeferredSurface label="Комиссионку"><CommissionkaHome initialListingId={initialMarketListingId} onListingHandled={onMarketListingHandled} data={data} createSignal={marketCreateSignal} onCreateHandled={onMarketCreateHandled} onAccount={onAccount} refreshSignal={marketRefreshSignal}/></DeferredSurface>:filter==='trends'?<Trends data={data} setData={setData} onPost={showQuery} onAuthor={a=>openAuthor(a)}/>:<>
 <div className="social-stories"><button className="social-story" onClick={onStories}><span className="social-add"><Plus/></span><small>Ваша история</small></button>{[...serverStories,...activeStoryItems(data,Date.now()).filter(s=>!serverStories.some(ss=>ss.id===s.id))].map(story=><button key={story.id} className="social-story" onClick={()=>onStory(story)}><span className={'social-ring '+((data.seenStories||[]).includes(story.id)?'seen':'')}><SocialAvatar name={story.name} src={story.imageSrc} blobId={story.blobId}/></span><small>{story.name}</small></button>)}</div>
 {(query||['saved','mine','reels'].includes(filter))&&<div className="journal-query"><span>{query||({saved:'Сохранённое',mine:'Мои публикации',reels:'Видео'} as Record<string,string>)[filter]}</span><button aria-label="Вернуться ко всей ленте" onClick={()=>{setFilter('all');setQuery('')}}><X size={18}/></button></div>}
 <div className="journal-posts">{shown.map(p=>{
  const ownPost=isOwnSocialPost(p,viewerId,data.feedPosts);
  return <article className="journal-post" key={p.id}><header><button className="journal-author" onClick={()=>ownPost?onProfile():openAuthor(p.author,p.authorId)}><SocialAvatar name={p.author} src={p.avatarSrc} blobId={ownPost?data.avatarId:undefined}/><span><strong>{p.author}</strong><small>{p.location||new Date(p.createdAt).toLocaleDateString('ru-RU',{day:'numeric',month:'long'})} · {p.demo?'пример':p.syncStatus==='server'?`опубликовано на сервере · рев. #${p.serverRevision||1}`:'сохранено на устройстве'}</small></span></button><SocialMenu items={[
  ...(ownPost?[...(p.demo?[]:p.syncStatus!=='server'?[{label:'Опубликовать на сервере',icon:<CloudUpload size={16}/>,action:()=>setConfirmPublish(p)}]:[]),{label:'Редактировать',icon:<Pencil size={16}/>,action:()=>compose(p)},{label:'Удалить',icon:<Trash2 size={16}/>,danger:true,action:async()=>{try{if(p.syncStatus==='server'){await socialApi.act({action:'deletePost',id:p.id,revision:p.serverRevision});setServerPosts(prev=>prev.filter(x=>x.id!==p.id))}await commit(d=>removeFeedPost(d,p.id));toast('Публикация удалена')}catch(e){toast.error(e instanceof Error?e.message:'Не удалось удалить публикацию')}}}]:[{label:isFollowing(p)?'Отписаться':'Подписаться',icon:<UserPlus size={16}/>,action:()=>void toggleFollow(p)},{label:'Скрыть публикацию',icon:<X size={16}/>,action:()=>{setData(d=>({...d,feedHidden:[...(d.feedHidden||[]),p.id]}));toast('Публикация скрыта',{action:{label:'Отменить',onClick:()=>setData(d=>({...d,feedHidden:d.feedHidden?.filter(x=>x!==p.id)}))}})}}]),
  {label:'На весь экран',icon:<Maximize2 size={16}/>,action:()=>setOpened(p.id)},
  {label:'В коллекцию капсулы',icon:<Bookmark size={16}/>,action:()=>setSavePost(p)},
  {label:'Сохранённое',separator:true,icon:<Bookmark size={16}/>,action:()=>setFilter('saved')},
  {label:'Мои публикации',icon:<Pencil size={16}/>,action:()=>setFilter('mine')}
  ]}/></header><p className="journal-text">{p.text}</p><Asset post={p} onOpen={()=>setOpened(p.id)}/>{actions(p)}</article>
 })}{!shown.length&&<div className="social-empty"><MessageCircle/><h2>Пока нет публикаций</h2><p>{filter==='following'?'Подпишитесь на автора из ленты.':'Добавьте свою публикацию или измените фильтр.'}</p><button className="primary-btn" onClick={()=>compose()}><Plus/>Создать пост</button></div>}</div>
 </> }</div></div>
 <AuthorSheet author={author} authorId={authorId} data={data} setData={setData} onClose={()=>{setAuthor(null);setAuthorId(undefined)}} onPost={showQuery}/>
 {create&&<PostComposer key={editId||'new'} post={editingPost} data={data} setData={setData} commit={commit} onClose={()=>setCreate(false)} onPublished={pub=>{if(pub.syncStatus==='server')setServerPosts(prev=>[pub,...prev.filter(x=>x.id!==pub.id)])}}/>}
 {savePost&&<PostSaveSheet post={savePost} data={data} commit={commit} onClose={()=>setSavePost(null)}/>}
 {confirmPublish&&<Dialog open onOpenChange={v=>{if(!v&&!syncBusy)setConfirmPublish(null)}}><DialogContent customPosition className="pc-exit" showCloseButton={false}><DialogTitle>Опубликовать пост на сервере?</DialogTitle><DialogDescription>Выбранная публикация и её вложения будут переданы на сервер Presidium. Локальная копия на устройстве сохранится. Требуется активная подписка Plus или Business.</DialogDescription><button disabled={syncBusy} onClick={async()=>{setSyncBusy(true);try{const published=await socialApi.publishLocalPostToServer(confirmPublish);setServerPosts(prev=>[published,...prev.filter(x=>x.id!==published.id)]);await commit(d=>putFeedPost(d,{...confirmPublish,authorId:published.authorId,syncStatus:'server',serverRevision:published.serverRevision||1}));setConfirmPublish(null);toast.success('Публикация размещена на сервере.')}catch(e){toast.error(e instanceof Error?e.message:'Не удалось опубликовать на сервере.')}finally{setSyncBusy(false)}}}>{syncBusy?'Публикуем…':'Подтвердить публикацию'}</button><button className="pc-exit-continue" disabled={syncBusy} onClick={()=>setConfirmPublish(null)}>Отмена</button></DialogContent></Dialog>}
 {serverCursor&&filter==='all'&&<button className="secondary-btn" disabled={syncBusy} onClick={async()=>{setSyncBusy(true);try{const more=await socialApi.feed(serverCursor);setServerPosts(prev=>[...prev,...more.posts]);setServerCursor(more.nextCursor)}catch(e){toast.error(e instanceof Error?e.message:'Не удалось загрузить страницу.')}finally{setSyncBusy(false)}}}>Показать ещё с сервера</button>}
 <Dialog open={!!active} onOpenChange={v=>{if(!v)setOpened(null)}}><DialogContent customPosition className="feed-fullscreen" showCloseButton={false}><DialogTitle className="sr-only">Просмотр публикации</DialogTitle><DialogDescription className="sr-only">Полноэкранный просмотр. Закройте кнопкой или Escape.</DialogDescription>{active&&<><header><strong>{active.author}</strong><button className="icon-btn" aria-label="Закрыть полный экран" onClick={()=>setOpened(null)}><X/></button></header><div className="feed-fullbody"><Asset key={active.id} post={active} full/><p>{active.text}</p></div><footer><button className="icon-btn" aria-label="Предыдущая публикация" disabled={shown.findIndex(p=>p.id===active.id)<=0} onClick={()=>setOpened(shown[shown.findIndex(p=>p.id===active.id)-1]?.id||null)}><ArrowLeft/></button><span>{shown.findIndex(p=>p.id===active.id)+1} / {shown.length}</span><button className="icon-btn" aria-label="Следующая публикация" disabled={shown.findIndex(p=>p.id===active.id)>=shown.length-1} onClick={()=>setOpened(shown[shown.findIndex(p=>p.id===active.id)+1]?.id||null)}><ArrowRight/></button></footer></>}</DialogContent></Dialog>
 <Dialog open={!!comments} onOpenChange={v=>{if(!v)setComments(null)}}><DialogContent customPosition className="screen-editor comments-editor" showCloseButton={false}><header className="editor-top"><button className="glass-action" aria-label="Закрыть комментарии" onClick={()=>setComments(null)}><ArrowLeft/></button><DialogTitle>Комментарии</DialogTitle><span>{serverThread?(thread?.comments.length||0):(data.feedComments?.[comments||'']?.length||0)}</span></header><div className="editor-scroll"><div className="comment-original"><b>{commentPost?.author}</b><p>{commentPost?.text}</p></div><DialogDescription>{serverThread?'Комментарии и реакции синхронизируются с сервером Presidium.':'Комментарии и отметки «Нравится» сохраняются локально на этом устройстве и не передаются на сервер.'}</DialogDescription>{serverThread?(thread?.comments||[]).map(c=><p key={c.id} className="feed-comment"><strong>{c.name}</strong>{c.user_id===viewerId&&<button className="icon-btn" aria-label="Удалить комментарий" disabled={busy} onClick={async()=>{setBusy(true);try{await socialApi.deleteComment(comments!,c.id);setThread(t=>t?{...t,comments:t.comments.filter(x=>x.id!==c.id)}:t)}catch(e){toast.error(e instanceof Error?e.message:'Не удалось удалить комментарий')}finally{setBusy(false)}}}><Trash2 size={15}/></button>}<br/>{c.text}</p>):(data.feedComments?.[comments||'']||[]).map((c,i)=><p key={i} className="feed-comment"><strong>{data.profile}</strong><button className="icon-btn" aria-label="Удалить комментарий" onClick={()=>{const id=comments!;setData(d=>({...d,feedComments:{...d.feedComments,[id]:(d.feedComments?.[id]||[]).filter((_,n)=>n!==i)}}))}}><Trash2 size={15}/></button><br/>{c}</p>)}<div className="comments-empty">{serverThread?(threadBusy?'Загружаем комментарии…':(thread?.comments.length?'':'Начните обсуждение — оставьте первый комментарий.')):((data.feedComments?.[comments||'']||[]).length?'':'Начните обсуждение — оставьте первый комментарий.')}</div></div><form className="comment-compose" onSubmit={async e=>{e.preventDefault();if(comments&&reply.trim()&&!busy){const id=comments,value=reply.trim();setBusy(true);try{if(serverThread){const res=await socialApi.comment(id,crypto.randomUUID(),value);setThread(t=>t?{...t,comments:[...t.comments,{id:res.id,post_id:id,user_id:viewerId||'',text:value,created_at:Date.now(),name:data.profile}]}:t)}else await commit(d=>({...d,feedComments:{...d.feedComments,[id]:[...(d.feedComments?.[id]||[]),value]}}));setReply('')}catch(e){toast.error(e instanceof Error?e.message:'Комментарий не сохранён. Попробуйте снова.')}finally{setBusy(false)}}}}><input className="field" aria-label="Комментарий" disabled={busy} value={reply} maxLength={1000} onChange={e=>setReply(e.target.value)} placeholder="Ваш комментарий"/><button className="primary-btn" disabled={busy||!reply.trim()}>Добавить</button></form></DialogContent></Dialog></section>
}
