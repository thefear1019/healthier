import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import * as CFG from './config.js';
const { SUPABASE_URL, SUPABASE_ANON_KEY } = CFG;
const HOME=location.origin+location.pathname;

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const dkey=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parseDay=k=>{const[a,b,c]=k.split('-').map(Number);return new Date(a,b-1,c)};
const addDays=(k,n)=>{const d=parseDay(k);d.setDate(d.getDate()+n);return dkey(d)};
const num=v=>{const n=Number(v);return isFinite(n)&&n>0?n:0};

const NUT=[['kcal','Calories','kcal',2000],['protein','Protein','g',50],['fiber','Fibre','g',28],['carbs','Carbs','g',275],['fat','Fat','g',78],
['satfat','Saturated fat','g',20,1],['sugar','Added sugar','g',50,1],['sodium','Sodium','mg',2300,1],
['vitK','Vitamin K','mcg',120],['vitD','Vitamin D','mcg',20],['vitC','Vitamin C','mg',90],['vitA','Vitamin A','mcg',900],['b12','Vitamin B12','mcg',2.4],['folate','Folate','mcg',400],
['calcium','Calcium','mg',1300],['iron','Iron','mg',18],['magnesium','Magnesium','mg',420],['potassium','Potassium','mg',4700],['zinc','Zinc','mg',11],['omega3','Omega-3','g',1.6]];
const TAGS=['dairy','egg','gluten','soy','nuts','peanut','fish','shellfish','nightshades','red meat','processed meat','alcohol','added sugar','fried','ultra-processed','caffeine','spicy','citrus','legumes','leafy greens','whole grains'];
const GOALS=['Find food sensitivities','Eat healthier overall','Reduce inflammation','Manage weight','More protein','More vegetables'];
const DEFSUS=['dairy','egg','gluten','nightshades','alcohol','added sugar','soy'];
const DEFSYM='Skin flare, Itch, Bloating, Fatigue, Joint pain';

let docs={},store=null,day=dkey(new Date()),photo=null,thumb=null,sample=null,canImg=false;
let prof={goals:['Find food sensitivities'],suspects:['dairy','egg','gluten'],sym:DEFSYM};
let sb=null,session=null,started=false;

/* ---------- Claude, through our own server ---------- */
const blobB64=b=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]);r.onerror=no;r.readAsDataURL(b)});
async function callClaude(messages,json,tier){
  const{data,error}=await sb.functions.invoke('claude',{body:{messages,json,tier}});
  if(error){
    let st=error.context?.status,d={};try{d=await error.context.json()}catch(e){}
    const e=new Error(d.error||'failed');e.code=d.error==='daily_limit'?'daily_limit':st===429?'rate_limited':st===403?'not_granted':d.error;throw e;
  }
  return data?.text||'';
}
async function toMessages(p,o){
  if(Array.isArray(p))return p;
  const content=[];
  for(const im of (o?.images||[]))content.push({type:'image',source:{type:'base64',media_type:'image/jpeg',data:await blobB64(im)}});
  content.push({type:'text',text:p});
  return [{role:'user',content}];
}
function parseJSON(t){
  const s=t.replace(/^```(?:json)?\s*|\s*```$/g,'').trim();
  try{return JSON.parse(s)}catch(e){const a=s.indexOf('{'),b=s.lastIndexOf('}');if(a>=0&&b>a)return JSON.parse(s.slice(a,b+1));throw e}
}
function makeSample(){
  const f=async(p,o)=>{const text=await callClaude(await toMessages(p,o),false,o?.modelTier);o?.onText?.({text});return{text}};
  f.json=async(p,o)=>parseJSON(await callClaude(await toMessages(p,o),true,o?.modelTier));
  f.limits=async()=>({images:true});
  return f;
}

/* ---------- sign in and storage (Supabase) ---------- */
async function boot(){
  render();
  if(!/^https:/.test(SUPABASE_URL)){$('lMsg').textContent=notReady;return}
  sb=createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{flowType:'pkce'}});
  sb.auth.onAuthStateChange((ev,s)=>{if(s&&!started)start(s);if(ev==='SIGNED_OUT')location.reload()});
  const s=(await sb.auth.getSession()).data.session;
  if(s)start(s);else document.body.classList.add('out');
}
const notReady='Sign-in is not switched on yet. The site owner still needs to connect Supabase (steps 1 and 2 of the setup guide).';
$('gLogin').addEventListener('click',async()=>{
  if(!sb){$('lMsg').textContent=notReady;return}
  $('gLogin').disabled=true;$('lMsg').textContent='Opening Google…';
  try{
    const st=await fetch(SUPABASE_URL+'/auth/v1/settings',{headers:{apikey:SUPABASE_ANON_KEY}}).then(r=>r.ok?r.json():null);
    if(st&&st.external&&!st.external.google){$('lMsg').textContent='Google sign-in is not switched on yet. Use the email link below for now.';return}
    const{error}=await sb.auth.signInWithOAuth({provider:'google',options:{redirectTo:HOME}});
    if(error)$('lMsg').textContent='Google sign-in failed: '+error.message;
  }catch(e){$('lMsg').textContent='Could not reach the sign-in service. Check your connection and try again.'}
  finally{$('gLogin').disabled=false}
});
$('eForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!sb){$('lMsg').textContent=notReady;return}
  const email=$('eMail').value.trim();if(!email)return;
  $('eBtn').disabled=true;$('lMsg').textContent='Sending…';
  const{error}=await sb.auth.signInWithOtp({email,options:{emailRedirectTo:HOME}});
  $('eBtn').disabled=false;
  $('lMsg').textContent=error?'Could not send: '+error.message:'Check your email and tap the link to sign in.';
});
$('signout').addEventListener('click',()=>sb&&sb.auth.signOut());

async function start(s){
  started=true;session=s;const uid=s.user.id;
  document.body.classList.remove('out');
  $('status').textContent='Loading…';
  sample=makeSample();canImg=true;
  try{
    const m={};
    for(let from=0;;from+=1000){
      const{data,error}=await sb.from('entries').select('id,data').range(from,from+999);
      if(error)throw error;
      data.forEach(r=>{m[r.id]=r.data});
      if(data.length<1000)break;
    }
    docs=m;$('status').textContent=s.user.email||'Signed in';
  }catch(e){$('status').textContent='Could not reach saved data'}
  store={
    put:async(id,o)=>{docs[id]=o;render();const{error}=await sb.from('entries').upsert({user_id:uid,id,data:o,updated_at:new Date().toISOString()});if(error)throw error},
    del:async id=>{delete docs[id];render();const{error}=await sb.from('entries').delete().eq('id',id);if(error)throw error}
  };
  sb.channel('entries-'+uid).on('postgres_changes',{event:'*',schema:'public',table:'entries',filter:'user_id=eq.'+uid},p=>{
    if(p.eventType==='DELETE'){if(p.old?.id)delete docs[p.old.id]}else if(p.new?.id)docs[p.new.id]=p.new.data;
    loadProfile();render();
  }).subscribe();
  loadProfile();render();loadCheck();
  checkAdmin();
}
let profLoaded=false;
function loadProfile(){
  const p=docs.profile;if(p){prof={...prof,...p}}
  if(!profLoaded||p){fillProfile();profLoaded=true}
}

function ctx(){
  const p=prof;
  return `About the user: age ${p.age||'?'}, sex ${p.sex||'?'}, height ${p.h||'?'} cm, weight ${p.w||'?'} kg, activity factor ${p.act||'?'}, weight goal ${p.wg>0?'gain':p.wg<0?'lose':'maintain'}. Conditions: ${p.cond||'none given'}. Medications/supplements: ${p.meds||'none given'}. Avoids/allergies: ${p.all||'none'}. Goals: ${[...(p.goals||[]),p.goal].filter(Boolean).join('; ')||'eat healthier'}. Foods they are testing for sensitivity: ${(p.suspects||[]).join(', ')||'none'}. Analysis points they ticked (focus on these): ${focusList().join('; ')||'general healthy eating'}.`;
}
const nutSpec=NUT.map(n=>`"${n[0]}": number (${n[2]})`).join(', ');

/* ---------- photo ---------- */
function loadImg(f){return new Promise((ok,no)=>{const u=URL.createObjectURL(f),i=new Image();i.onload=()=>ok({i,u});i.onerror=no;i.src=u})}
function shrink(img,max,q,asUrl){const s=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*s);c.height=Math.round(img.height*s);c.getContext('2d').drawImage(img,0,0,c.width,c.height);return asUrl?c.toDataURL('image/jpeg',q):new Promise(r=>c.toBlob(r,'image/jpeg',q))}
function sq(img,size){const c=document.createElement('canvas');c.width=c.height=size;const m=Math.min(img.width,img.height);c.getContext('2d').drawImage(img,(img.width-m)/2,(img.height-m)/2,m,m,0,0,size,size);return c.toDataURL('image/jpeg',.62)}
async function takeFile(f){
  if(!f||!f.type.startsWith('image/'))return;
  try{const{i,u}=await loadImg(f);photo=await shrink(i,1024,.82);thumb=sq(i,160);const p=$('preview');p.src=u;p.style.display='block';$('amsg').textContent=''}
  catch(e){$('amsg').textContent='Could not open that image. Try a JPEG or PNG.'}
  updAnalyze();
}
function growNote(){const t=$('mnote');t.style.height='44px';if(t.value)t.style.height=Math.min(140,t.scrollHeight+3)+'px'}
function updFoot(){$('addFoot').style.display=(photo||$('mnote').value.trim()||$('amsg').textContent.trim())?'':'none'}
new MutationObserver(updFoot).observe($('amsg'),{childList:true,subtree:true,characterData:true});
function updAnalyze(){updFoot();$('analyze').disabled=!sample||!store||!(photo&&canImg||$('mnote').value.trim())}
$('file').addEventListener('change',e=>takeFile(e.target.files[0]));
$('cam').addEventListener('change',e=>takeFile(e.target.files[0]));
$('mnote').addEventListener('input',()=>{growNote();updAnalyze()});
const drop=$('drop');
drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('over')});
drop.addEventListener('dragleave',()=>drop.classList.remove('over'));
drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('over');takeFile(e.dataTransfer.files[0])});
function clearForm(){photo=thumb=null;$('file').value='';$('cam').value='';$('preview').style.display='none';$('mnote').value='';growNote();$('amsg').textContent='';updAnalyze()}
$('clear').addEventListener('click',clearForm);

