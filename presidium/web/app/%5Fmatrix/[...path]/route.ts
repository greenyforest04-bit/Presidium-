/** Fixed-target Matrix proxy. Preserve protocol paths, including pushrules/. */
// The SDK treats a 502 as fatal (login aborts), so ride out transient
// connection drops to a backend before surfacing the failure. POST /createRoom
// is not retried: the server may have created the room before the drop.
async function fetchWithRetry(input:string,init:RequestInit,retries=3):Promise<Response|undefined>{
 for(let attempt=0;attempt<retries;attempt++){
  try{return await fetch(input,init)}
  catch(error){if(attempt===retries-1){console.error('matrix proxy failed',init.method,input,error);return undefined}await new Promise(resolve=>setTimeout(resolve,150*2**attempt))}
 }
}
async function proxy(request:Request){
 const source=new URL(request.url),target=process.env.PRESIDIUM_MATRIX_PROXY_URL||'http://127.0.0.1:8008';
 // Credential mutations go through the validated, rate-limited auth boundary.
 if(request.method!=='GET'&&/^\/_matrix\/client\/[^/]+\/(login|register|logout(?:\/all)?|account\/password|delete_devices|devices\/[^/]+)\/?$/.test(decodeURIComponent(source.pathname)))return Response.json({errcode:'M_FORBIDDEN',error:'Use Presidium account settings'},{status:403});
 const headers=new Headers();
 for(const name of ['authorization','content-type','accept']){const value=request.headers.get(name);if(value)headers.set(name,value)}
 const body=['GET','HEAD'].includes(request.method)?undefined:await request.arrayBuffer();
 if(body&&body.byteLength>26_000_000)return new Response(null,{status:413});
 if(headers.has('authorization')){
  const policy=await fetchWithRetry((process.env.PRESIDIUM_API_PROXY_URL||'http://127.0.0.1:8000')+'/v1/auth/policy',{headers:{Authorization:headers.get('authorization')!},cache:'no-store'});
  if(!policy)return Response.json({errcode:'M_UNAVAILABLE',error:'Matrix server unavailable'},{status:502});
  if(!policy.ok)return Response.json({errcode:policy.status===401?'M_UNKNOWN_TOKEN':'M_UNAVAILABLE',error:'Session policy rejected request'},{status:policy.status});
 }
 const response=await fetchWithRetry(target+source.pathname+source.search,{method:request.method,headers,body,cache:'no-store',redirect:'manual'},source.pathname.endsWith('/createRoom')?1:3);
 if(!response)return Response.json({errcode:'M_UNAVAILABLE',error:'Matrix server unavailable'},{status:502});
 const result=new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
 for(const name of ['content-type','retry-after','content-disposition']){const value=response.headers.get(name);if(value)result.set(name,value)}
 return new Response(response.body,{status:response.status,headers:result});
}
export {proxy as GET,proxy as POST,proxy as PUT,proxy as DELETE,proxy as PATCH,proxy as OPTIONS,proxy as HEAD};
