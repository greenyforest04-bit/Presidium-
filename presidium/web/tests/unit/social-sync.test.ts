import {test} from 'node:test';
import assert from 'node:assert/strict';
import {socialApi,SocialSyncError,isOwnSocialPost} from '../../lib/social-sync';

type Call={url:string;init?:RequestInit};
function stubFetch(body:unknown,status=200){
 const calls:Call[]=[];
 const original=globalThis.fetch;
 globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
  calls.push({url:String(input),init});
  return new Response(typeof body==='string'?body:JSON.stringify(body),{status,headers:{'content-type':typeof body==='string'?'text/html':'application/json'}});
 }) as typeof fetch;
 return {calls,restore:()=>{globalThis.fetch=original}};
}
const jsonBody=(init?:RequestInit)=>JSON.parse(String(init?.body));

test('like posts an explicit toggle payload to interactions',async()=>{
 const {calls,restore}=stubFetch({liked:true,likes:3});
 try{
  const res=await socialApi.like('post-1',true);
  assert.deepEqual(res,{liked:true,likes:3});
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,'/api/interactions');
  assert.equal(calls[0].init?.method,'POST');
  assert.deepEqual(jsonBody(calls[0].init),{action:'like',postId:'post-1',liked:true});
 }finally{restore()}
});

test('comment, deleteComment and follow use the documented interaction actions',async()=>{
 const {calls,restore}=stubFetch({id:'c1'});
 try{
  await socialApi.comment('post-1','c1','hello');
  await socialApi.deleteComment('post-1','c1');
  await socialApi.follow('user-1',false);
  assert.deepEqual(jsonBody(calls[0].init),{postId:'post-1',id:'c1',text:'hello'});
  assert.deepEqual(jsonBody(calls[1].init),{action:'deleteComment',postId:'post-1',id:'c1'});
  assert.deepEqual(jsonBody(calls[2].init),{action:'follow',targetId:'user-1',following:false});
 }finally{restore()}
});

test('interactions reads the thread for a post id',async()=>{
 const {calls,restore}=stubFetch({comments:[],likes:0,liked:false});
 try{
  const res=await socialApi.interactions('post-1');
  assert.equal(calls[0].url,'/api/interactions?postId=post-1');
  assert.equal(calls[0].init?.method,undefined);
  assert.deepEqual(res,{comments:[],likes:0,liked:false});
 }finally{restore()}
});

test('socialFetch surfaces server errors and non-JSON outages',async()=>{
 let stub=stubFetch({error:'Профиль не найден.',code:'profile_missing'},404);
 try{
  await assert.rejects(socialApi.follow('missing',true),e=>e instanceof SocialSyncError&&e.status===404&&e.message==='Профиль не найден.'&&e.code==='profile_missing');
 }finally{stub.restore()}
 stub=stubFetch('<html>proxy</html>',502);
 try{
  await assert.rejects(socialApi.feed(),e=>e instanceof SocialSyncError&&e.code==='social_unavailable');
 }finally{stub.restore()}
});

test('isOwnSocialPost trusts server author ids and local copies, never demo posts',()=>{
 const server={id:'s1',author:'Ann',authorId:'u1',text:'',createdAt:1,syncStatus:'server' as const};
 const local={id:'l1',author:'Me',text:'',createdAt:1};
 const demo={id:'d1',author:'Demo',text:'',createdAt:1,demo:true};
 assert.equal(isOwnSocialPost(server,'u1',[]),true);
 assert.equal(isOwnSocialPost(server,'u2',[]),false);
 assert.equal(isOwnSocialPost(server,null,[local]),false);
 assert.equal(isOwnSocialPost(local,null,[local]),true);
 assert.equal(isOwnSocialPost(local,'u1',[]),false);
 assert.equal(isOwnSocialPost(demo,'u1',[demo]),false);
});