const PCT=[[0,'None'],[25,'Quarter'],[50,'Half'],[75,'3/4'],[100,'Full']];
const pctLbl=v=>(PCT.find(x=>x[0]===v)||[v,v+'%'])[1];
async function analyzeMeal(note,img){
  const prompt=`You are a careful nutrition analyst. ${img?'Look at the attached meal photo.':'There is no photo; use the description.'}
User's description or note: ${note||'(none)'}
${ctx()}
List items the way they were SERVED, not by ingredient: one item per dish, drink or separately served side. A combined dish is ONE item even if it has several components (e.g. curry pork rice with egg, nasi lemak, char siu noodles, a sandwich, a salad bowl). Only split when things come as separate plates, bowls, cups or packs (e.g. noodles + iced coffee + a side of fried egg on its own plate). For EACH item give the full serving as shown or described and its own nutrients for that full serving. The user will set how much of each they actually ate afterwards, so do not reduce amounts yourself unless the note says so. Tag the meal with every applicable tag from this list: ${TAGS.join(', ')}; add any other food the user is testing (${(prof.suspects||[]).join(', ')}) if present, using the same spelling. Include hidden ingredients that are very likely (butter, eggs in baked goods, milk in sauces, wheat in breading).
Return JSON only:
{"isFood": boolean, "name": short meal name, "items": [{"food": short name, "portion": string, "n": {${nutSpec}}}], "tags": [string], "score": integer 1-10 healthiness for this person, "notes": one or two plain sentences on how this meal fits their conditions and goals, "when": {"daysAgo": integer, "time": "HH:MM" 24-hour or null} or null}
"when": only if the user's note says when they ate it (e.g. "dinner yesterday", "lunch at 1pm", "last night"). daysAgo counts back from the day they are logging (0 = same day, 1 = yesterday). If only a meal word is given use a typical time: breakfast 08:00, lunch 13:00, tea 16:00, dinner 19:30, supper 22:00. Otherwise null.`;
  return sample.json(prompt,img?{images:[img],modelTier:'default'}:{modelTier:'default'});
}
function cleanN(src){const n={};NUT.forEach(([k])=>n[k]=num(src?.[k]));return n}
function mealTotals(m){
  const n={};NUT.forEach(([k])=>n[k]=0);
  const its=(m.items||[]).filter(i=>i.n);
  if(its.length)its.forEach(i=>{const f=(i.pct??100)/100;NUT.forEach(([k])=>n[k]+=num(i.n[k])*f)});
  else{const f=(m.pct??100)/100,b=m.base||m.n||{};NUT.forEach(([k])=>n[k]=num(b[k])*f)}
  NUT.forEach(([k])=>n[k]=Math.round(n[k]*10)/10);return n;
}
function cleanMeal(r){
  const items=(Array.isArray(r?.items)?r.items:[]).slice(0,20).map(i=>({food:String(i?.food||'').slice(0,60),portion:String(i?.portion||'').slice(0,80),n:cleanN(i?.n),pct:100}));
  const m={name:String(r?.name||'Meal').slice(0,80),items,tags:(Array.isArray(r?.tags)?r.tags:[]).map(t=>String(t).toLowerCase().trim()).filter(Boolean).slice(0,20),score:Math.max(1,Math.min(10,Math.round(Number(r?.score)||5))),notes:String(r?.notes||'')};
  if(!items.some(i=>NUT.some(([k])=>i.n[k]))&&r?.n){m.items=items.map(({n,...i})=>i);m.base=cleanN(r.n);m.pct=100}
  m.n=mealTotals(m);return m;
}
const errMsg=(e,def)=>e?.code==='daily_limit'?'You have used today\'s free Claude requests. They reset tomorrow.':e?.code==='rate_limited'?'Too many requests. Wait a minute and try again.':e?.code==='not_granted'?'This account is not allowed to use Claude on this site.':e?.code==='bad_api_key'?'The Claude API key in Supabase is missing or wrong.':def;
$('analyze').addEventListener('click',async()=>{
  const btn=$('analyze'),note=$('mnote').value.trim(),img=canImg?photo:null;
  btn.disabled=true;$('amsg').innerHTML='<span class="spin"></span> Looking at your meal…';
  try{
    const r=await analyzeMeal(note,img);
    if(r&&r.isFood===false){$('amsg').textContent='That doesn\'t look like food. Try another photo or add a note.';updAnalyze();return}
    const now=new Date();let dd=day===dkey(now)?now:new Date(parseDay(day).setHours(12));
    const w=r&&r.when;
    if(w&&typeof w==='object'){const ago=Math.max(0,Math.min(30,Math.round(Number(w.daysAgo)||0))),mt=/^(\d{1,2}):(\d{2})$/.exec(String(w.time||''));
      if(ago||mt){const x=parseDay(addDays(day,-ago));if(mt)x.setHours(+mt[1],+mt[2]);else x.setHours(dd.getHours(),dd.getMinutes());if(x<=now)dd=x}}
    const m=cleanMeal(r);m.kind='meal';m.t=dd.getTime();m.day=dkey(dd);m.note=note;m.thumb=thumb||'';
    const id='m-'+m.t+'-'+Math.random().toString(36).slice(2,6);
    docs[id]=m;lastNew=id;setTimeout(()=>{lastNew=null;renderMeals()},4000);await store.put(id,m);
    clearForm();$('amsg').textContent='Saved: '+m.name+'. Set how much of each you had.';
    openMeal(id);
  }catch(e){$('amsg').textContent=errMsg(e,'Analysis failed. Try again.');updAnalyze()}
});
/* ---------- data helpers ---------- */
const meals=()=>Object.entries(docs).filter(([,d])=>d?.kind==='meal').map(([id,d])=>({id,...d})).sort((a,b)=>a.t-b.t);
const checks=()=>Object.entries(docs).filter(([,d])=>d?.kind==='checkin').map(([id,d])=>({id,...d})).sort((a,b)=>a.day<b.day?1:-1);
function totals(list){const t={};NUT.forEach(([k])=>t[k]=0);list.forEach(m=>NUT.forEach(([k])=>t[k]+=num(m.n?.[k])));return t}
const scColor=s=>s>=7?'#2f7a4f':s>=5?'#b58500':'#c2410c';
function baseTargets(){
  const p=prof,a=Number(p.age)||0,sx=p.sex,f=sx==='Female',m=sx==='Male',w=Number(p.w)||0,h=Number(p.h)||0,act=Number(p.act)||1.375;
  const pick=(mv,fv)=>m?mv:f?fv:(mv+fv)/2;
  let kcal=2000;
  if(a&&w&&h){kcal=(10*w+6.25*h-5*a+(m?5:f?-161:-78))*act+(Number(p.wg)||0);kcal=Math.max(f?1200:1400,Math.round(kcal/10)*10)}
  const teen=a&&a<19,old=a>=51,o70=a>70;
  const prot=w?Math.round(w*((p.goals||[]).includes('More protein')?1.2:0.8)):pick(56,46);
  return{kcal,protein:prot,carbs:Math.round(kcal*.5/4),fat:Math.round(kcal*.3/9),fiber:Math.round(kcal/1000*14),
    satfat:Math.round(kcal*.1/9),sugar:Math.round(kcal*.1/4),sodium:2300,
    vitK:pick(120,90),vitD:o70?20:15,vitC:pick(90,75),vitA:pick(900,700),b12:2.4,folate:400,
    calcium:teen?1300:(o70||(f&&old))?1200:1000,iron:teen?pick(11,15):(f&&!old)?18:8,
    magnesium:teen?pick(410,360):a&&a<31?pick(400,310):pick(420,320),potassium:pick(3400,2600),zinc:teen?pick(11,9):pick(11,8),omega3:pick(1.6,1.1)};
}
function targets(){const t=baseTargets();(prof.adj||[]).forEach(x=>{if(x&&x.key in t&&num(x.target))t[x.key]=num(x.target)});return t}
function slotOf(d){const h=d.getHours()+d.getMinutes()/60;return h<5?'Late-night snack':h<10.5?'Breakfast':h<11.75?'Brunch':h<15?'Lunch':h<17.5?'Afternoon snack':h<21.5?'Dinner':'Supper'}
const symList=()=>String(prof.sym||DEFSYM).split(',').map(s=>s.trim()).filter(Boolean).slice(0,10);
function bars(t,days,keys){
  const T=targets();
  return NUT.filter(n=>!keys||keys.includes(n[0])).map(([k,l,u,,lim])=>{
    const tg=T[k],v=t[k]/days,p=v/tg*100,cls=lim?(p>100?'hi':''):(p<60?'low':'');
    return `<div class="bar ${cls}"><span class="lb">${l}</span><span class="t"><span class="f" style="width:${Math.min(100,p).toFixed(0)}%"></span></span><span class="v">${Math.round(p)}%</span></div>`}).join('');
}

