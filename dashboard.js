import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm';

const SUPABASE_URL = 'https://krtdhchiiqfbgewruksm.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_QWmvnWYL67uwzEvcBxz2MA_T3RRyF77';
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  // Avoid a stuck cross-tab Web Lock blocking session restoration on static GitHub Pages.
  lock: async (_name, _acquireTimeout, fn) => await fn()
});
const $ = id => document.getElementById(id);
function syncThemeControl() {
  const button = $('themeToggle'); if (!button) return;
  const dark = document.documentElement.dataset.theme === 'dark';
  button.setAttribute('aria-pressed', String(dark));
  const icon = button.querySelector('.theme-icon'), label = button.querySelector('.theme-label');
  if (icon) icon.textContent = dark ? '☀' : '☾';
  if (label) label.textContent = dark ? 'Switch to light mode' : 'Switch to dark mode';
}
const savedTheme = localStorage.getItem('leadpilot-theme');
document.documentElement.dataset.theme = savedTheme === 'dark' ? 'dark' : 'light';
syncThemeControl();
$('themeToggle')?.addEventListener('click', () => {
  document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('leadpilot-theme', document.documentElement.dataset.theme);
  syncThemeControl();
});
const today = () => new Date().toISOString().slice(0, 10);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let user = null, organizations = [], organizationId = null, currentRole = 'member', state = { leads: [], logs: [], tasks: [] }, editing = null, busy = false;
let importOptions = [], preparedImport = [], xlsxPromise = null; let statusLeadId = null; let activeActionMenu=null,actionMenuTrigger=null,detailLeadId=null,activityLeadId=null;

function updateAuthControl() {
  const control = $('authControl'); if (!control) return;
  if (!user) { control.textContent = 'Sign in'; control.href = './auth.html'; return; }
  control.textContent = 'Sign out'; control.href = '#sign-out';
  control.onclick = async event => {
    event.preventDefault();
    control.setAttribute('aria-busy','true'); control.textContent = 'Signing out…';
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      user = null; organizationId = null; organizations = [];
      location.href = './auth.html';
    } catch (error) {
      control.removeAttribute('aria-busy'); control.textContent = 'Sign out';
      setNotice('Could not sign out: '+(error?.message||String(error))+'. Please retry.', true);
    }
  };
}
function setNotice(text, error = false) {
  const n = $('notice'); n.textContent = text; n.classList.remove('hidden');
  n.style.borderColor = error ? '#8c4654' : '#38634f';
  n.style.background = error ? '#321b25' : '#142c29';
  n.style.color = error ? '#ffc0c8' : '#b7f0d5';
}
function setBusy(v) { busy = v; document.querySelectorAll('button').forEach(b => { if (!b.dataset.keepText) b.disabled = v; }); }
function open(l) { return !['Won','Lost'].includes(l.stage); }
function score(l) {
  let s = 0;
  if (l.interest === 'high') s += 35;
  if (['Qualified','Proposal','Negotiation'].includes(l.stage)) s += 20;
  if (l.next_follow_up_at && l.next_follow_up_at.slice(0,10) < today() && open(l)) s += 25;
  if (l.last_contact_at && (Date.now() - new Date(l.last_contact_at).getTime()) / 86400000 >= 14) s += 15;
  if (l.next_follow_up_at) { const d = (new Date(l.next_follow_up_at).setHours(0,0,0,0) - new Date(today()).getTime()) / 86400000; if (d >= 0 && d <= 3) s += 10; }
  return Math.min(100, s);
}
function priority(l) { const s = score(l); return s >= 70 ? 'high' : s >= 40 ? 'medium' : 'low'; }
function money(v, c) { try { return new Intl.NumberFormat(undefined,{style:'currency',currency:c||'USD',maximumFractionDigits:0}).format(Number(v)||0); } catch { return (c||'')+' '+(Number(v)||0); } }
function dateOnly(v) { return v ? String(v).slice(0,10) : ''; }
function toIso(v) { return v ? new Date(v+'T12:00:00').toISOString() : null; }
function show(page) {
  document.querySelectorAll('.page').forEach(x => x.classList.toggle('active', x.id === page));
  document.querySelectorAll('.nav').forEach(x => x.classList.toggle('active', x.dataset.page === page));
}

