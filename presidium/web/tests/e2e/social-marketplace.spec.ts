import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {test,expect,type Page} from '@playwright/test';

// Real backend + Matrix homeserver. Browser traffic goes through the :5173
// Next.js proxy with the Matrix cookie; provisioning calls hit the API directly
// with an explicit Matrix bearer token (the proxy ignores incoming Authorization).
const hs='http://localhost:8008';
const apiBase='http://127.0.0.1:8000';
const database=resolve(process.env.PRESIDIUM_TEST_PRODUCT_DB??'../.data/product/product.sqlite3');
const moderatorCache=resolve('../.cache/e2e-moderator.json');
const cameraFull=resolve('public/commissionka/camera.webp');
const cameraThumb=resolve('tests/e2e/fixtures/camera-thumb-sm.webp');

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

async function hsLogin(username:string,password:string){
 const res=await fetch(`${hs}/_matrix/client/v3/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'m.login.password',identifier:{type:'m.id.user',user:username},password})});
 return json(res,'hs login');
}

// Creates the product-side user + session rows the domain module needs (FK target).
async function ensureProductSession(token:string){
 await json(await fetch(`${apiBase}/api/account`,{headers:{Authorization:`Bearer ${token}`}}),'account session');
}

async function uploadMedia(token:string,id:string,variant:'full'|'thumb',file:string){
 const bytes=readFileSync(file);
 const res=await fetch(`${apiBase}/api/marketplace/media?id=${id}&variant=${variant}`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'image/webp'},body:bytes});
 await json(res,`upload ${variant}`);
}

async function marketAct(token:string,body:Record<string,unknown>){
 const res=await fetch(`${apiBase}/api/marketplace`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
 return json(res,'marketplace act');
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

test('paid user publishes a post to the server from the feed composer',async({page})=>{
 const suffix=randomUUID().replaceAll('-','').slice(0,8),password=randomUUID(),text=`СЕРВЕРНЫЙ_ПОСТ_${suffix}`;
 await registerUI(page,`social_srv_${suffix}`,password);
 const session=await currentSession(page);
 await page.evaluate(()=>fetch('/api/account').then(r=>r.json()));
 grantBusiness(session.userId);

 await page.getByRole('button',{name:'Главная',exact:true}).click();
 await page.getByTitle('Создать',{exact:true}).click();
 await expect(page.locator('.creation-sheet')).toBeVisible();
 await page.locator('.creation-format-post').click();
 await expect(page.locator('.post-composer')).toBeVisible();

 await page.getByLabel('Текст публикации').fill(text);
 await expect(page.locator('.pc-privacy')).toContainText('На устройстве');
 await page.locator('.pc-privacy').click();
 await expect(page.locator('.pc-privacy')).toContainText('На сервере');
 await expect(page.locator('.pc-publish')).toContainText('На сервер');
 await page.locator('.pc-publish').click();

 await expect(page.locator('.journal-post',{hasText:text})).toBeVisible({timeout:30000});
});

test('buyer purchases an approved listing and confirms sandbox payment via UI',async({page})=>{
 const suffix=randomUUID().replaceAll('-','').slice(0,8);
 const sellerUser=`market_seller_${suffix}`,sellerPass=randomUUID();
 const title=`E2E смартфон ${suffix}`,mediaId=randomUUID();

 // Seller: real Matrix account -> product session -> paid tier -> listing.
 const seller=await hsRegister(sellerUser,sellerPass);
 await ensureProductSession(seller.access_token);
 grantBusiness(seller.user_id);
 await uploadMedia(seller.access_token,mediaId,'full',cameraFull);
 await uploadMedia(seller.access_token,mediaId,'thumb',cameraThumb);
 const created=await marketAct(seller.access_token,{
  action:'create',id:randomUUID(),category:'electronics',condition:'new',sellerType:'private',
  title,description:'Почти новый смартфон в комплекте с зарядкой и чехлом, без царапин.',city:'Москва',
  priceKopecks:1_500_000,photoIds:[mediaId],specs:[],acceptedRules:true,conditionDeclaration:false,
 });
 const listingId:string=created.listing.id,revision:number=created.listing.revision;

 // Moderator: cached real account approves the pending listing.
 const moderator=JSON.parse(readFileSync(moderatorCache,'utf8'));
 const mod=await hsLogin(moderator.username,moderator.password);
 await ensureProductSession(mod.access_token);
 await marketAct(mod.access_token,{action:'moderateListing',listingId,revision,decision:'approve',conditionVerified:true,rightToSellVerified:true});

 // Buyer: real Matrix account via UI -> paid tier -> purchase through the UI.
 await registerUI(page,`market_buyer_${suffix}`,randomUUID());
 const buyer=await currentSession(page);
 await page.evaluate(()=>fetch('/api/account').then(r=>r.json()));
 grantBusiness(buyer.userId);

 await page.getByRole('button',{name:'Главная',exact:true}).click();
 await page.getByRole('tab',{name:'Комиссионка',exact:true}).click();
 await expect(page.locator('.commissionka')).toBeVisible({timeout:30000});
 await page.getByLabel('Поиск по объявлениям').fill(title);
 const card=page.locator('.market-card',{hasText:title});
 await expect(card).toBeVisible({timeout:30000});
 await card.locator('.market-card-open').click();

 await page.getByRole('button',{name:'Оформить заказ (тестовый контур)'}).click();
 await page.getByRole('button',{name:'Подтвердить тестовую оплату (деньги не списываются)'}).click();
 await expect(page.locator('.market-fixture-notice b')).toHaveText('Тестовая оплата подтверждена (деньги не списываются)',{timeout:30000});
});

test('free user without subscription hits the marketplace paywall when trying to sell',async({page})=>{
 await registerUI(page,`market_free_${randomUUID().replaceAll('-','').slice(0,8)}`,randomUUID());

 await page.getByRole('button',{name:'Главная',exact:true}).click();
 await page.getByRole('tab',{name:'Комиссионка',exact:true}).click();
 await expect(page.locator('.commissionka')).toBeVisible({timeout:30000});

 await page.getByTitle('Создать',{exact:true}).click();
 await expect(page.locator('.creation-sheet')).toBeVisible();
 await page.locator('.creation-market-action').click();

 await expect(page.locator('.market-paywall')).toBeVisible({timeout:30000});
 await expect(page.locator('.market-paywall')).toContainText('Прямые сделки');
 await expect(page.locator('.market-paywall')).toContainText('С Presidium Plus');
});