/* ---------- daily intake ---------- */
const fmtN=v=>{const x=v>=100?Math.round(v):Math.round(v*10)/10;return x.toLocaleString()};
function intakeRows(t,keys,warnLow){
  const T=targets();
  return NUT.filter(n=>keys.includes(n[0])).map(([k,l,u,,lim])=>{const v=t[k],tg=T[k],p=tg?v/tg*100:0,cls=lim?(p>100?'hi':''):(warnLow&&p<60?'low':'');
    return `<div class="ib2 ${cls}"><span>${l}</span><span class="t"><span class="f" style="width:${Math.min(100,p).toFixed(0)}%"></span></span><span class="v"><b>${fmtN(v)}</b> / ${lim?'max ':''}${fmtN(tg)} ${u}</span></div>`}).join('');
}
function renderIntake(){
  const isT=day===dkey(new Date()),list=meals().filter(m=>m.day===day),t=totals(list);
  $('intakeH').textContent=isT?'Daily intake today':'Daily intake';
  $('intake').innerHTML=intakeRows(t,['kcal','protein','carbs','fat','fiber','sugar','sodium','satfat'],!isT);
  $('intakeMore').innerHTML=intakeRows(t,['vitK','vitD','vitC','vitA','b12','folate','calcium','iron','magnesium','potassium','zinc','omega3'],!isT);
}

/* ---------- advice ---------- */
function adviceFor(list,frac,w='so far'){
  const T=targets(),t=totals(list),tags=new Set(list.flatMap(m=>m.tags||[])),out=[];
  const r=k=>t[k]/(T[k]*frac);
  if(!list.length)return out;
  if(r('sugar')>1||t.sugar>=15*list.length)out.push(['down','Decrease sugar','sugar',`About ${Math.round(t.sugar)} g added sugar ${w}. Ask for kurang manis or kosong drinks, and swap sweet snacks for fruit.`]);
  if(r('sodium')>1)out.push(['down','Decrease salt','salt',`About ${Math.round(t.sodium).toLocaleString()} mg sodium ${w}. Go easy on soy sauce, sambal, gravy and soup broth, and skip instant noodles.`]);
  if(r('satfat')>1||tags.has('fried'))out.push(['down','Less fried and fatty food','fried','Pick steamed, grilled or soup dishes over fried ones next time.']);
  if(r('fiber')<.6||!tags.has('leafy greens'))out.push(['up','Increase vegetables','veg',`Only ${Math.round(t.fiber)} g fibre ${w}. Add a plate of sayur, kangkung, sawi, broccoli or ulam to your next meal.`]);
  if(r('vitK')<.5)out.push(['up','More leafy greens for vitamin K','leaf','Spinach, kailan, sawi or bayam cover a day\'s vitamin K in one serving.']);
  if(r('protein')<.6)out.push(['up','Add some protein','egg','Eggs, fish, chicken, tofu, tempeh or dhal at your next meal.']);
  if(tags.has('ultra-processed')||tags.has('processed meat'))out.push(['down','Fewer processed foods','can','Sausages, nuggets and instant food add salt and additives. Choose fresh options where you can.']);
  if(r('omega3')<.4&&(prof.cond||'').trim())out.push(['up','Oily fish this week','fish','Ikan kembung, sardines or salmon add omega-3, which helps calm inflammation.']);
  return out.slice(0,4);
}
const ICON={
 sugar:'<rect x="5" y="14" width="11" height="11" rx="2" fill="#fff" stroke="currentColor" stroke-width="2"/><rect x="16" y="14" width="11" height="11" rx="2" fill="#fff" stroke="currentColor" stroke-width="2"/><rect x="10.5" y="4" width="11" height="10" rx="2" fill="#fff" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="18" r="1" fill="currentColor"/><circle cx="21" cy="21" r="1" fill="currentColor"/><circle cx="16" cy="8" r="1" fill="currentColor"/>',
 salt:'<path d="M10 12h12l-1.5 15h-9z" fill="#fff" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 12a6 6 0 0 1 12 0" fill="currentColor"/><circle cx="14" cy="8" r=".9" fill="#fff"/><circle cx="18" cy="8" r=".9" fill="#fff"/><circle cx="16" cy="5.5" r=".9" fill="#fff"/>',
 fried:'<path d="M20 5a7 7 0 0 1 4 12c-2 2-5 2-7 1l-5 5a2.5 2.5 0 1 1-3-3l5-5c-1-2-1-5 1-7a7 7 0 0 1 5-3z" fill="#d9a441" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
 veg:'<circle cx="11" cy="12" r="5" fill="#3f9a5c"/><circle cx="18" cy="9" r="5" fill="#3f9a5c"/><circle cx="21" cy="15" r="5" fill="#3f9a5c"/><path d="M14 16l2 11h2l1-11" fill="#a7d48a" stroke="#2f7a4f" stroke-width="1.5"/>',
 leaf:'<path d="M6 26C6 12 14 6 27 5c0 13-7 21-21 21z" fill="#3f9a5c"/><path d="M6 26L20 12" stroke="#fff" stroke-width="2" stroke-linecap="round"/>',
 egg:'<ellipse cx="16" cy="17" rx="10" ry="9" fill="#fff" stroke="currentColor" stroke-width="2"/><circle cx="16" cy="17" r="4.5" fill="#f5b700"/>',
 can:'<rect x="8" y="5" width="16" height="22" rx="3" fill="#fff" stroke="currentColor" stroke-width="2"/><path d="M8 11h16M8 21h16" stroke="currentColor" stroke-width="2"/><path d="M12 16h8" stroke="#c2410c" stroke-width="3"/>',
 fish:'<path d="M4 16c4-7 14-8 20 0-6 8-16 7-20 0z" fill="#6ba3c7" stroke="currentColor" stroke-width="2"/><path d="M24 16l5-5v10z" fill="#6ba3c7" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="10" cy="15" r="1.4" fill="currentColor"/>'};
function tipHtml(a,pre){
  if(!a.length)return '';
  return `<div class="tgrid">${a.map(([d,h,ic],i)=>`<button type="button" class="tbtn ${d}" data-tip="${pre}${i}" aria-expanded="false"><span class="tic"><svg viewBox="0 0 32 32" aria-hidden="true">${ICON[ic]||''}</svg><i>${d==='up'?'↑':'↓'}</i></span><span class="tl">${({sugar:'Sugar',salt:'Salt',fried:'Fried food',veg:'Vegetables',leaf:'Leafy greens',egg:'Protein',can:'Processed food',fish:'Oily fish'})[ic]||esc(h)}</span></button>`).join('')}</div>
  ${a.map(([d,h,ic,x],i)=>`<div class="tdet" id="td-${pre}${i}" hidden><b>${esc(h)}</b><span>${esc(x)}</span></div>`).join('')}`;
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-tip]');if(!b)return;const box=b.closest('#tips,#mTips'),id='td-'+b.dataset.tip,open=b.getAttribute('aria-expanded')==='true';
  box.querySelectorAll('[data-tip]').forEach(x=>x.setAttribute('aria-expanded','false'));box.querySelectorAll('.tdet').forEach(x=>x.hidden=true);
  if(!open){b.setAttribute('aria-expanded','true');document.getElementById(id).hidden=false}});
function renderTips(){
  const now=new Date(),isT=day===dkey(now),list=meals().filter(m=>m.day===day);
  const frac=isT?Math.min(1,Math.max(.35,(now.getHours()+now.getMinutes()/60-6)/14)):1;
  const a=adviceFor(list,frac);
  $('tipsCard').style.display=a.length?'':'none';
  $('tipsH').textContent=isT?'Tips for today':'Tips from this day';
  $('tips').innerHTML=tipHtml(a,'d');
}

/* ---------- meal history ---------- */
let showDays=7,lastNew=null;
const tm=t=>new Date(t).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
const mealRow=m=>`<button class="mrow${m.id===lastNew?' new':''}" data-open="${esc(m.id)}">${m.thumb&&m.thumb.startsWith('data:image/jpeg')?`<img src="${esc(m.thumb)}" alt="">`:'<span class="ph"></span>'}
  <span class="mt"><strong>${slotOf(new Date(m.t))} <span class="mute">(${tm(m.t)})</span></strong><span class="mn">${esc(m.name)}</span></span>
  <span class="mk"><span class="score" style="background:${scColor(m.score)}">${m.score}</span><span class="mute">${Math.round(num(m.n?.kcal))} kcal</span></span></button>`;
function renderMeals(){
  const by={};meals().forEach(m=>(by[m.day]=by[m.day]||[]).push(m));
  const days=Object.keys(by).sort().reverse(),today=dkey(new Date()),yest=addDays(today,-1);
  if(!days.length){$('meals').innerHTML='<p class="mute">No meals logged yet. Add your first one above.</p>';return}
  $('meals').innerHTML=days.slice(0,showDays).map(d=>{
    const list=by[d],t=totals(list),dt=parseDay(d);
    const full=dt.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}).replace(',','')+(dt.getFullYear()!==new Date().getFullYear()?' '+dt.getFullYear():'');
    const nm=d===today?'Today':d===yest?'Yesterday':'';
    return `<div class="dayblk${d===day?' sel':''}"><button class="dayhd" data-day="${d}"><span class="dn">${nm?`<strong>${nm}</strong> <span class="mute">· ${full}</span>`:`<strong>${full}</strong>`}</span><span class="mute dk">${list.length} meal${list.length>1?'s':''} · ${Math.round(t.kcal).toLocaleString()} kcal</span></button>
    ${list.map(mealRow).join('')}</div>`}).join('')
    +(days.length>showDays?'<button class="alt" id="moreDays" style="width:100%;margin-top:8px">Show earlier days</button>':'');
}
$('meals').addEventListener('click',e=>{
  if(e.target.closest('#moreDays')){showDays+=7;renderMeals();return}
  const d=e.target.closest('[data-day]')?.dataset.day;if(d){const top=e.target.closest('[data-day]').getBoundingClientRect().top;day=d;render();const n=document.querySelector(`#meals [data-day="${d}"]`);if(n)scrollBy(0,n.getBoundingClientRect().top-top)}
});