const IMPORT_COLUMNS = [
  {key:'source',label:'Source *',type:'source',required:true},
  {key:'salesman',label:'Salesman *',type:'salesman',required:true},
  {key:'name',label:'Lead name EN *',required:true,max:50},
  {key:'lead_name_ar',label:'Lead name AR *',required:true,max:50},
  {key:'sales_product',label:'Sales Product',type:'sales_product'},
  {key:'sector',label:'Sector',type:'sector'},
  {key:'branch',label:'Branch *',type:'branch',required:true},
  {key:'region',label:'Region',type:'region'},
  {key:'number_of_units',label:'Number of Units',integer:true},
  {key:'segment',label:'Segment',type:'segment'},
  {key:'contact_name',label:'Contact person name *',required:true,max:50},
  {key:'job_title',label:'Job title',max:100},
  {key:'email',label:'Email',email:true},
  {key:'phone',label:'Phone number *',required:true,max:50},
  {key:'contact_preferences',label:'Contact Preferences',type:'contact_preference',multi:true},
  {key:'description',label:'Description',max:500}
];
const IMPORT_OPTION_FIELDS=['source','branch','salesman','sales_product','sector','region','segment','contact_preference'];
const IMPORT_OPTION_LABELS={source:'Lead sources',branch:'Branches',salesman:'Salespeople',sales_product:'Sales products',sector:'Sectors',region:'Regions',segment:'Segments',contact_preference:'Contact preferences'};
function importMessage(message,error=false){
 const box=$('importSummary');box.textContent=message;box.classList.remove('hidden');
 box.style.borderColor=error?'#c43f52':'#cfddf0';box.style.color=error?'#a52b3d':'#334e70';box.style.background=error?'#fff1f2':'#f0f5fc';
}
async function loadImportOptions(){
 const r=await supabase.from('lead_import_options').select('id,option_type,label,branch_label').eq('organization_id',organizationId).order('label');
 if(r.error)throw r.error;importOptions=r.data||[];
 const counts=IMPORT_OPTION_FIELDS.map(type=>IMPORT_OPTION_LABELS[type]+': '+importOptions.filter(x=>x.option_type===type).length).join(' · ');
 $('importOptionsHint').textContent=counts+'. Required values must be configured in Manage validation lists.';
 $('manageImportOptions').disabled=!(currentRole==='owner'||currentRole==='admin');
 if(currentRole!=='owner'&&currentRole!=='admin')$('manageImportOptions').title='Ask a workspace owner or admin to update validation lists.';
}
function optionMatches(type,value,branch){
 const normalized=String(value||'').trim().toLocaleLowerCase();
 return importOptions.find(x=>x.option_type===type&&x.label.trim().toLocaleLowerCase()===normalized&&
  (type!=='salesman'||String(x.branch_label||'').trim().toLocaleLowerCase()===String(branch||'').trim().toLocaleLowerCase()));
}
async function ensureSheetJS(){
 if(window.XLSX)return window.XLSX;
 if(!xlsxPromise)xlsxPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
  script.onload=()=>window.XLSX?resolve(window.XLSX):reject(new Error('Excel support did not initialize.'));
  script.onerror=()=>reject(new Error('Excel support could not load. Check your connection and try again.'));
  document.head.append(script);
 });
 return xlsxPromise;
}
async function downloadLeadTemplate(){
 const XLSX=await ensureSheetJS(),headers=IMPORT_COLUMNS.map(x=>x.label);
 const leads=XLSX.utils.aoa_to_sheet([headers,Array(headers.length).fill('')]);
 leads['!cols']=IMPORT_COLUMNS.map(x=>({wch:Math.max(18,x.label.length+3)}));
 for(let row=2;row<=501;row++)leads['N'+row]={t:'s',v:'',z:'@'};
 leads['!ref']='A1:P501';
 const instructions=[
  ['LeadPilot lead import template',''],
  ['How to use','Enter one new lead and one contact per row in the Leads sheet. Keep the header names and order unchanged.'],
  ['Required columns','Source, Salesman, Lead name EN, Lead name AR, Branch, Contact person name, and Phone number are marked with *.'],
  ['Validation','Use only values shown in the Available Values sheet for source, salesman, branch, product, sector, region, segment, and contact preferences.'],
  ['Salesman','The salesman must be configured for the exact branch entered on the same row.'],
  ['Lead names','English and Arabic lead names accept text and special characters, up to 50 characters each.'],
  ['Phone number','Enter as text. Numbers and special characters are accepted; maximum 50 characters. Leading zeros are preserved by the template.'],
  ['Number of Units','Optional whole number greater than or equal to zero.'],
  ['Email','Optional. When provided, use a valid email address.'],
  ['Description','Optional text, maximum 500 characters.'],
  ['Import behavior','LeadPilot validates the whole file and adds rows that pass. Invalid rows are listed in the preview and are not added.']
 ];
 const how=XLSX.utils.aoa_to_sheet(instructions);how['!cols']=[{wch:24},{wch:110}];
 const values=[['Lead sources','Branches','Salespeople','Salesman branch','Sales products','Sectors','Regions','Segments','Contact preferences']];
 const get=(type,i)=>importOptions.filter(x=>x.option_type===type)[i];
 const max=Math.max(0,...IMPORT_OPTION_FIELDS.map(type=>importOptions.filter(x=>x.option_type===type).length));
 for(let i=0;i<max;i++){const salesman=get('salesman',i);values.push([get('source',i)?.label||'',get('branch',i)?.label||'',salesman?.label||'',salesman?.branch_label||'',get('sales_product',i)?.label||'',get('sector',i)?.label||'',get('region',i)?.label||'',get('segment',i)?.label||'',get('contact_preference',i)?.label||'']);}
 const available=XLSX.utils.aoa_to_sheet(values);available['!cols']=values[0].map((_,i)=>({wch:i===3?24:26}));
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,leads,'Leads');XLSX.utils.book_append_sheet(wb,how,'Instructions');XLSX.utils.book_append_sheet(wb,available,'Available Values');
 XLSX.writeFile(wb,'LeadPilot_Lead_Import_Template.xlsx',{compression:true});
}
function normalizeImportHeader(value){return String(value??'').trim().replace(/\s*\*\s*$/,'').replace(/\s+/g,' ').toLocaleLowerCase();}
function validateImportRows(rows){
 if(!rows.length)throw new Error('The Leads sheet is empty.');
 const headers=rows[0].map(normalizeImportHeader), index=key=>headers.indexOf(IMPORT_COLUMNS.find(x=>x.key===key).label.replace(/\s*\*$/,'').toLocaleLowerCase());
 const required=IMPORT_COLUMNS.filter(x=>x.required),missing=required.filter(x=>!headers.includes(normalizeImportHeader(x.label)));
 if(missing.length)throw new Error('Missing required template columns: '+missing.map(x=>x.label).join(', ')+'. Download a fresh template and keep its headers.');
 const valid=[],problems=[];
 rows.slice(1).forEach((row,i)=>{
  if(!row.some(v=>String(v??'').trim()!==''))return;
  const data={};IMPORT_COLUMNS.forEach(column=>{const pos=index(column.key);data[column.key]=pos<0?'':String(row[pos]??'').trim();});
  const errors=[];
  for(const column of IMPORT_COLUMNS){
   const value=data[column.key],label=column.label.replace(/\s*\*$/,'');
   if(column.required&&!value)errors.push(label+' is required');
   if(value&&column.max&&value.length>column.max)errors.push(label+' must be '+column.max+' characters or fewer');
   if(value&&column.integer&&(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))))errors.push('Number of Units must be a whole number of zero or more');
   if(value&&column.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))errors.push('Email must be a valid email address');
   if(value&&column.type==='salesman'&&!optionMatches('salesman',value,data.branch))errors.push('Salesman must be available for the specified Branch');
   else if(value&&column.type&&column.type!=='salesman'){
    const parts=column.multi?value.split(/[;,]/).map(v=>v.trim()).filter(Boolean):[value];
    parts.forEach(part=>{if(!optionMatches(column.type,part))errors.push(label+' "'+part+'" is not an available value');});
   }
  }
  if(data.branch&&!optionMatches('branch',data.branch))errors.push('Branch "'+data.branch+'" is not available');
  if(errors.length)problems.push({row:i+2,lead:data.name||'(no lead name)',errors});
  else valid.push({organization_id:organizationId,created_by:user.id,name:data.name,lead_name_ar:data.lead_name_ar,source:data.source,salesman_name:data.salesman,sales_product:data.sales_product||null,sector:data.sector||null,branch:data.branch,region:data.region||null,number_of_units:data.number_of_units?Number(data.number_of_units):null,segment:data.segment||null,contact_name:data.contact_name,job_title:data.job_title||null,email:data.email||null,phone:data.phone,contact_preferences:data.contact_preferences?data.contact_preferences.split(/[;,]/).map(v=>v.trim()).filter(Boolean):[],description:data.description||null,company:null,value:0,currency:'USD',stage:'New',interest:'unknown'});
 });
 if(!valid.length&&!problems.length)throw new Error('No lead rows were found below the header.');
 return {valid,problems};
}
function renderImportPreview(){
 const tbody=$('importPreviewRows');tbody.innerHTML='';
 preparedImport.problems.slice(0,30).forEach(item=>{
  const tr=document.createElement('tr');tr.innerHTML='<td>'+item.row+'</td><td>'+esc(item.lead)+'</td><td class="red">'+esc(item.errors.join('; '))+'</td>';tbody.append(tr);
 });
 $('importPreview').classList.toggle('hidden',preparedImport.problems.length===0);
}
async function validateLeadImport(){
 const file=$('importFile').files?.[0];if(!file){importMessage('Choose a completed Excel or CSV file first.',true);return;}
 try{
  const XLSX=await ensureSheetJS(),workbook=XLSX.read(await file.arrayBuffer(),{type:'array',cellText:true});
  const sheet=workbook.Sheets[workbook.SheetNames.includes('Leads')?'Leads':workbook.SheetNames[0]];
  const result=validateImportRows(XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false}));
  preparedImport={valid:result.valid,problems:result.problems};renderImportPreview();
  $('importValidButton').disabled=!preparedImport.valid.length;
  $('importValidButton').textContent='Import '+preparedImport.valid.length+' valid '+(preparedImport.valid.length===1?'lead':'leads');
  importMessage(preparedImport.valid.length+' row(s) ready to add; '+result.problems.length+' row(s) need correction.'+(result.problems.length?' Invalid rows will be skipped.':''),result.problems.length>0);
 }catch(error){preparedImport={valid:[],problems:[]};$('importValidButton').disabled=true;$('importValidButton').textContent='Import valid rows';$('importPreview').classList.add('hidden');importMessage(error?.message||String(error),true);}
}
function fillImportOptionsForm(){
 for(const type of IMPORT_OPTION_FIELDS)$('options_'+type).value=importOptions.filter(x=>x.option_type===type).map(x=>type==='salesman'?x.label+' | '+(x.branch_label||''):x.label).join('\n');
}
async function saveImportOptions(){
 if(currentRole!=='owner'&&currentRole!=='admin')throw new Error('Only a workspace owner or admin can change validation lists.');
 const desired=[];
 for(const type of IMPORT_OPTION_FIELDS){
  for(const line of $('options_'+type).value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean)){
   let label=line,branch_label=null;
   if(type==='salesman'){const parts=line.split('|').map(v=>v.trim());if(parts.length!==2||!parts[0]||!parts[1])throw new Error('Enter salespeople as Name | Branch, one per line.');[label,branch_label]=parts;}
   desired.push({organization_id:organizationId,option_type:type,label,branch_label,created_by:user.id});
  }
 }
 const branches=new Set(desired.filter(x=>x.option_type==='branch').map(x=>x.label.toLocaleLowerCase()));
 const invalid=desired.find(x=>x.option_type==='salesman'&&!branches.has(x.branch_label.toLocaleLowerCase()));
 if(invalid)throw new Error('Salesperson "'+invalid.label+'" uses branch "'+invalid.branch_label+'", which is not in the Branches list.');
 const key=x=>x.option_type+'|'+x.label.toLocaleLowerCase()+'|'+String(x.branch_label||'').toLocaleLowerCase();
 const seen=new Set();for(const item of desired){const k=key(item);if(seen.has(k))throw new Error('Duplicate '+IMPORT_OPTION_LABELS[item.option_type]+' value: '+item.label);seen.add(k);}
 const oldKeys=new Set(importOptions.map(key)),newKeys=new Set(desired.map(key)),additions=desired.filter(x=>!oldKeys.has(key(x)));
 if(additions.length){const ins=await supabase.from('lead_import_options').insert(additions);if(ins.error)throw ins.error;}
 const removed=importOptions.filter(x=>!newKeys.has(key(x))).map(x=>x.id);
 if(removed.length){const del=await supabase.from('lead_import_options').delete().in('id',removed).eq('organization_id',organizationId);if(del.error)throw del.error;}
 await loadImportOptions();$('importOptionsDialog').close();importMessage('Validation lists saved. Your Excel template will include these available values.');
}

