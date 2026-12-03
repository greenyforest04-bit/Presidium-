import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {test,expect,type Page} from '@playwright/test';

// Live smoke for feed actions: like/comment/follow must reach the product
// server, not just IndexedDB. Runs against the production build (next start).
const hs='http://localhost:8008';
const apiBase='http://127.0.0.1:8000';
const database=resolve(process.env.PRESIDIUM_TEST_PRODUCT_DB??'../.data/product/product.sqlite3');

test.describe.configure({mode:'serial'});
test.setTimeout(180_000);

async function json(res:Response,label:string){
 if(!res.ok)throw new Error(`${label} -> ${res.status} ${await res.text()}`);
 return res.json();
}

async function registerUI(page:Page,username:string,password:string){
 await page.goto('/');await page.getByRole('button',{name:'Создать аккаунт',exact:true}).click();
 await page.getByLabel('Логин',{exact:true}).fill(username);await page.getByLabel('Отображаемое имя').fill(username);
 await page.getByLabel('Пароль',{exact:true}).fill(password);await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
 await expect(page.getByRole('button',{name:'Профиль',exact:true})).toBeVisible({timeout:45000});
}

async function currentSession(page:Page){
 const s=await page.evaluate(()=>fetch('/api/auth/session').then(r=>r.json()));
 return {userId:s.user_id as string,deviceId:s.device_id as string,accessToken:s.access_token as string};
}

async function hsRegister(username:string,password:string){
 const res=await fetch(`${hs}/_matrix/client/v3/register`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password,auth:{type:'m.login.dummy'}})});
 return json(res,'hs register');
}

async function ensureProductSession(token:string){
 await json(await fetch(`${apiBase}/api/account`,{headers:{Authorization:`Bearer ${token}`}}),'account session');
}

function grantBusiness(userId:string){
 const db=new DatabaseSync(database),now=Date.now();
 try{
  db.prepare(`INSERT INTO subscriptions(user_id,tier,status,period_start,period_end,updated_at,last_event_id)
   VALUES(?,'business','active',?,?,?,'browser-test-fixture')
   ON CONFLICT(user_id) DO UPDATE SET tier='business',status='active',period_start=excluded.period_start,period_end=excluded.period_end,updated_at=excluded.updated_at`)
   .run(userId,now-1000,now+86_400_000,now);
 }finally{db.close()}
}

test('like, comment and follow from the feed UI reach the product server',async({page})=>{
 const suffix=randomUUID().replaceAll('-','').slice(0,8);
 const text=`ЛЕНТА_ДЕЙСТВИЯ_${suffix}`;

 // Author B: real Matrix account -> product session -> business tier -> published post.
 const author=await hsRegister(`feed_author_${suffix}`,randomUUID());
 await ensureProductSession(author.access_token);
 grantBusiness(author.user_id);
 const postId=randomUUID();
 const created=await json(await fetch(`${apiBase}/api/social`,{method:'POST',headers:{Authorization:`Bearer ${author.access_token}`,'Content-Type':'application/json'},body:JSON.stringify({action:'createPost',id:postId,text,mediaIds:[],topics:[]})}),'create post');
 const authorId:string=created.post.authorId;

 // Viewer A: fresh UI account with a product session; the feed is public.
 await registerUI(page,`feed_viewer_${suffix}`,randomUUID());
 const viewer=await currentSession(page);
 await page.evaluate(()=>fetch('/api/account').then(r=>r.json()));
 await page.getByRole('button',{name:'Главная',exact:true}).click();
 const article=page.locator('.journal-post',{hasText:text});
 await expect(article).toBeVisible({timeout:45000});
 expect(viewer.userId).not.toBe(authorId);

 // Like: optimistic UI, then the server agrees.
 const like=article.getByRole('button',{name:'Нравится публикация',exact:true});
 await expect(like).toHaveAttribute('aria-pressed','false');
 await like.click();
 await expect(like).toHaveAttribute('aria-pressed','true');
 await expect(like.locator('small')).toHaveText('1');
 await expect.poll(async()=>{
  const thread=await page.evaluate(id=>fetch('/api/interactions?postId='+id).then(r=>r.json()),postId);
  return {likes:thread.likes,liked:thread.liked};
 },{timeout:15000}).toEqual({likes:1,liked:true});

 // Comment: posted from the dialog, stored in social_comments.
 await article.getByRole('button',{name:'Комментарии',exact:true}).click();
 const dialog=page.locator('.comments-editor');
 await expect(dialog).toBeVisible();
 await expect(dialog).toContainText('синхронизируются с сервером');
 const comment=`Комментарий ${suffix}`;
 await dialog.getByLabel('Комментарий').fill(comment);
 await dialog.getByRole('button',{name:'Добавить',exact:true}).click();
 await expect(dialog.locator('.feed-comment',{hasText:comment})).toBeVisible({timeout:15000});
 await dialog.getByRole('button',{name:'Закрыть комментарии'}).click();
 await expect.poll(async()=>{
  const thread=await page.evaluate(id=>fetch('/api/interactions?postId='+id).then(r=>r.json()),postId);
  return (thread.comments as {text:string}[]).some(c=>c.text===comment);
 },{timeout:15000}).toBe(true);

 // Follow: menu action persists in social_follows for this viewer.
 await article.getByRole('button',{name:'Действия'}).click();
 await page.getByRole('menuitem',{name:'Подписаться'}).click();
 await expect.poll(async()=>{
  const feed=await page.evaluate(()=>fetch('/api/social').then(r=>r.json()));
  return (feed.following as {id:string}[]).some(f=>f.id===authorId);
 },{timeout:15000}).toBe(true);
 await article.getByRole('button',{name:'Действия'}).click();
 await expect(page.getByRole('menuitem',{name:'Отписаться'})).toBeVisible();
});