/* ---------- today ---------- */
function renderToday(){
  const today=dkey(new Date());
  renderClock();
  $('next').disabled=day>=today;
  const list=meals().filter(m=>m.day===day),t=totals(list);
  const avg=list.length?(list.reduce((a,m)=>a+m.score,0)/list.length).toFixed(1):'–';
  const TT=targets(),mb=(v,tg)=>`<span class="mb"><span style="width:${Math.min(100,v/tg*100).toFixed(0)}%"></span></span><span class="mute of">of ${fmtN(tg)}</span>`;
  $('dayStats').innerHTML=[['Meals',list.length],['Calories',Math.round(t.kcal)+mb(t.kcal,TT.kcal)],['Protein',Math.round(t.protein)+' g'+mb(t.protein,TT.protein)],['Score',avg]].map(([a,b])=>`<div class="stat"><span class="mute">${a}</span><b>${b}</b></div>`).join('');
  $('dayBars').innerHTML=list.length?bars(t,1,['protein','fiber','vitK','vitD','vitC','calcium','iron','sugar','sodium']):'';
  renderMeals();renderTips();renderIntake();
  const s=docs['sum-'+day];$('daySum').innerHTML=s?`<p>${esc(s.text)}</p>`:'';
}
function renderClock(){
  const now=new Date(),isT=day===dkey(now);
  $('dayTitle').textContent=isT?'Today':parseDay(day).toLocaleDateString(undefined,{weekday:'long'});
  $('daySub').textContent=isT?now.toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'})+' · '+now.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):parseDay(day).toLocaleDateString(undefined,{day:'numeric',month:'long',year:'numeric'});
  const lb=isT?'Add your '+slotOf(now).toLowerCase():'Add a meal to this day';$('slotLbl').textContent=lb;$('mnote').placeholder=lb+'…';
}
let clockDay=dkey(new Date());
setInterval(()=>{const k=dkey(new Date());if(k!==clockDay){if(day===clockDay)day=k;clockDay=k;render()}else renderClock()},20000);
$('prev').addEventListener('click',()=>{day=addDays(day,-1);render()});
$('next').addEventListener('click',()=>{day=addDays(day,1);render()});
$('meals').addEventListener('click',e=>{const id=e.target.closest('[data-open]')?.dataset.open;if(id)openMeal(id)});
$('sumBtn').addEventListener('click',async()=>{
  const list=meals().filter(m=>m.day===day);if(!list.length){$('sumMsg').textContent='Log a meal first.';return}
  if(!sample){$('sumMsg').textContent='Sign in first.';return}
  $('sumMsg').innerHTML='<span class="spin"></span>';
  try{const t=totals(list);
    const r=await sample(`${ctx()}\nMeals today: ${list.map(m=>`${m.name} (${(m.items||[]).map(i=>i.food).join(', ')}; tags ${(m.tags||[]).join(', ')})`).join(' | ')}\nEstimated totals: ${NUT.map(([k,l,u])=>`${l} ${Math.round(t[k]*10)/10}${u}`).join(', ')}.\nWrite a friendly 3-4 sentence summary of today's eating: what went well, the one biggest gap or excess, and one concrete food to add tomorrow that suits their conditions. Plain text, no headings, no markdown.`,{modelTier:'default'});
    await store.put('sum-'+day,{kind:'sum',day,text:r.text.slice(0,1500)});$('sumMsg').textContent='';
  }catch(e){$('sumMsg').textContent=errMsg(e,'Summary failed. Try again.')}
});

$('dlgX').addEventListener('click',()=>$('dlg').close());
let dlgSave=null;
$('dlgOk').addEventListener('click',async()=>{if(dlgSave)await dlgSave();else $('dlg').close()});
$('dlg').addEventListener('click',e=>{if(e.target===$('dlg'))$('dlg').close()});
function openMeal(id){
  const m0=docs[id];if(!m0)return;
  const m=JSON.parse(JSON.stringify(m0));
  const perItem=(m.items||[]).some(i=>i.n);
  if(!perItem&&!m.base)m.base={...(m.n||{})};
  const rows=perItem?m.items.map((i,n)=>[n,i.food,i.portion,i.pct??100]):[[-1,'Whole meal','',m.pct??100]];
  $('dlgBody').innerHTML=`${m.thumb&&m.thumb.startsWith('data:image/jpeg')?`<img src="${esc(m.thumb)}" alt="" style="width:100%;max-height:200px;object-fit:cover;border-radius:12px;margin-bottom:10px">`:''}<h3>${esc(m.name)}</h3>
  <p class="mute" style="margin:0" id="dHead"></p>
  <div class="dtrow"><button type="button" class="alt" data-mv="-1" aria-label="Day before">‹</button><input type="date" id="mdate" aria-label="Date eaten"><input type="time" id="mtimeT" aria-label="Time eaten"><button type="button" class="alt" data-mv="1" aria-label="Day after">›</button></div>
  <input type="hidden" id="mtime">
  <h3 style="margin-top:12px;margin-bottom:2px">How much did you have?</h3>
  <div id="splitMsg" class="mute"></div>
  ${rows.map(([n,f,p,v])=>`<div class="pr"><span class="pn"><strong>${esc(f)}</strong><span class="mute">${esc(p)}</span></span>
    <input type="range" min="0" max="100" step="25" value="${v}" data-it="${n}" list="pticks" aria-label="How much ${esc(f)} you had">
    <span class="pv" id="pv${n}">${pctLbl(v)}</span>${n>=0?`<button class="px" data-rm="${n}" aria-label="Remove ${esc(f)}" title="Remove">×</button>`:'<span></span>'}</div>`).join('')}
  ${perItem&&rows.length>1?`<button type="button" class="alt" id="mergeIt" style="width:100%;margin-top:6px;min-height:40px;padding:6px">Combine into one item</button>`:''}
  ${perItem?`<div class="addit"><label for="newIt" class="sr">Add an item</label><input id="newIt" placeholder="Add item, e.g. 1 fried egg"><button class="alt" id="addIt" type="button">Add</button></div>`:''}
  <datalist id="pticks"><option value="0"><option value="25"><option value="50"><option value="75"><option value="100"></datalist>
  <p id="pSaved" class="mute" style="margin:4px 0 0"></p>
  <p>${esc(m.notes)}</p>
  <div class="chips">${(m.tags||[]).map(g=>`<span class="chip ${(prof.suspects||[]).includes(g)?'w':''}">${esc(g)}</span>`).join('')}</div>
  <div id="mTips" style="margin-top:8px"></div>
  ${m.note?`<p class="mute">Your note: ${esc(m.note)}</p>`:''}
  <details><summary>Nutrient estimate</summary><div style="margin-top:8px" id="dBars"></div></details>
  <label for="fix">Tell me</label>
  <textarea id="fix" placeholder="e.g. no cheese, it was 2 eggs not 3"></textarea>
  <div class="row" style="margin-top:12px"><button id="dfix">Re-analyze</button><button class="alt" id="dtime" hidden>Save date and time</button><button class="alt" id="ddel">Delete</button><button id="dclose">Done</button></div><p id="dmsg" class="mute"></p>`;
  const head=()=>{const t=mealTotals(m);m.n=t;$('dHead').innerHTML=`${slotOf(new Date(m.t))} (${tm(m.t)}) · <strong>${Math.round(t.kcal)} kcal</strong> · ${Math.round(t.protein)} g protein · <span class="score" style="background:${scColor(m.score)}">${m.score}/10</span>`;$('dBars').innerHTML=bars(t,1)};
  head();
  const mt=()=>{$('mTips').innerHTML=tipHtml(adviceFor([{...m,n:mealTotals(m)}],1/3,'in this meal').slice(0,3),'m')};mt();
  let saving=Promise.resolve();
  $('dlgBody').querySelectorAll('[data-it]').forEach(r=>{
    r.addEventListener('input',()=>{const v=Number(r.value),n=Number(r.dataset.it);if(n<0)m.pct=v;else m.items[n].pct=v;$('pv'+n).textContent=pctLbl(v);head();mt()});
    r.addEventListener('change',()=>{const snap=JSON.parse(JSON.stringify(m));saving=saving.then(()=>store.put(id,snap)).then(()=>{$('pSaved').textContent='Saved.'},()=>{$('pSaved').textContent='Could not save.'})});
  });
  const commit=async()=>{m.n=mealTotals(m);const snap=JSON.parse(JSON.stringify(m));docs[id]=snap;await saving;await store.put(id,snap);openMeal(id)};
  $('dlgBody').querySelectorAll('[data-rm]').forEach(b=>b.addEventListener('click',async()=>{
    if(m.items.length<=1){$('pSaved').textContent='A meal needs at least one item. Use Delete to remove the meal.';return}
    m.items.splice(Number(b.dataset.rm),1);try{await commit()}catch(e){$('pSaved').textContent='Could not save.'}}));
  const addIt=async()=>{
    const v=$('newIt').value.trim();if(!v||!sample)return;
    $('addIt').disabled=true;$('pSaved').innerHTML='<span class="spin"></span> Adding '+esc(v)+'…';
    try{const r=await sample.json(`Estimate nutrition for one food item the user ate as part of the meal "${m.name}": ${v}
${ctx()}
Return JSON only: {"food": short name, "portion": string, "n": {${nutSpec}}, "tags": [any that apply from: ${TAGS.join(', ')}; also ${(prof.suspects||[]).join(', ')} if present]}`,{modelTier:'default'});
      m.items.push({food:String(r?.food||v).slice(0,60),portion:String(r?.portion||'').slice(0,80),n:cleanN(r?.n),pct:100});
      m.tags=[...new Set([...(m.tags||[]),...(Array.isArray(r?.tags)?r.tags.map(t=>String(t).toLowerCase().trim()).filter(Boolean):[])])].slice(0,25);
      await commit();
    }catch(e){$('pSaved').textContent=errMsg(e,'Could not add that item. Try again.');$('addIt').disabled=false}
  };
  const syncDT=()=>{$('mtime').value=$('mdate').value+'T'+($('mtimeT').value||'12:00');const v=new Date($('mtime').value);$('dmsg').textContent=(!isNaN(v)&&Math.abs(v-new Date(m.t))>=60000)?'Tap ✓ to save the new date and time.':''};
  $('mdate').addEventListener('change',syncDT);$('mtimeT').addEventListener('change',syncDT);
  $('dlgBody').querySelectorAll('[data-mv]').forEach(b=>b.addEventListener('click',()=>{const x=parseDay($('mdate').value||m.day);x.setDate(x.getDate()+Number(b.dataset.mv));if(dkey(x)>dkey(new Date()))return;$('mdate').value=dkey(x);syncDT()}));
  if($('mergeIt'))$('mergeIt').addEventListener('click',async()=>{
    const n=mealTotals(m);
    m.items=[{food:m.name,portion:m.items.map(i=>i.food).join(', ').slice(0,80),n,pct:100}];
    try{await commit()}catch(e){$('pSaved').textContent='Could not save.'}
  });
  if($('addIt')){$('addIt').addEventListener('click',addIt);$('newIt').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addIt()}})}
  const d=new Date(m.t);$('mtime').value=dkey(d)+'T'+pad(d.getHours())+':'+pad(d.getMinutes());$('mdate').value=dkey(d);$('mdate').max=dkey(new Date());$('mtimeT').value=pad(d.getHours())+':'+pad(d.getMinutes());
  $('dclose').onclick=()=>dlgSave&&dlgSave();
  $('ddel').onclick=async()=>{if($('ddel').dataset.sure){await store.del(id);$('dlg').close()}else{$('ddel').dataset.sure=1;$('ddel').textContent='Tap again to delete'}};
  $('dtime').onclick=async()=>{const v=new Date($('mtime').value);if(isNaN(v))return;await saving;await store.put(id,{...m,t:v.getTime(),day:dkey(v)});$('dlg').close()};
  $('dfix').onclick=async()=>{const f=$('fix').value.trim();if(!f){$('dmsg').textContent='Type what to fix first.';return}if(!sample)return;$('dmsg').innerHTML='<span class="spin"></span> Re-analyzing…';
    try{const r=await analyzeMeal(`Previous analysis: ${m.name}: ${(m.items||[]).map(i=>i.food+' '+i.portion).join(', ')}. ${m.note||''} CORRECTION from user: ${f}`,null);
      const nm=cleanMeal(r),old=new Map((m.items||[]).map(i=>[i.food.toLowerCase(),i.pct??100]));
      nm.items.forEach(i=>{if(old.has(i.food.toLowerCase()))i.pct=old.get(i.food.toLowerCase())});nm.n=mealTotals(nm);
      await saving;await store.put(id,{...m,...nm,note:[m.note,f].filter(Boolean).join(' / ')});$('dlg').close()}catch(e){$('dmsg').textContent=errMsg(e,'Failed. Try again.')}};
  $('dlg').classList.toggle('nophoto',!(m.thumb&&m.thumb.startsWith('data:image/jpeg')));
  dlgSave=async()=>{
    if($('fix').value.trim()){$('dfix').click();return}
    const v=new Date($('mtime').value),d0=new Date(m.t);
    if(!isNaN(v)&&Math.abs(v-d0)>=60000){$('dtime').click();return}
    $('dmsg').textContent='';await saving;$('dlg').close();
  };
  if(!$('dlg').open)$('dlg').showModal();
  if(!perItem&&sample&&store&&!m.splitTried){
    $('splitMsg').innerHTML='<span class="spin"></span> Splitting this meal into items…';
    analyzeMeal(`Previous analysis: ${m.name}: ${(m.items||[]).map(i=>i.food+' '+i.portion).join(', ')||m.name}. ${m.note||''} Keep the same foods. Group them as served: one item per dish, drink or separate side.`,null)
      .then(async r=>{const nm=cleanMeal(r);if(!nm.items.some(i=>i.n)){$('splitMsg').textContent='';return}
        const o={...docs[id],items:nm.items,n:nm.n,base:null,pct:null,splitTried:1};docs[id]=o;await store.put(id,o);if($('dlg').open&&$('dHead'))openMeal(id)})
      .catch(()=>{$('splitMsg').textContent='Could not split into items; the whole-meal slider still works.'});
  }
}