function ensureWorkspacePicker() {
  const toolbar = document.querySelector('header .toolbar');
  if (!toolbar || $('workspacePicker')) return;
  const select = document.createElement('select'); select.id = 'workspacePicker'; select.setAttribute('aria-label','Active workspace');
  select.style.maxWidth = '190px'; select.style.fontSize = '12px';
  select.onchange = async () => { organizationId = select.value; localStorage.setItem('leadpilot-workspace', organizationId); currentRole = organizations.find(o => o.organization_id === organizationId)?.role || 'member'; renderWorkspacePicker(); await loadData(); };
  toolbar.prepend(select);
}
function renderWorkspacePicker() {
  const selected = organizations.find(o => o.organization_id === organizationId);
  const badge = $('workspaceBadge');
  if (badge) badge.textContent = selected?.organizations?.name || 'Workspace';
  const s = $('workspacePicker'); if (!s) return;
  s.innerHTML = organizations.map(o => '<option value="'+o.organization_id+'">'+esc(o.organizations?.name || 'Workspace')+'</option>').join('');
  s.value = organizationId || '';
  s.classList.toggle('hidden', organizations.length < 2);
}
function render() {
  const active = state.leads.filter(open), due = active.filter(l => l.next_follow_up_at && dateOnly(l.next_follow_up_at) < today()), hot = active.filter(l => score(l) >= 70);
  $('openCount').textContent = active.length; $('dueCount').textContent = due.length; $('hotCount').textContent = hot.length;
  const currency = active[0]?.currency || 'USD';
  $('pipeline').textContent = money(active.reduce((a,l) => a + (Number(l.value)||0), 0), currency);
  $('followCount').textContent = state.logs.length; $('winCount').textContent = state.leads.filter(l => l.stage === 'Won').length;
  $('totalLeads').textContent = state.leads.length; $('wonLeads').textContent = state.leads.filter(l => l.stage === 'Won').length;
  $('lostLeads').textContent = state.leads.filter(l => l.stage === 'Lost').length; $('totalLogs').textContent = state.logs.length;
  $('attention').innerHTML = due.sort((a,b) => score(b)-score(a)).slice(0,4).map(l => '<div class="task"><b>'+esc(l.name)+'</b><small>'+esc(l.company)+' · overdue '+esc(dateOnly(l.next_follow_up_at))+' · score '+score(l)+'</small></div>').join('') || '<p class="muted">Nothing overdue. Add a lead or import a CSV.</p>';
  $('priorityRows').innerHTML = active.slice().sort((a,b)=>score(b)-score(a)).slice(0,8).map(l=>row(l,true)).join('');
  const q = $('search').value.toLowerCase(), pf = $('priorityFilter').value, sf = $('stageFilter').value;
  const filtered = state.leads.filter(l => ([l.name,l.company,l.email,l.phone].join(' ').toLowerCase().includes(q)) && (pf==='all'||priority(l)===pf) && (sf==='all'||l.stage===sf));
  $('leadRows').innerHTML = filtered.map(l=>row(l)).join('') || '<tr><td colspan="7" class="muted">No leads found. Add your first lead or import a CSV.</td></tr>';
  $('draftLead').innerHTML = state.leads.map(l=>'<option value="'+l.id+'">'+esc(l.name)+'</option>').join('');
  $('taskLead').innerHTML = '<option value="">No linked lead</option>'+state.leads.map(l=>'<option value="'+l.id+'">'+esc(l.name)+'</option>').join('');
  $('taskList').innerHTML = state.tasks.map(t=>'<div class="task"><div class="row"><b>'+esc(t.title)+'</b><span class="status">'+(t.completed_at?'Completed':(t.due_at&&dateOnly(t.due_at)<today()?'Overdue':'Open'))+'</span></div><small>'+esc(t.description||'')+' · '+esc(dateOnly(t.due_at)||'No due date')+'</small><div class="actions" style="margin-top:7px">'+(t.completed_at?'':'<button class="secondary" data-task-done="'+t.id+'">Complete</button>')+(currentRole==='owner'||currentRole==='admin'?'<button class="danger" data-task-delete="'+t.id+'">Delete</button>':'')+'</div></div>').join('') || '<p class="muted">No follow-up tasks yet.</p>';
  $('activityList').innerHTML = state.logs.slice(0,10).map(a=>'<div class="task"><b>'+esc(a.subject||a.activity_type)+'</b><small>'+esc(dateOnly(a.occurred_at))+' · '+esc(a.body||'')+'</small></div>').join('') || '<p class="muted">No activity recorded yet.</p>';
  $('notice').classList.add('hidden');
}
function row(l, overview = false) {
  const id = esc(l.id);
  return overview
    ? '<tr><td><b>'+esc(l.name)+'</b><div class="muted">'+esc(l.company)+'</div></td><td>'+money(l.value,l.currency)+'</td><td><b>'+score(l)+'</b></td><td>'+esc(l.stage)+'</td><td>'+esc(dateOnly(l.next_follow_up_at)||'—')+'</td><td><button class="secondary" data-edit="'+id+'">Open</button></td></tr>'
    : '<tr><td><b>'+esc(l.name)+'</b><div class="muted">'+esc([l.contact_name,l.email].filter(Boolean).join(' · '))+'</div></td><td>'+esc(l.company)+'</td><td>'+money(l.value,l.currency)+'</td><td><span class="status">'+priority(l)+'</span> '+score(l)+'</td><td><span class="status">'+esc(l.stage)+'</span></td><td>'+esc(dateOnly(l.next_follow_up_at)||'—')+'</td><td><button type="button" class="action-menu-trigger" data-action-menu="'+id+'" aria-label="Actions for '+esc(l.name)+'" aria-haspopup="menu" aria-expanded="false">⋯</button></td></tr>';
}
async function loadData() {
  if (!organizationId) return;
  setBusy(true);
  try {
    const [leads, logs, tasks] = await Promise.all([
      supabase.from('leads').select('*').eq('organization_id',organizationId).order('created_at',{ascending:false}),
      supabase.from('activities').select('*').eq('organization_id',organizationId).order('occurred_at',{ascending:false}).limit(500),
      supabase.from('tasks').select('*').eq('organization_id',organizationId).order('due_at',{ascending:true}).limit(500)
    ]);
    for (const r of [leads,logs,tasks]) if (r.error) throw r.error;
    state = { leads: leads.data || [], logs: logs.data || [], tasks: tasks.data || [] };
    render();
  } catch (e) { setNotice('Could not load workspace data: '+e.message, true); }
  finally { setBusy(false); }
}
function add(l) {
  editing = l?.id || null; $('dialogTitle').textContent = l ? 'Edit lead' : 'Add lead';
  const f = $('leadForm'); f.reset();
  const vals = {name:l?.name,company:l?.company,lead_name_ar:l?.lead_name_ar,source:l?.source,sales_product:l?.sales_product,segment:l?.segment,contact_name:l?.contact_name,job_title:l?.job_title,email:l?.email,phone:l?.phone,contact_preferences:Array.isArray(l?.contact_preferences)?l.contact_preferences.join(', '):'',value:l?.value??'',currency:l?.currency??'USD',interest:l?.interest??'unknown',last:dateOnly(l?.last_contact_at),next:dateOnly(l?.next_follow_up_at),description:l?.description};
  for (const k of Object.keys(vals)) f.elements[k].value = vals[k] ?? '';
  $('leadDialog').showModal();
}
$('leadForm').onsubmit = async e => {
  e.preventDefault();
  const errorBox = $('leadFormError');
  errorBox.classList.add('hidden'); errorBox.textContent = '';
  if (busy) return;
  if (!user?.id || !organizationId) {
    errorBox.textContent = 'Your sign-in or workspace session is not ready. Please refresh the page, sign in again, and retry.';
    errorBox.classList.remove('hidden');
    return;
  }
  const f = new FormData(e.target), o = Object.fromEntries(f.entries());
  const rawValue=String(o.value??'').trim(),email=String(o.email||'').trim(),phone=String(o.phone||'').trim();
  if(!String(o.name||'').trim()||String(o.name).trim().length>50){errorBox.textContent='Lead name is required and must be 50 characters or fewer.';errorBox.classList.remove('hidden');return}
  if(!rawValue||!Number.isFinite(Number(rawValue))||Number(rawValue)<0){errorBox.textContent='Enter a valid deal value of zero or more.';errorBox.classList.remove('hidden');return}
  if(!email&&!phone){errorBox.textContent='Enter an email address or a phone number.';errorBox.classList.remove('hidden');return}
  const payload = { organization_id:organizationId, created_by:user.id, name:String(o.name||'').trim(), company:String(o.company||'').trim()||null, lead_name_ar:String(o.lead_name_ar||'').trim()||null, source:String(o.source||'').trim()||null, sales_product:String(o.sales_product||'').trim()||null, segment:String(o.segment||'').trim()||null, contact_name:String(o.contact_name||'').trim()||null, job_title:String(o.job_title||'').trim()||null, contact_preferences:String(o.contact_preferences||'').split(/[;,]/).map(v=>v.trim()).filter(Boolean), description:String(o.description||'').trim()||null, email:email||null, phone:phone||null, value:Number(rawValue), currency:o.currency, interest:o.interest, last_contact_at:toIso(o.last), next_follow_up_at:toIso(o.next) };
  if (!payload.name) {
    errorBox.textContent = 'Please enter the lead name.';
    errorBox.classList.remove('hidden');
    return;
  }
  setBusy(true);
  try {
    const result = editing
      ? await supabase.from('leads').update(payload).eq('id',editing).eq('organization_id',organizationId).select().single()
      : await supabase.from('leads').insert(payload).select().single();
    if (result.error) throw result.error;
    if (!result.data) throw new Error('The database returned no saved lead. Please retry.');
    $('leadDialog').close(); await loadData();
  } catch(err) {
    console.error('LeadPilot save lead failed:', err);
    const detail = [err.message, err.code ? 'Code: '+err.code : '', err.details || '', err.hint ? 'Hint: '+err.hint : ''].filter(Boolean).join(' · ');
    errorBox.textContent = 'Could not save lead: ' + detail;
    errorBox.classList.remove('hidden');
  } finally { setBusy(false); }
};
function closeRowActionMenu(restore=false){
 if(activeActionMenu)activeActionMenu.remove();
 if(actionMenuTrigger){actionMenuTrigger.setAttribute('aria-expanded','false');if(restore)actionMenuTrigger.focus();}
 activeActionMenu=null;actionMenuTrigger=null;
}
function toggleRowActionMenu(trigger){
 if(activeActionMenu&&actionMenuTrigger===trigger){closeRowActionMenu(true);return;}
 closeRowActionMenu();
 const id=trigger.dataset.actionMenu;
 const menu=document.createElement('div');menu.className='action-popover';menu.setAttribute('role','menu');
 const actions=[['view','◉','View',''],['edit','✎','Edit',''],['status','↻','Change status',''],['log','☷','Log activity',''],['delete','🗑','Delete','delete-action']];
 menu.innerHTML=actions.map(item=>'<button type="button" role="menuitem" class="'+item[3]+'" data-row-action="'+item[0]+'" data-lead="'+id+'"><span aria-hidden="true">'+item[1]+'</span><span>'+item[2]+'</span></button>').join('');
 const rect=trigger.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(rect.right-190,window.innerWidth-198))+'px';menu.style.top=Math.min(rect.bottom+4,window.innerHeight-230)+'px';
 document.body.append(menu);activeActionMenu=menu;actionMenuTrigger=trigger;trigger.setAttribute('aria-expanded','true');
 menu.querySelector('[role="menuitem"]')?.focus();
}
function leadDetailFields(lead){
 const prefs=Array.isArray(lead.contact_preferences)?lead.contact_preferences.join(', '):lead.contact_preferences;
 const fields=[
  ['Lead name EN',lead.name],['Lead name AR',lead.lead_name_ar],['Status',lead.stage],['Company',lead.company],
  ['Deal value',money(lead.value,lead.currency)],['Source',lead.source],['Branch',lead.branch],['Region',lead.region],
  ['Sector',lead.sector],['Segment',lead.segment],['Salesman',lead.salesman_name],['Sales product',lead.sales_product],
  ['Number of units',lead.number_of_units],['Contact person',lead.contact_name],['Job title',lead.job_title],
  ['Email',lead.email],['Phone',lead.phone],['Contact preferences',prefs],['Description',lead.description]
 ];
 return '<div class="lead-card-grid">'+fields.map(pair=>'<div class="lead-field"><b>'+esc(pair[0])+'</b><span>'+esc(pair[1]??'—')+'</span></div>').join('')+'</div>';
}
async function fetchAllLeadActivities(id){
 const all=[],pageSize=500;let offset=0;
 while(true){
  const result=await supabase.from('activities').select('id,organization_id,lead_id,user_id,activity_type,subject,body,occurred_at,created_at').eq('organization_id',organizationId).eq('lead_id',id).order('occurred_at',{ascending:true}).order('created_at',{ascending:true}).range(offset,offset+pageSize-1);
  if(result.error)throw result.error;
  const page=result.data||[];all.push(...page);
  if(page.length<pageSize)break;
  offset+=pageSize;
 }
 return all;
}
function renderLeadActivity(items){
 const list=$('leadActivityList');
 if(!items.length){list.innerHTML='<div class="task">No activity yet.</div>';return;}
 list.innerHTML=items.map(item=>{
  const author=item.user_id?(item.user_id===user?.id?'You':'Workspace member'):'System';
  const kind=item.activity_type==='status_change'?'Status change':String(item.activity_type||'Activity').replace(/_/g,' ').replace(/^./,x=>x.toUpperCase());
  const date=new Date(item.occurred_at||item.created_at);
  const timestamp=Number.isNaN(date.getTime())?'Date unavailable':date.toLocaleString();
  return '<article class="activity-item"><div class="activity-meta"><span>'+esc(author)+' · '+esc(kind)+'</span><time>'+esc(timestamp)+'</time></div><h3>'+esc(item.subject||kind)+'</h3><p>'+esc(item.body||'No additional details.')+'</p></article>';
 }).join('');
}
async function showLeadDetails(id){
 const lead=state.leads.find(x=>x.id===id);if(!lead)return;
 detailLeadId=id;$('leadDetailCard').innerHTML=leadDetailFields(lead);$('leadActivityList').innerHTML='<div class="muted">Loading activity…</div>';
 $('leadDetailDialog').showModal();
 try{const items=await fetchAllLeadActivities(id);if(detailLeadId===id)renderLeadActivity(items);}
 catch(error){$('leadActivityList').innerHTML='<div class="notice" role="alert">Could not load activity: '+esc(error?.message||String(error))+'</div>';}
}
function beginLogActivity(id){
 const lead=state.leads.find(x=>x.id===id);if(!lead||busy)return;
 activityLeadId=id;$('activityLeadLabel').textContent='Lead: '+lead.name;
 $('activityType').value='call';$('activitySubject').value='';$('activityBody').value='';
 $('activityFormError').classList.add('hidden');$('activityFormError').textContent='';$('activityDialog').showModal();
}
$('closeLeadDetail').onclick=()=>$('leadDetailDialog').close();
$('closeActivity').onclick=$('cancelActivity').onclick=()=>$('activityDialog').close();
$('activityForm').onsubmit=async event=>{
 event.preventDefault();
 const lead=state.leads.find(x=>x.id===activityLeadId),type=$('activityType').value,subject=$('activitySubject').value.trim(),body=$('activityBody').value.trim(),errorBox=$('activityFormError');
 errorBox.classList.add('hidden');errorBox.textContent='';
 if(!lead)return;
 if(!subject||!body){errorBox.textContent='Enter a subject and activity details.';errorBox.classList.remove('hidden');return;}
 const save=$('saveActivity');save.disabled=true;save.textContent='Saving…';
 try{
  const result=await supabase.rpc('log_lead_activity',{p_lead_id:lead.id,p_activity_type:type,p_subject:subject,p_body:body});
  if(result.error)throw result.error;
  $('activityDialog').close();await loadData();
  if(detailLeadId===lead.id&&$('leadDetailDialog').open)renderLeadActivity(await fetchAllLeadActivities(lead.id));
 }catch(error){errorBox.textContent='Could not save activity: '+(error?.message||String(error));errorBox.classList.remove('hidden');}
 finally{save.disabled=false;save.textContent='Save activity';}
};
async function completeTask(id) {
  const t=state.tasks.find(x=>x.id===id); if(!t||busy)return; setBusy(true);
  try { const r=await supabase.from('tasks').update({completed_at:new Date().toISOString()}).eq('id',id).eq('organization_id',organizationId); if(r.error)throw r.error; await loadData(); }
  catch(e){setNotice('Could not complete task: '+e.message,true)} finally{setBusy(false)}
}
async function deleteTask(id) {
  if(currentRole!=='owner'&&currentRole!=='admin'){setNotice('Only workspace owners and admins can delete tasks.',true);return}
  if(!confirm('Delete this task?'))return; setBusy(true);
  try { const r=await supabase.from('tasks').delete().eq('id',id).eq('organization_id',organizationId); if(r.error)throw r.error; await loadData(); }
  catch(e){setNotice('Could not delete task: '+e.message,true)} finally{setBusy(false)}
}
$('taskForm').onsubmit=async e=>{e.preventDefault();if(busy)return;const f=new FormData(e.target);const title=String(f.get('title')||'').trim();if(!title)return;const due=String(f.get('due_at')||'');const lead=String(f.get('lead_id')||'');setBusy(true);
  try {const r=await supabase.from('tasks').insert({organization_id:organizationId,title,description:String(f.get('description')||'').trim()||null,lead_id:lead||null,due_at:due?toIso(due):null,created_by:user.id});if(r.error)throw r.error;e.target.reset();await loadData();}
  catch(err){setNotice('Could not create task: '+err.message,true)}finally{setBusy(false)}
};
function beginStatusChange(id) {
  const lead=state.leads.find(x=>x.id===id); if(!lead||busy)return;
  statusLeadId=id;
  $('statusLeadName').textContent=lead.name+' · Current status: '+lead.stage;
  $('statusNext').value=lead.stage;
  $('statusComment').value='';
  $('statusFormError').classList.add('hidden'); $('statusFormError').textContent='';
  $('statusDialog').showModal();
}
$('closeStatus').onclick=$('cancelStatus').onclick=()=>$('statusDialog').close();
$('statusForm').onsubmit=async event=>{
  event.preventDefault();
  const lead=state.leads.find(x=>x.id===statusLeadId),next=$('statusNext').value,comment=$('statusComment').value.trim(),errorBox=$('statusFormError');
  errorBox.classList.add('hidden');errorBox.textContent='';
  if(!lead)return;
  if(!comment){errorBox.textContent='A comment is required to change the lead status.';errorBox.classList.remove('hidden');$('statusComment').focus();return;}
  if(next===lead.stage){errorBox.textContent='Choose a different status before saving.';errorBox.classList.remove('hidden');return;}
  const save=$('saveStatus');save.textContent='Saving…';setBusy(true);
  try{
    const result=await supabase.rpc('change_lead_status',{p_lead_id:lead.id,p_new_status:next,p_comment:comment});
    if(result.error)throw result.error;
    $('statusDialog').close();await loadData();
  }catch(error){errorBox.textContent='Could not change status: '+(error?.message||String(error));errorBox.classList.remove('hidden');}
  finally{setBusy(false);save.textContent='Save status';}
};
async function deleteLead(id) {
  const l=state.leads.find(x=>x.id===id); if(!l||busy||!confirm('Delete '+l.name+' and its linked activity/task history?')) return;
  setBusy(true);
  try { const r=await supabase.from('leads').delete().eq('id',id).eq('organization_id',organizationId); if(r.error)throw r.error; await loadData(); }
  catch(e){setNotice('Could not delete lead: '+e.message,true)} finally{setBusy(false)}
}
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&activeActionMenu){event.preventDefault();closeRowActionMenu(true);}});
document.addEventListener('click', e => {
  const trigger=e.target.closest('[data-action-menu]');
  if(trigger){toggleRowActionMenu(trigger);return;}
  if(activeActionMenu&&!activeActionMenu.contains(e.target))closeRowActionMenu();
  const action=e.target.closest('[data-row-action]');
  if(action){
    const id=action.dataset.lead,kind=action.dataset.rowAction;closeRowActionMenu();
    if(kind==='view')showLeadDetails(id);
    else if(kind==='edit')add(state.leads.find(l=>l.id===id));
    else if(kind==='status')beginStatusChange(id);
    else if(kind==='log')beginLogActivity(id);
    else if(kind==='delete')deleteLead(id);
    return;
  }
  const n=e.target.closest('[data-page]'); if(n)show(n.dataset.page);
  const g=e.target.closest('[data-go]'); if(g)show(g.dataset.go);
  const ed=e.target.closest('[data-edit]'); if(ed)add(state.leads.find(l=>l.id===ed.dataset.edit));
  const st=e.target.closest('[data-status]'); if(st)beginStatusChange(st.dataset.status);
  const lg=e.target.closest('[data-log]'); if(lg)beginLogActivity(lg.dataset.log);
  const del=e.target.closest('[data-delete]'); if(del)deleteLead(del.dataset.delete);
  const done=e.target.closest('[data-task-done]'); if(done)completeTask(done.dataset.taskDone);
  const taskDel=e.target.closest('[data-task-delete]'); if(taskDel)deleteTask(taskDel.dataset.taskDelete);
});
$('addTop').onclick=$('addBtn').onclick=()=>{ if(!user?.id || !organizationId){ setNotice('Your workspace is still connecting. Wait a moment, then refresh and sign in again if this continues.',true); return; } add(); };
$('cancel').onclick=()=>$('leadDialog').close();
['search','priorityFilter','stageFilter'].forEach(id=>$(id).addEventListener('input',render));

