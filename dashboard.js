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
    : '<tr><td><b>'+esc(l.name)+'</b><div class="muted">'+esc(l.email)+'</div></td><td>'+esc(l.company)+'</td><td>'+money(l.value,l.currency)+'</td><td><span class="status">'+priority(l)+'</span> '+score(l)+'</td><td>'+esc(l.stage)+'</td><td>'+esc(dateOnly(l.next_follow_up_at)||'—')+'</td><td><div class="actions"><button class="secondary" data-edit="'+id+'">Edit</button><button class="ghost" data-log="'+id+'">Log</button><button class="danger" data-delete="'+id+'">Delete</button></div></td></tr>';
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
  const vals = {name:l?.name,company:l?.company,email:l?.email,phone:l?.phone,value:l?.value??0,currency:l?.currency??'USD',interest:l?.interest??'unknown',stage:l?.stage??'New',last:dateOnly(l?.last_contact_at),next:dateOnly(l?.next_follow_up_at),notes:l?.notes};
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
  const payload = { organization_id:organizationId, created_by:user.id, name:String(o.name||'').trim(), company:o.company||null, email:o.email||null, phone:o.phone||null, value:Math.max(0,Number(o.value)||0), currency:o.currency, interest:o.interest, stage:o.stage, last_contact_at:toIso(o.last), next_follow_up_at:toIso(o.next), notes:o.notes||null };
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
async function logLead(id) {
  const l = state.leads.find(x=>x.id===id); if (!l || busy) return;
  const body = prompt('Add a short note about this follow-up (optional):','Follow-up completed');
  if (body === null) return;
  setBusy(true);
  try {
    const now = new Date().toISOString();
    const a = await supabase.from('activities').insert({organization_id:organizationId,lead_id:id,user_id:user.id,activity_type:'follow_up',subject:'Follow-up logged',body:body||null,occurred_at:now});
    if (a.error) throw a.error;
    const u = await supabase.from('leads').update({last_contact_at:now}).eq('id',id).eq('organization_id',organizationId);
    if (u.error) throw u.error;
    await loadData(); alert('Follow-up saved to your workspace.');
  } catch(e) { setNotice('Could not save follow-up: '+e.message,true); }
  finally { setBusy(false); }
}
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
async function deleteLead(id) {
  const l=state.leads.find(x=>x.id===id); if(!l||busy||!confirm('Delete '+l.name+' and its linked activity/task history?')) return;
  setBusy(true);
  try { const r=await supabase.from('leads').delete().eq('id',id).eq('organization_id',organizationId); if(r.error)throw r.error; await loadData(); }
  catch(e){setNotice('Could not delete lead: '+e.message,true)} finally{setBusy(false)}
}
document.addEventListener('click', e => {
  const n=e.target.closest('[data-page]'); if(n)show(n.dataset.page);
  const g=e.target.closest('[data-go]'); if(g)show(g.dataset.go);
  const ed=e.target.closest('[data-edit]'); if(ed)add(state.leads.find(l=>l.id===ed.dataset.edit));
  const lg=e.target.closest('[data-log]'); if(lg)logLead(lg.dataset.log);
  const del=e.target.closest('[data-delete]'); if(del)deleteLead(del.dataset.delete);
  const done=e.target.closest('[data-task-done]'); if(done)completeTask(done.dataset.taskDone);
  const taskDel=e.target.closest('[data-task-delete]'); if(taskDel)deleteTask(taskDel.dataset.taskDelete);
});
$('addTop').onclick=$('addBtn').onclick=()=>{ if(!user?.id || !organizationId){ setNotice('Your workspace is still connecting. Wait a moment, then refresh and sign in again if this continues.',true); return; } add(); };
$('cancel').onclick=()=>$('leadDialog').close();
['search','priorityFilter','stageFilter'].forEach(id=>$(id).addEventListener('input',render));
$('importBtn').onclick=()=>$('csv').click();
function parseCSV(t) { let rows=[],r=[],v='',q=false; for(let i=0;i<t.length;i++){let c=t[i];if(c==='"'&&q&&t[i+1]==='"'){v+='"';i++}else if(c==='"')q=!q;else if(c===','&&!q){r.push(v);v=''}else if((c==='\n'||c==='\r')&&!q){if(c==='\r'&&t[i+1]==='\n')i++;r.push(v);if(r.some(x=>x.trim()))rows.push(r);r=[];v=''}else v+=c}r.push(v);if(r.some(x=>x.trim()))rows.push(r);return rows; }
$('csv').onchange = async e => {
  const file=e.target.files[0]; if(!file)return;
  try {
    const rows=parseCSV(await file.text()), heads=rows.shift().map(x=>x.trim().toLowerCase()), ix=k=>heads.indexOf(k);
    const added=rows.map(r=>({organization_id:organizationId,name:(r[ix('name')]||r[ix('full_name')]||'').trim(),company:r[ix('company')]||null,email:r[ix('email')]||null,phone:r[ix('phone')]||null,value:Math.max(0,Number(r[ix('value')]||r[ix('amount')]||0)),currency:r[ix('currency')]||'USD',stage:['New','Contacted','Qualified','Viewing','Proposal','Won','Lost'].includes(r[ix('stage')])?r[ix('stage')]:'New',interest:['low','medium','high'].includes((r[ix('interest')]||'').toLowerCase())?(r[ix('interest')]||'').toLowerCase():'unknown',last_contact_at:toIso(r[ix('last')]||''),next_follow_up_at:toIso(r[ix('next')]||''),notes:r[ix('notes')]||null})).filter(l=>l.name);
    if(!added.length)throw Error('No rows with a name column found');
    const result=await supabase.from('leads').insert(added); if(result.error)throw result.error;
    await loadData(); alert('Imported '+added.length+' leads into this workspace.');
  } catch(err){alert('Import failed: '+err.message)} e.target.value='';
};
function csvCell(v){return '"'+String(v??'').replace(/"/g,'""')+'"'}
$('exportBtn').onclick=()=>{const cols=['name','company','email','phone','value','currency','stage','interest','last_contact_at','next_follow_up_at','notes'];const data=[cols.join(','),...state.leads.map(l=>cols.map(k=>csvCell(k.endsWith('_at')?dateOnly(l[k]):l[k])).join(','))].join('\r\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'text/csv'}));a.download='leadpilot-leads.csv';a.click();URL.revokeObjectURL(a.href)};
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
    $('notice').textContent = 'Signed in as '+(user.email||'LeadPilot user')+' · Workspace: '+(selectedWorkspace.organizations?.name||'Business');
    $('notice').classList.remove('hidden');
    $('notice').style.borderColor='#385782';$('notice').style.background='#111d31';$('notice').style.color='#cfe0ff';
    setNotice('Loading your leads and workspace activity…');
    await withTimeout(loadData(), 'Loading workspace data');
    $('notice').textContent = 'Signed in as '+(user.email||'LeadPilot user')+' · Workspace: '+(organizations.find(o => o.organization_id === organizationId)?.organizations?.name||'Business');
    $('notice').classList.remove('hidden');
    $('notice').style.borderColor='#385782';$('notice').style.background='#111d31';$('notice').style.color='#cfe0ff';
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