/* ---------- check-in ---------- */
let cur={};
function loadCheck(){const c=docs['c-'+$('cday').value];cur={...(c?.s||{})};$('cnote').value=c?.note||'';drawSyms();$('cmsg').textContent=c?'Saved earlier, edit and save again.':''}
const SYMINFO={'skin flare':'New, redder or bigger patches of rough, scaly or raised skin','itch':'Urge to scratch your skin or scalp','bloating':'Full, tight or swollen belly, or lots of gas','fatigue':'Tiredness that rest or sleep does not fix','joint pain':'Aching, stiff or swollen joints, often fingers, knees or back',
'scalp flaking':'Flakes or thick scale on the scalp','hives':'Raised itchy welts that come and go within hours','headache':'Pain or pressure in the head','heartburn':'Burning in the chest or throat, often after eating','stomach pain':'Cramps or an ache in the belly','diarrhoea':'Loose, watery or urgent stools','constipation':'Hard stools or fewer than usual','nausea':'Feeling sick or queasy','brain fog':'Hard to focus, slow or forgetful','poor sleep':'Trouble falling asleep, waking up a lot, or not feeling rested','low mood':'Feeling down, anxious or irritable','dry or sore eyes':'Gritty, dry, red or sore eyes','mouth ulcers':'Small painful sores inside the mouth','runny or blocked nose':'Sneezing, runny or stuffy nose'};
const LEVELS=[['None','not at all today'],['Barely','you notice it only if you think about it'],['Mild','noticeable, but it does not bother you much'],['Moderate','it bothers you and is hard to ignore'],['Severe','it gets in the way of your day or your sleep'],['Worst','as bad as it gets, it stops you doing things']];
const symInfo=s=>SYMINFO[s.toLowerCase()]||'';
const lvl=v=>`${v} ${LEVELS[v][0]}: ${LEVELS[v][1]}`;
function drawSyms(){
  const list=symList(),have=new Set(list.map(s=>s.toLowerCase()));
  const more=Object.keys(SYMINFO).filter(k=>!have.has(k));
  $('syms').innerHTML=list.map((s,i)=>{const v=cur[s];return `<div class="sym"><strong>${esc(s)}</strong><div class="sev" role="group" aria-label="${esc(s)}">${[0,1,2,3,4,5].map(n=>`<button data-s="${i}" data-v="${n}" title="${esc(lvl(n))}" aria-label="${esc(s)}: ${esc(lvl(n))}" class="${v===n?'on'+(n>=3?' h':''):''}" aria-pressed="${v===n}">${n}</button>`).join('')}</div>${symInfo(s)?`<small class="mute sd">${esc(symInfo(s))}</small>`:''}${v!=null&&LEVELS[v]?`<p class="lvm${v>=3?' h':''}">${esc(lvl(v))}</p>`:''}</div>`}).join('')
  +`<details class="legend"><summary class="mute">What 0 to 5 mean</summary><ul>${LEVELS.map((x,n)=>`<li><b>${n} ${x[0]}</b>: ${x[1]}</li>`).join('')}</ul></details>`
  +`<div class="addsym"><span class="mute">Add a symptom to track</span><div class="chips">${more.map(k=>`<button type="button" class="chip" data-addsym="${esc(k)}" title="${esc(SYMINFO[k])}">+ ${esc(k[0].toUpperCase()+k.slice(1))}</button>`).join('')}</div>
  <div class="row" style="margin-top:8px"><input id="symNew" placeholder="Or type your own, e.g. dandruff" style="flex:1 1 160px"><button type="button" class="alt" id="symNewBtn">Add</button></div></div>`;
}
async function addSym(name){
  name=String(name||'').trim().replace(/,/g,' ').slice(0,40);if(!name)return;
  const list=symList();if(list.some(s=>s.toLowerCase()===name.toLowerCase()))return;
  if(list.length>=10){$('cmsg').textContent='You can track up to 10. Remove one under My health first.';return}
  prof={...prof,sym:[...list,name[0].toUpperCase()+name.slice(1)].join(', ')};$('pSym').value=prof.sym;drawSyms();
  if(store)try{await store.put('profile',{...prof,kind:'profile'});$('cmsg').textContent='Added '+name+'.'}catch(e){$('cmsg').textContent='Could not save.'}
}
$('syms').addEventListener('click',e=>{
  const a=e.target.closest('[data-addsym]');if(a){addSym(a.dataset.addsym);return}
  if(e.target.closest('#symNewBtn')){addSym($('symNew').value);return}
  const b=e.target.closest('[data-s]');if(!b)return;cur[symList()[b.dataset.s]]=Number(b.dataset.v);drawSyms()});
$('syms').addEventListener('keydown',e=>{if(e.target.id==='symNew'&&e.key==='Enter'){e.preventDefault();addSym(e.target.value)}});
$('cday').addEventListener('change',loadCheck);
$('csave').addEventListener('click',async()=>{
  const k=$('cday').value;if(!k||!store)return;
  if(!Object.keys(cur).length){$('cmsg').textContent='Rate at least one symptom.';return}
  try{await store.put('c-'+k,{kind:'checkin',day:k,s:cur,note:$('cnote').value.trim(),saved:Date.now()});$('cmsg').textContent='Saved.'}catch(e){$('cmsg').textContent='Could not save.'}
});
function renderChecks(){
  const syms=symList(),list=checks().slice(0,14);
  $('ctable').innerHTML=list.length?`<thead><tr><th>Day</th>${syms.map(s=>`<th>${esc(s)}</th>`).join('')}</tr></thead><tbody>${list.map(c=>`<tr><td>${esc(parseDay(c.day).toLocaleDateString(undefined,{month:'short',day:'numeric'}))}</td>${syms.map(s=>`<td>${c.s?.[s]??''}</td>`).join('')}</tr>`).join('')}</tbody>`:'<tr><td class="mute">No check-ins yet.</td></tr>';
}