$('importBtn').onclick=async()=>{
 preparedImport={valid:[],problems:[]};$('importSummary').classList.add('hidden');$('importPreview').classList.add('hidden');$('importValidButton').disabled=true;$('importValidButton').textContent='Import valid rows';$('importFile').value='';
 try{await loadImportOptions();$('importDialog').showModal()}catch(err){setNotice('Could not load import validation lists: '+err.message,true)}
};
$('closeImport').onclick=$('cancelImport').onclick=()=>$('importDialog').close();
$('importFile').onchange=()=>{preparedImport={valid:[],problems:[]};$('importValidButton').disabled=true;$('importValidButton').textContent='Import valid rows';if($('importFile').files[0])validateLeadImport()};
$('downloadLeadTemplate').onclick=async()=>{try{await downloadLeadTemplate()}catch(err){importMessage(err?.message||String(err),true)}};
$('manageImportOptions').onclick=()=>{fillImportOptionsForm();$('importOptionsStatus').classList.add('hidden');$('importOptionsDialog').showModal()};
$('closeImportOptions').onclick=$('cancelImportOptions').onclick=()=>$('importOptionsDialog').close();
$('saveImportOptions').onclick=async()=>{
 try{await saveImportOptions()}
 catch(err){const b=$('importOptionsStatus');b.textContent=err?.message||String(err);b.classList.remove('hidden');b.style.borderColor='#c43f52';b.style.background='#fff1f2';b.style.color='#a52b3d'}
};
$('importValidButton').onclick=async()=>{
 if(!preparedImport.valid.length||busy)return;
 const button=$('importValidButton'),batch=preparedImport.valid.slice();button.textContent='Adding leads…';setBusy(true);
 try{
  const result=await supabase.from('leads').insert(batch).select('id');
  if(result.error)throw result.error;
  const inserted=result.data?.length??batch.length;
  await loadData();preparedImport={valid:[],problems:[]};
  $('importPreview').classList.add('hidden');importMessage('Successfully added '+inserted+' '+(inserted===1?'lead':'leads')+'.');
  button.textContent='Import complete';
 }catch(error){
  button.textContent='Retry import';
  importMessage('Could not add leads: '+(error?.message||String(error)),true);
 }finally{setBusy(false);if(!preparedImport.valid.length)button.disabled=true;}
};
function csvCell(v){return '"'+String(v??'').replace(/"/g,'""')+'"'}
$('exportBtn').onclick=()=>{const cols=['name','lead_name_ar','source','salesman_name','sales_product','sector','branch','region','number_of_units','segment','contact_name','job_title','email','phone','contact_preferences','description','company','value','currency','stage','interest','last_contact_at','next_follow_up_at','notes'];const data=[cols.join(','),...state.leads.map(l=>cols.map(k=>csvCell(k.endsWith('_at')?dateOnly(l[k]):Array.isArray(l[k])?l[k].join('; '):l[k])).join(','))].join('\r\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'text/csv'}));a.download='leadpilot-leads.csv';a.click();URL.revokeObjectURL(a.href)};
$('generate').onclick=()=>{const l=state.leads.find(x=>x.id===$('draftLead').value);if(!l){alert('Add or import a lead first.');return}const ctx=$('context').value.trim(),s=$('situation').value,hello='Hi '+l.name.split(' ')[0]+',';const body={gentle:'I wanted to check whether you are still exploring your options. I would be happy to help with any questions.',viewing:'Thank you for taking the time to view the option. I would love to hear your thoughts and answer any questions.',quiet:'I know priorities change, so I wanted to check whether this is still something you would like to explore.',details:'I can share more details and help you compare the options that best match your requirements.'}[s];$('draft').value=$('channel').value==='Email'?'Subject: Following up on your enquiry\n\n'+hello+'\n\n'+body+(ctx?'\n\n'+ctx:'')+'\n\nWould a quick conversation this week be useful?\n\nBest regards':' '+hello+'\n\n'+body+(ctx?'\n\n'+ctx:'')+'\n\nWould a quick conversation this week be useful?';$('copyStatus').textContent='Review and personalize before sending.'};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('draft').value);$('copyStatus').textContent='Copied to clipboard.'}catch{$('draft').select();$('copyStatus').textContent='Select and copy manually.'}};
$('clear').onclick=()=>alert('Workspace data is stored securely in Supabase. Use lead deletion or contact your workspace administrator for data removal.');
async function withTimeout(promise, label, ms = 12000) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label + ' timed out after ' + ms/1000 + ' seconds')), ms); })
    ]);
  } finally { clearTimeout(timer); }
}
async function init() {
  setNotice('Connecting securely to your LeadPilot workspace…');
  try {
    setNotice('Checking your sign-in session…');
    const sessionResult = await withTimeout(supabase.auth.getSession(), 'Checking sign-in session');
    const session = sessionResult?.data?.session;
    if (sessionResult?.error) throw sessionResult.error;
    if (!session?.user) {
      $('authGateStatus').textContent = 'You are signed out. Opening sign in…';
      location.replace('./auth.html');
      return;
    }
    user = session.user;
    updateAuthControl();
    const customerBadge = $('customerBadge');
    if (customerBadge) customerBadge.innerHTML = '<span>'+esc(user.email || 'Signed in customer')+'</span>';

    setNotice('Loading your workspace access…');
    const membershipResult = await withTimeout(
      supabase.from('memberships').select('organization_id,role,organizations(name,slug)').eq('user_id',user.id),
      'Loading workspace access'
    );
    if (membershipResult.error) throw membershipResult.error;
    organizations = membershipResult.data || [];
    if (!organizations.length) {
      $('authGateStatus').textContent = 'No workspace is linked to this account. Opening workspace setup…';
      location.replace('./auth.html');
      return;
    }
    const requestedWorkspace = new URLSearchParams(location.search).get('workspace') || localStorage.getItem('leadpilot-workspace');
    const selectedWorkspace = organizations.find(o => o.organization_id === requestedWorkspace) || organizations[0];
    organizationId = selectedWorkspace.organization_id;
    localStorage.setItem('leadpilot-workspace', organizationId);
    currentRole = selectedWorkspace.role || 'member';
    document.body.classList.remove('auth-pending');
    ensureWorkspacePicker(); renderWorkspacePicker();
    setNotice('Loading your leads and workspace activity…');
    await withTimeout(loadData(), 'Loading workspace data');
  } catch (err) {
    console.error('LeadPilot startup failed:', err);
    $('authGateStatus').textContent = 'Could not verify your sign-in. Use the sign-in link or refresh the page.';
    setNotice('LeadPilot could not finish connecting: '+(err?.message||String(err))+'. Refresh the page. If this continues, share this message with support.', true);
  }
}
supabase.auth.onAuthStateChange((event,session)=>{
  if(event === 'SIGNED_OUT') {
    user = null; organizationId = null; updateAuthControl();
    location.href = './auth.html';
  }
});
init();
