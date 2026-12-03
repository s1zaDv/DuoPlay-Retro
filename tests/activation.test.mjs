import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const sb = 'https://database.invalid';
Object.assign(process.env, { SUPABASE_URL: sb, SUPABASE_SERVICE_ROLE_KEY: 'test', SUPABASE_ANON_KEY: 'test',
  SITE_URL: 'https://duoplayretro.netlify.app', APP_ENCRYPTION_KEY: randomBytes(32).toString('base64') });
const { handler } = createRequire(import.meta.url)('../netlify/functions/api.js');
let panel;
globalThis.Deno = { env: {get: k => process.env[k]}, serve: fn => { panel = fn; } };
const src = await readFile(new URL('../supabase/functions/painel/index.ts', import.meta.url),'utf8');
await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
const sha = v => createHash('sha256').update(v).digest('hex');
const uid = '11111111-1111-4111-a111-111111111111';
const auth = 'dpapp_' + 'X'.repeat(43);
function fixture(options={}) {
  const digests = new Set(), issued = [];
  globalThis.fetch = async (url, init = {}) => {
    const {pathname} = new URL(url);
    const b = init.body ? JSON.parse(init.body) : {};
    let result; let status=200;
    if (pathname.endsWith('/rl_hit')) result=true;
    else if (pathname.endsWith('/device_codes')) result=null;
    else if (pathname.endsWith('/device_poll')) {
      result={status:options.poll || 'pending'}; status=options.pollFails ? 503 : 200;
    } else if (pathname.endsWith('/app_token_user')) result=uid;
    else if (pathname.endsWith('/dp_admin_sessions')) result=[{expires_at:new Date(Date.now()+60000),last_seen:new Date(),dp_admins:{id:uid,role:'dono',must_change:false}}];
    else if (pathname.endsWith('/dp_panel_issue')) { digests.add(b.p_digest); issued.push(b); result=uid; }
    else if (pathname.endsWith('/dp_app_license')) { result=b.p_digest === null ? !!options.active : digests.has(b.p_digest); status=options.licenseFails ? 503 : 200; }
    else throw Error('Unexpected fixture route ' + pathname);
    return new Response(JSON.stringify(result),{status});
  };
  return {digests,issued};
}
async function app(path,body) {
  const r=await handler({path:'/api/app/'+path,httpMethod:body?'POST':'GET',headers:{authorization:'Bearer '+auth},body:body?JSON.stringify(body):null});
  return [r.statusCode, JSON.parse(r.body)];
}
async function issue(body) {
  return panel(new Request(sb+'/functions/v1/painel/licenses/issue',{method:'POST',headers:{'x-panel-token':'a'.repeat(64)},body:JSON.stringify(body)}));
}
test('vínculo informa TTL e endereço com código público',async()=>{
  fixture();const [status,d]=await app('device/start',{});assert.equal(status,200);assert.equal(d.expires_in,1800);
  assert.equal(new URL(d.verification_url).searchParams.get('code'),d.user_code);assert.ok(!d.verification_url.includes(d.device_code));
});
for(const state of ['pending','ok','expired']) test('consulta de vínculo '+state,async()=>{
  fixture({poll:state});const [status,d]=await app('device/poll',{device_code:'A'.repeat(44)});
  assert.equal(status,200);assert.equal(d.status,state);assert.equal(!!d.app_token,state==='ok');
});
test('falha transitória preserva o vínculo',async()=>{
  fixture({pollFails:true});assert.equal((await app('device/poll',{device_code:'b'.repeat(44)}))[0],502);
});
for(const [preset,days,seconds] of [['1m',30,null],['3m',90,null],['6m',180,null],['1y',365,null],['perm',null,null],['custom',null,93600]]) test('emissão e resgate '+preset,async()=>{
  const {issued}=fixture();const r=await issue({preset,qty:1,days:1,hours:2});assert.equal(r.status,200);
  const [token]=(await r.json()).tokens;assert.equal(token.length,32);assert.equal(issued[0].p_days,days);
  assert.equal(issued[0].p_seconds,seconds);assert.deepEqual(await app('license/redeem',{token:token.toLowerCase()}),[200,{ok:true}]);
});
test('resgata os dois formatos anteriores',async()=>{
  const {digests}=fixture();
  for (const token of ['DPLY-ABCD-EFGH-JKLM-NPQR-STUV','0123456789abcdef'.repeat(2)]) {
    digests.add(sha(token.replaceAll('-','').toUpperCase()));
    assert.deepEqual(await app('license/redeem',{code:token}),[200,{ok:true}]);
  }
});
test('estado e falha de consulta distintos',async()=>{
  for(const active of [true,false]) {fixture({active});assert.deepEqual(await app('license'),[200,{active}]);}
  fixture({licenseFails:true});assert.equal((await app('license'))[0],502);
});
test('licença desconhecida e duração inválida',async()=>{
  fixture();assert.deepEqual(await app('license/redeem',{token:'DPLY'+'A'.repeat(28)}),[200,{ok:false}]);
  assert.equal((await issue({preset:'invalid'})).status,400);
});
async function validLogin(sessionSaved, claimGranted) {
  const {pbkdf2Sync,createHmac}=await import('node:crypto');
  const email='test@example.invalid', password='fixture', key='fixture-key', salt='11'.repeat(16);
  const secret='A'.repeat(32);
  const step=Math.floor(Date.now()/30000), counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
  const mac=createHmac('sha1',Buffer.alloc(20)).update(counter).digest(), offset=mac[19]&15;
  const code=String((mac.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
  let created=0;
  globalThis.fetch=async(url,init)=>{
    const u=new URL(url);let v=null;let status=200;
    if(u.pathname.endsWith('/rl_hit')) v=true;
    else if(u.pathname.endsWith('/dp_panel_totp')) v=secret;
    else if(u.pathname.endsWith('/dp_admins') && init.method==='GET') v=[{id:uid,email,role:'dono',pass_hash:pbkdf2Sync(password,Buffer.from(salt,'hex'),1000,32,'sha256').toString('hex'),pass_salt:salt,pass_iter:1000,key_hash:sha('dpk:'+key),fails:0,last_totp_step:step-1}];
    else if(u.pathname.endsWith('/dp_admins') && init.method==='PATCH') {assert.equal(u.searchParams.get('last_totp_step'),'lt.'+step);v=claimGranted?[{id:uid}]:[];}
    else if(u.pathname.endsWith('/dp_admin_sessions')) {created++;status=sessionSaved?201:503;}
    else assert.ok(u.pathname.endsWith('/dp_admin_audit'));
    return new Response(JSON.stringify(v),{status});
  };
  const r=await panel(new Request(sb+'/painel/login',{method:'POST',body:JSON.stringify({email,password,key,code})}));
  return [r.status,!!(await r.json()).token,created];
}
test('sessão confirmada pelo banco',async()=>assert.deepEqual(await validLogin(true,true),[200,true,1]));
test('sessão não persistida',async()=>assert.deepEqual(await validLogin(false,true),[500,false,1]));
test('passo de autenticador já consumido',async()=>assert.deepEqual(await validLogin(true,false),[401,false,0]));