/* ---------- insights ---------- */
function sensitivity(){
  const ck={};checks().forEach(c=>{const v=Object.values(c.s||{}).map(Number).filter(isFinite);if(v.length)ck[c.day]=Math.max(...v)});
  const byDay={};meals().forEach(m=>{(byDay[m.day]=byDay[m.day]||new Set());(m.tags||[]).forEach(t=>byDay[m.day].add(t))});
  const days=Object.keys(byDay);
  const watch=[...new Set([...(prof.suspects||[])])];
  return watch.map(f=>{
    const w=[],wo=[];
    days.forEach(d=>{const out=[ck[d],ck[addDays(d,1)]].filter(v=>v!==undefined);if(!out.length)return;const v=Math.max(...out);(byDay[d].has(f)?w:wo).push(v)});
    const a=w.length?w.reduce((x,y)=>x+y,0)/w.length:null,b=wo.length?wo.reduce((x,y)=>x+y,0)/wo.length:null;
    let verdict='Need more data';
    if(w.length>=3&&wo.length>=3){const df=a-b;verdict=df>=1?'Worth testing: worse after':df<=-0.5?'No sign of trouble':'No clear signal'}
    return{f,n:w.length,m:wo.length,a,b,verdict};
  });
}
function renderInsights(){
  const all=meals(),last=dkey(new Date()),from=addDays(last,-6);
  const wk=all.filter(m=>m.day>=from&&m.day<=last),nd=new Set(wk.map(m=>m.day)).size||1,t=totals(wk);
  const avg=wk.length?(wk.reduce((a,m)=>a+m.score,0)/wk.length).toFixed(1):'–';
  const TT=targets(),lows=NUT.filter(n=>!n[4]&&t[n[0]]/nd/TT[n[0]]<.6).map(n=>n[1]);
  $('insHead').textContent=wk.length?(lows.length?`Running low on ${lows.slice(0,3).join(', ')}`:'No big nutrient gaps this week'):'Log a few meals to see your week';
  $('insStats').innerHTML=[['Meals logged',wk.length],['Days logged',wk.length?nd:0],['Avg health score',avg],['Check-ins',checks().filter(c=>c.day>=from).length]].map(([a,b])=>`<div class="stat"><span class="mute">${a}</span><b>${b}</b></div>`).join('');
  $('insBars').innerHTML=wk.length?bars(t,nd):'<p class="mute">No meals in the last 7 days.</p>';
  const s=sensitivity();
  $('sens').innerHTML=s.length?`<thead><tr><th>Food</th><th>Days eaten</th><th>Symptoms after</th><th>Other days</th><th>So far</th></tr></thead><tbody>${s.map(r=>`<tr><td><strong>${esc(r.f)}</strong></td><td>${r.n}</td><td>${r.a==null?'–':r.a.toFixed(1)}</td><td>${r.b==null?'–':r.b.toFixed(1)}</td><td>${r.verdict.startsWith('Worth')?`<span class="chip w">${r.verdict}</span>`:esc(r.verdict)}</td></tr>`).join('')}</tbody>`:'<tr><td class="mute">Pick foods to test under My health.</td></tr>';
  const rp=docs.report;
  if(rp&&rp.r){const r=rp.r,li=a=>(Array.isArray(a)?a:[]).map(x=>`<li>${esc(x)}</li>`).join('');
    $('report').innerHTML=`<p class="mute">From ${esc(new Date(rp.t).toLocaleString())}</p><h3>${esc(r.headline)}</h3>
    ${(r.nutrientGaps||[]).length?`<h3 style="margin-top:14px">Nutrients to watch</h3><ul>${r.nutrientGaps.map(g=>`<li><strong>${esc(g.nutrient)}</strong>: ${esc(g.why)} <span class="mute">Try: ${esc((g.foods||[]).join(', '))}</span></li>`).join('')}</ul>`:''}
    ${(r.sensitivity||[]).length?`<h3 style="margin-top:14px">Food sensitivity</h3><ul>${r.sensitivity.map(g=>`<li><strong>${esc(g.food)}</strong> (${esc(g.confidence)}): ${esc(g.evidence)} <em>Next: ${esc(g.nextStep)}</em></li>`).join('')}</ul>`:''}
    ${(r.conditionTips||[]).length?`<h3 style="margin-top:14px">For your conditions</h3><ul>${li(r.conditionTips)}</ul>`:''}
    ${(r.wins||[]).length?`<h3 style="margin-top:14px">Going well</h3><ul>${li(r.wins)}</ul>`:''}
    ${(r.cautions||[]).length?`<h3 style="margin-top:14px">Check with a professional</h3><ul>${li(r.cautions)}</ul>`:''}`;
  }else $('report').innerHTML='';
}
$('repBtn').addEventListener('click',async()=>{
  if(!sample){$('repMsg').textContent='Sign in first.';return}
  const from=addDays(dkey(new Date()),-20),ms=meals().filter(m=>m.day>=from);
  if(ms.length<3){$('repMsg').textContent='Log at least 3 meals first.';return}
  $('repBtn').disabled=true;$('repMsg').innerHTML='<span class="spin"></span> Reading 3 weeks of meals and check-ins…';
  const byDay={};ms.forEach(m=>(byDay[m.day]=byDay[m.day]||[]).push(m));
  const daily=Object.keys(byDay).sort().map(d=>{const t=totals(byDay[d]);return`${d}: ${byDay[d].map(m=>`${m.name} [${(m.tags||[]).join(',')}]`).join('; ')} | ${NUT.map(([k])=>`${k} ${Math.round(t[k]*10)/10}`).join(' ')}`}).join('\n');
  const ck=checks().filter(c=>c.day>=from).map(c=>`${c.day}: ${Object.entries(c.s||{}).map(([k,v])=>k+' '+v).join(', ')}${c.note?' ('+c.note+')':''}`).join('\n');
  const sens=sensitivity().map(r=>`${r.f}: eaten ${r.n} days, avg worst symptom that day+next ${r.a?.toFixed(1)??'n/a'} vs ${r.b?.toFixed(1)??'n/a'} other days (${r.m} days)`).join('\n');
  try{
    const r=await sample.json(`You are a registered-dietitian-level analyst reviewing a food diary built from meal photos (estimates). ${ctx()}
Daily targets used (personalised): ${NUT.map(([k,l,u,,lim])=>`${k} ${lim?'max ':''}${targets()[k]}${u}`).join(', ')}.
DAILY LOG (estimated totals per day):
${daily}
SYMPTOM CHECK-INS (0 none to 5 worst):
${ck||'none yet'}
SIMPLE CORRELATION STATS:
${sens}
Cover each ticked analysis point: ${focusList().join('; ')||'general healthy eating'}. Leave out sections for points they did not tick, except safety cautions.
Analyse honestly. Say when data is too thin. Link nutrient gaps to their conditions where evidence supports it (e.g. vitamin D, omega-3 and psoriasis), but don't overclaim. Note medication interactions (e.g. vitamin K with warfarin, folate with methotrexate) if relevant to what they listed.
Return JSON only: {"headline": one sentence finding, "nutrientGaps": [{"nutrient": string, "why": one sentence with their numbers, "foods": [3 foods to add]}], "sensitivity": [{"food": string, "confidence": "low"|"medium"|"high", "evidence": one sentence, "nextStep": one sentence such as a 3-week elimination then reintroduction}], "conditionTips": [up to 4 short strings], "wins": [up to 3 short strings], "cautions": [up to 3 short strings]}`,{modelTier:'complex'});
    await store.put('report',{kind:'report',t:Date.now(),r});$('repMsg').textContent='';
  }catch(e){$('repMsg').textContent=errMsg(e,'Analysis failed. Try again.')}
  $('repBtn').disabled=false;
});

/* ---------- profile ---------- */
function fillProfile(){
  $('pAge').value=prof.age||'';$('pSex').value=prof.sex||'';$('pCond').value=prof.cond||'';$('pMeds').value=prof.meds||'';$('pAll').value=prof.all||'';$('pSym').value=prof.sym||DEFSYM;$('pGoal').value=prof.goal||'';$('pH').value=prof.h||'';$('pW').value=prof.w||'';$('pAct').value=prof.act||'1.375';$('pWg').value=prof.wg||'0';
  drawChips();
}
function drawChips(){
  $('goals').innerHTML=GOALS.map(g=>`<button class="chip ${(prof.goals||[]).includes(g)?'on':''}" data-g="${esc(g)}" aria-pressed="${(prof.goals||[]).includes(g)}">${esc(g)}</button>`).join('');
  const sus=[...new Set([...DEFSUS,...(prof.suspects||[])])];
  $('suspects').innerHTML=sus.map(g=>`<button class="chip ${(prof.suspects||[]).includes(g)?'on':''}" data-u="${esc(g)}" aria-pressed="${(prof.suspects||[]).includes(g)}">${esc(g)}</button>`).join('');
}
const tog=(a,v)=>a.includes(v)?a.filter(x=>x!==v):[...a,v];
$('goals').addEventListener('click',e=>{const b=e.target.closest('[data-g]');if(b){prof.goals=tog(prof.goals||[],b.dataset.g);drawChips();$('pmsg').textContent='Unsaved changes'}});
$('suspects').addEventListener('click',e=>{const b=e.target.closest('[data-u]');if(b){prof.suspects=tog(prof.suspects||[],b.dataset.u);drawChips();$('pmsg').textContent='Unsaved changes'}});
$('addSus').addEventListener('click',()=>{const v=$('pAdd').value.trim().toLowerCase();if(!v)return;prof.suspects=[...new Set([...(prof.suspects||[]),v])];$('pAdd').value='';drawChips();$('pmsg').textContent='Unsaved changes'});
$('psave').addEventListener('click',async()=>{
  if(!store)return;
  prof={...prof,age:$('pAge').value,sex:$('pSex').value,cond:$('pCond').value.trim(),meds:$('pMeds').value.trim(),all:$('pAll').value.trim(),sym:$('pSym').value.trim()||DEFSYM,goal:$('pGoal').value.trim(),h:$('pH').value,w:$('pW').value,act:$('pAct').value,wg:$('pWg').value};
  try{await store.put('profile',{...prof,kind:'profile'});$('pmsg').textContent='Saved.';loadCheck()}catch(e){$('pmsg').textContent='Could not save.'}
});

/* ---------- targets ---------- */
const WHY={kcal:'Energy to keep (or reach) your weight at your activity level',protein:'Muscle, skin repair and immunity',carbs:'Half your energy, best from whole grains, fruit and vegetables',fat:'About 30% of energy, mostly from olive oil, nuts and fish',fiber:'14 g for every 1,000 kcal; feeds gut bacteria',
satfat:'Keep under 10% of energy',sugar:'Keep added sugar under 10% of energy',sodium:'Upper limit for blood pressure',vitK:'Blood clotting and bones; leafy greens',vitD:'Bones, immunity and skin; sunlight, oily fish',vitC:'Skin repair and iron absorption',vitA:'Skin and eyes',b12:'Nerves and red blood cells',folate:'Cell growth',
calcium:'Bones',iron:'Oxygen in the blood',magnesium:'Muscles, sleep, blood sugar',potassium:'Blood pressure and heart',zinc:'Skin healing and immunity',omega3:'Calms inflammation; oily fish, walnuts, flax'};
function renderTargets(){
  const p=prof,T=targets(),B=baseTargets(),adj=new Map((p.adj||[]).map(x=>[x.key,x]));
  const have=p.age&&p.sex&&p.w&&p.h;
  const actTxt={'1.2':'mostly sitting','1.375':'lightly active','1.55':'moderately active','1.725':'very active'}[p.act]||'lightly active';
  $('tBasis').textContent=have?`For a ${p.age}-year-old ${String(p.sex).toLowerCase()}, ${p.h} cm, ${p.w} kg, ${actTxt}`:'General adult values';
  $('tKcal').textContent=T.kcal.toLocaleString()+' kcal';
  $('tWarn').textContent=have?'':'Add your age, sex, height and weight under My health to get your own numbers.';
  const pc=T.protein*4,cc=T.carbs*4,fc=T.fat*9,sum=pc+cc+fc;
  $('tMacro').innerHTML=[['Protein',T.protein,pc,'#1f5135'],['Carbs',T.carbs,cc,'#2f7a4f'],['Fat',T.fat,fc,'#b58500']].map(([l,g,c,col])=>`<div style="width:${(c/sum*100).toFixed(1)}%;background:${col}"><span>${l}</span><span>${Math.round(g)} g</span></div>`).join('');
  const today=totals(meals().filter(m=>m.day===dkey(new Date())));
  $('tDay').textContent='Today so far / daily target';
  $('tTable').innerHTML=NUT.map(([k,l,u,,lim])=>{
    const a=adj.get(k),v=today[k],tg=T[k],q=tg?v/tg*100:0,cls=lim?(q>100?'hi':''):'';
    return `<div class="trow"><div class="ib2 ${cls}"><span><strong>${l}</strong>${a?'<span class="adj">adjusted</span>':''}</span><span class="t"><span class="f" style="width:${Math.min(100,q).toFixed(0)}%"></span></span><span class="v"><b>${fmtN(v)}</b> / ${lim?'max ':''}${fmtN(tg)} ${u}</span></div><div class="mute why">${a?esc(a.reason)+` (standard ${fmtN(B[k])} ${u})`:WHY[k]}</div></div>`}).join('');
  $('adjList').innerHTML=p.adjNote?`<p>${esc(p.adjNote)}</p>`:'';
  $('adjClear').disabled=!(p.adj||[]).length;
}
$('adjBtn').addEventListener('click',async()=>{
  if(!sample||!store){$('adjMsg').textContent='Sign in first.';return}
  if(!prof.cond&&!prof.meds&&!(prof.goals||[]).length){$('adjMsg').textContent='Add your conditions or goals under My health first.';return}
  $('adjBtn').disabled=true;$('adjMsg').innerHTML='<span class="spin"></span> Checking your profile…';
  const B=baseTargets();
  try{const r=await sample.json(`You are a clinical dietitian. ${ctx()}
Standard daily targets from dietary reference intakes for this person: ${NUT.map(([k,l,u,,lim])=>`${k} (${l}) ${lim?'max ':''}${B[k]} ${u}`).join(', ')}.
Suggest changes ONLY where good evidence supports a different daily target for their conditions, medications or goals (for example vitamin D or omega-3 with psoriasis, steady rather than higher vitamin K with warfarin, folate with methotrexate). Never exceed tolerable upper intake levels. If nothing should change, return an empty list.
Return JSON only: {"adjustments":[{"key": one of ${NUT.map(n=>n[0]).join('|')}, "target": number in the same unit, "reason": one plain sentence}], "note": one or two sentences summarising, including anything to check with their doctor}`,{modelTier:'complex'});
    const keys=NUT.map(n=>n[0]);
    const adj=(Array.isArray(r?.adjustments)?r.adjustments:[]).filter(x=>keys.includes(x?.key)&&num(x?.target)).slice(0,10).map(x=>({key:x.key,target:num(x.target),reason:String(x.reason||'').slice(0,300)}));
    prof={...prof,adj,adjNote:String(r?.note||'').slice(0,600)};
    await store.put('profile',{...prof,kind:'profile'});
    $('adjMsg').textContent=adj.length?`${adj.length} target${adj.length>1?'s':''} adjusted.`:'No changes needed from the standard targets.';
  }catch(e){$('adjMsg').textContent=errMsg(e,'Could not adjust. Try again.')}
  $('adjBtn').disabled=false;render();
});
$('adjClear').addEventListener('click',async()=>{if(!store)return;prof={...prof,adj:[],adjNote:''};await store.put('profile',{...prof,kind:'profile'});$('adjMsg').textContent='Back to standard targets.';render()});

/* ---------- analysis points ---------- */
const FOCUS=[['sens','Check food sensitivity','Which foods line up with bad days'],['nut','Nutrient gaps','Vitamins and minerals you run low on'],['skin','Skin flare triggers','Foods and habits linked to flares'],['inflam','Inflammation','Anti-inflammatory vs inflammatory eating'],['weight','Weight and calories','Calories against your weight goal'],['limits','Sugar, salt and fat','Added sugar, sodium and saturated fat'],['gut','Gut and digestion','Bloating, fibre and regularity'],['energy','Energy and sleep','Meal timing, caffeine and tiredness'],['meds','Medication and food','Foods that interact with your medicines'],['timing','Meal timing','Skipped meals, late eating, gaps']];
const DEFFOCUS=['sens','nut'];
const focusOn=()=>Array.isArray(prof.focus)?prof.focus:DEFFOCUS;
function focusList(){const on=focusOn();return [...FOCUS.filter(f=>on.includes(f[0])).map(f=>f[1]),...(prof.focusX||[]).filter(x=>on.includes('x:'+x))]}
function drawFocus(){
  const on=focusOn(),items=[...FOCUS,...(prof.focusX||[]).map(x=>['x:'+x,x,'Your own'])];
  $('focus').innerHTML=items.map(([k,l,d])=>`<label><input type="checkbox" data-f="${esc(k)}" ${on.includes(k)?'checked':''}><span>${esc(l)}<small>${esc(d)}</small></span></label>`).join('');
  $('cSens').style.display=on.includes('sens')?'':'none';
  $('cNut').style.display=on.includes('nut')?'':'none';
}
async function saveFocus(){if(!store)return;try{await store.put('profile',{...prof,kind:'profile'});$('fMsg').textContent='Saved.'}catch(e){$('fMsg').textContent='Could not save.'}}
$('focus').addEventListener('change',e=>{const k=e.target.dataset.f;if(!k)return;const on=focusOn();prof={...prof,focus:e.target.checked?[...new Set([...on,k])]:on.filter(x=>x!==k)};drawFocus();saveFocus()});
$('fAddBtn').addEventListener('click',()=>{const v=$('fAdd').value.trim().slice(0,60);if(!v)return;prof={...prof,focusX:[...new Set([...(prof.focusX||[]),v])],focus:[...new Set([...focusOn(),'x:'+v])]};$('fAdd').value='';drawFocus();saveFocus()});

/* ---------- ask anything ---------- */
const SUG=['What should I eat for my next meal?','Which food might be triggering my flares?','Am I getting enough vitamin K and D?','How healthy was my week?','What can I order at a mamak stall that suits me?'];
let chat=[];
$('askSug').innerHTML=SUG.map(q=>`<button class="chip" type="button" data-q="${esc(q)}">${esc(q)}</button>`).join('');
$('askSug').addEventListener('click',e=>{const b=e.target.closest('[data-q]');if(b){$('askIn').value=b.dataset.q;ask()}});
function drawChat(){$('chat').innerHTML=chat.map(m=>m.role==='user'?`<div class="chat-q">${esc(m.content)}</div>`:`<div class="chat-a">${m.content?String(m.content).split(/\n+/).filter(Boolean).map(p=>`<p>${esc(p)}</p>`).join(''):'<span class="spin"></span>'}</div>`).join('')}
function logContext(){
  const from=addDays(dkey(new Date()),-13),T=targets(),by={};
  meals().filter(m=>m.day>=from).forEach(m=>(by[m.day]=by[m.day]||[]).push(m));
  const days=Object.keys(by).sort().map(d=>{const t=totals(by[d]);return `${d}: ${by[d].map(m=>`${slotOf(new Date(m.t))} ${tm(m.t)} ${m.name} [${(m.tags||[]).join(',')}] ${Math.round(num(m.n?.kcal))}kcal score ${m.score}`).join('; ')} | totals ${NUT.map(([k])=>k+' '+Math.round(t[k]*10)/10).join(' ')}`}).join('\n');
  const ck=checks().filter(c=>c.day>=from).map(c=>`${c.day}: ${Object.entries(c.s||{}).map(([k,v])=>k+' '+v).join(', ')}${c.note?' ('+c.note+')':''}`).join('\n');
  const now=new Date();
  return `${ctx()}
Now: ${now.toLocaleString()} (${slotOf(now)} time). Location hint: the user writes Malaysian food names; suggest locally available food.
Personal daily targets: ${NUT.map(([k,l,u,,lim])=>`${k} ${lim?'max ':''}${T[k]}${u}`).join(', ')}.
Meal log, last 14 days (estimates from photos):
${days||'no meals logged yet'}
Symptom check-ins (0 none, 5 worst):
${ck||'none yet'}
Food-symptom comparison: ${sensitivity().map(r=>`${r.f}: ${r.verdict} (eaten ${r.n} days)`).join('; ')}`;
}
async function ask(){
  const q=$('askIn').value.trim();if(!q)return;
  if(!sample){$('askMsg').textContent='Sign in first.';return}
  chat.push({role:'user',content:q});$('askIn').value='';drawChat();
  $('askBtn').disabled=true;$('askMsg').innerHTML='<span class="spin"></span> Thinking…';
  const sys=`You are a friendly, careful nutrition coach inside a food diary app. Answer the user's question using their data below, keeping their ticked analysis points in mind. Be specific: cite their actual meals, days and numbers. Say plainly when the data is too thin. Short paragraphs, plain text, no markdown, no headings, under 200 words. You are not a doctor: for medical decisions suggest checking with one.\n\nUSER DATA\n${logContext()}`;
  const msgs=chat.map((m,i)=>i===0?{role:'user',content:sys+'\n\nQUESTION: '+m.content}:m);
  chat.push({role:'assistant',content:''});drawChat();
  try{
    const r=await sample(msgs,{modelTier:'default'});chat[chat.length-1].content=r.text;drawChat();
    $('askMsg').textContent='';
  }catch(e){chat.splice(-2);drawChat();$('askIn').value=q;$('askMsg').textContent=errMsg(e,'Could not answer. Try again.')}
  $('askBtn').disabled=false;
}
$('askForm').addEventListener('submit',e=>{e.preventDefault();ask()});
$('askIn').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();ask()}});
$('askNew').addEventListener('click',()=>{chat=[];drawChat();$('askMsg').textContent=''});

/* ---------- routing ---------- */
const VIEWS=['today','checkin','targets','insights','profile','admin'];
function route(){const v=VIEWS.includes(location.hash.slice(1))?location.hash.slice(1):'today';const sec=$('v-'+v);if(!sec.classList.contains('on')){sec.classList.add('anim');clearTimeout(sec._t);sec._t=setTimeout(()=>sec.classList.remove('anim'),1200)}VIEWS.forEach(x=>$('v-'+x).classList.toggle('on',x===v));document.querySelectorAll('#nav a').forEach(a=>a.classList.toggle('on',a.dataset.v===v))}
addEventListener('hashchange',()=>{route();if(location.hash==='#admin')loadAdmin()});
function render(){renderToday();renderChecks();renderTargets();renderInsights();drawFocus();updAnalyze()}
$('cday').value=dkey(new Date());
route();drawSyms();fillProfile();
boot();

/* ---------- admin (only ADMIN_EMAILS, checked on the server) ---------- */
async function adm(action,extra){const{data,error}=await sb.functions.invoke('admin',{body:{action,...extra}});if(error)throw error;return data}
async function checkAdmin(){try{const d=await adm('whoami');if(d?.admin){$('adminTab').hidden=false;if(location.hash==='#admin')loadAdmin()}}catch(e){}}
const fdt=t=>t?new Date(t).toLocaleDateString(undefined,{day:'numeric',month:'short'}):'–';
async function loadAdmin(){
  if(!sb||$('adminTab').hidden)return;
  $('admMsg').innerHTML='<span class="spin"></span> Loading…';
  try{
    const d=await adm('overview');
    const P=d.people||[],S=d.suggestions||[];
    $('admMsg').textContent='Only you can see this page. Normal limit: '+d.defaultLimit+' Claude requests per person a day.';
    $('admStats').innerHTML=[['People',P.length],['Active this week',P.filter(p=>p.week).length],['Claude requests today',P.reduce((a,p)=>a+p.today,0)],['New ideas',S.filter(x=>!x.done).length]].map(([a,b])=>`<div class="stat"><span class="mute">${a}</span><b>${b}</b></div>`).join('');
    $('admPeople').innerHTML=P.length?`<thead><tr><th>Email</th><th>Joined</th><th>Last in</th><th>Meals</th><th>Today</th><th>7 days</th><th>Own limit</th><th></th></tr></thead><tbody>${P.map(p=>`<tr><td>${esc(p.email||'–')}</td><td>${fdt(p.created)}</td><td>${fdt(p.last)}</td><td>${p.meals}</td><td>${p.today}</td><td>${p.week}</td><td><input class="lim" type="number" min="0" inputmode="numeric" data-lim="${esc(p.id)}" value="${p.limit??''}" placeholder="${d.defaultLimit}" aria-label="Daily limit for ${esc(p.email||'')}"></td><td>${p.today?`<button class="alt" type="button" data-reset="${esc(p.id)}" style="min-height:34px;padding:4px 10px;font-size:13px">Reset today</button>`:''}</td></tr>`).join('')}</tbody>`:'<tr><td class="mute">No one has signed up yet.</td></tr>';
    $('admSug').innerHTML=S.length?S.map(x=>`<div class="sugi${x.done?' done':''}"><span class="mute">${esc(x.email||'someone')} · ${esc(new Date(x.created_at).toLocaleString())}</span><p>${esc(x.text)}</p><div class="row"><button class="alt" type="button" data-sdone="${x.id}" data-v="${x.done?0:1}">${x.done?'Mark as new':'Mark done'}</button><button class="alt" type="button" data-sdel="${x.id}">Delete</button></div></div>`).join(''):'<p class="mute">No suggestions yet.</p>';
  }catch(e){$('admMsg').textContent='Could not load. Check the admin function is deployed in Supabase.'}
}
$('admRefresh').addEventListener('click',loadAdmin);
$('admPeople').addEventListener('change',async e=>{const id=e.target.dataset.lim;if(!id)return;
  try{await adm('set_limit',{user_id:id,limit:e.target.value===''?null:Number(e.target.value)});$('admMsg').textContent=e.target.value==='0'?'Blocked from Claude.':'Limit saved.'}catch(x){$('admMsg').textContent='Could not save.'}});
$('admPeople').addEventListener('click',async e=>{const id=e.target.closest('[data-reset]')?.dataset.reset;if(!id)return;try{await adm('reset_today',{user_id:id});loadAdmin()}catch(x){$('admMsg').textContent='Could not reset.'}});
$('admSug').addEventListener('click',async e=>{
  const d=e.target.closest('[data-sdone]'),x=e.target.closest('[data-sdel]');
  try{if(d){await adm('suggestion_done',{id:Number(d.dataset.sdone),done:d.dataset.v==='1'});loadAdmin()}
  if(x){if(!x.dataset.sure){x.dataset.sure=1;x.textContent='Tap again to delete';return}await adm('suggestion_delete',{id:Number(x.dataset.sdel)});loadAdmin()}}catch(err){$('admMsg').textContent='Could not save.'}
});

/* ---------- suggestions and donate ---------- */
const DON_ADDR=String(CFG.DONATE_USDT_TRC20||''),DON_URL=/^https:\/\//.test(CFG.DONATE_URL||'')?CFG.DONATE_URL:'';
if(DON_ADDR||DON_URL)$('donate').hidden=false;
$('donAddr').textContent=DON_ADDR;if(!DON_ADDR)document.querySelector('#donDlg .donbox').hidden=document.querySelector('#donDlg .warn').hidden=true;
if(DON_URL){$('donLink').href=DON_URL;$('donLink').hidden=false}
$('donate').addEventListener('click',()=>{if(!DON_ADDR&&DON_URL){open(DON_URL,'_blank','noopener');return}$('donCopy').textContent='Copy address';$('donDlg').showModal()});
$('donClose').addEventListener('click',()=>$('donDlg').close());
$('donCopy').addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText(DON_ADDR);$('donCopy').textContent='Copied ✓'}
  catch(e){const r=document.createRange();r.selectNodeContents($('donAddr'));const sel=getSelection();sel.removeAllRanges();sel.addRange(r);$('donCopy').textContent='Selected, tap Copy'}
});
$('sugOpen').addEventListener('click',()=>{$('sugMsg').textContent='';$('sugDlg').showModal();$('sugText').focus()});
$('sugClose').addEventListener('click',()=>$('sugDlg').close());
$('sugForm').addEventListener('submit',async e=>{
  e.preventDefault();const text=$('sugText').value.trim();if(!text||!sb||!session)return;
  $('sugSend').disabled=true;$('sugMsg').textContent='Sending…';
  const{error}=await sb.from('suggestions').insert({text,email:session.user.email||null});
  $('sugSend').disabled=false;
  if(error){$('sugMsg').textContent='Could not send. Try again.';return}
  $('sugText').value='';$('sugMsg').textContent='Thank you! Your idea was sent.';
});
