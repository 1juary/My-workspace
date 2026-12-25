import { button, el } from './ui.js';

const QUICK_PICK_LIMIT = 20;

// Key, label, checked by default, requires disclosure confirmation.
export const mailOptions = [
  ['includeCurrent','包含本次动态及留言',true],
  ['includeHistory','包含历史已发布动态',true],
  ['includeImages','包含关联图片',true],
  ['includeResources','包含关联资源',true],
  ['includeMaterials','显示引用的物料名称',true,true],
  ['includeContacts','显示引用的联系人及公司',true,true],
  ['includeShipping','包含本次收货人、公司、电话及地址',false,true]
];

export function mailLabels(value,scope) {
  return String(value??'')
    .replace(/〔ITM-\d+｜([^〔〕\r\n]+)〕/g,(_,name)=>scope.includeMaterials?name:'【物料已隐藏】')
    .replace(/〔CNT-\d+(?:@[a-f0-9]{20})?｜([^〔〕\r\n]+)〕/g,(_,name)=>scope.includeContacts?name:'【联系人已隐藏】');
}

export const LAST_TASK_MAIL_KEY = 'pm-task-last-mail-v1';

export function saveLastTaskMail(taskId, toIds, ccIds, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!taskId || !storage) return;
  try {
    const map = JSON.parse(storage.getItem(LAST_TASK_MAIL_KEY) || '{}') || {};
    map[taskId] = { toIds: [...(toIds || [])], ccIds: [...(ccIds || [])], at: new Date().toISOString() };
    const entries = Object.entries(map).sort((a, b) => Date.parse(b[1]?.at || 0) - Date.parse(a[1]?.at || 0)).slice(0, 120);
    storage.setItem(LAST_TASK_MAIL_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {}
}

export function lastTaskMailRecipients(receipts, taskId, people, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!taskId) return null;
  let localEntry = null;
  try {
    const map = storage ? JSON.parse(storage.getItem(LAST_TASK_MAIL_KEY) || '{}') : null;
    if (map?.[taskId] && ((map[taskId].toIds?.length || 0) + (map[taskId].ccIds?.length || 0) > 0)) {
      localEntry = map[taskId];
    }
  } catch {}

  const taskReceipts = (receipts || []).filter(r => r && r.taskId === taskId && r.delivery !== 'failed');
  const sentOnly = taskReceipts.filter(r => r.delivery === 'sent');
  const pool = sentOnly.length ? sentOnly : taskReceipts;

  let receiptEntry = null;
  if (pool.length) {
    const batches = new Map();
    for (const r of pool) {
      const key = r.assignedAt || r.sentAt || r.updateId || 'default';
      if (!batches.has(key)) batches.set(key, []);
      batches.get(key).push(r);
    }
    const latestBatch = [...batches.values()].sort((a, b) => {
      const ta = Math.max(...a.map(x => Date.parse(x.sentAt || x.assignedAt || '') || 0));
      const tb = Math.max(...b.map(x => Date.parse(x.sentAt || x.assignedAt || '') || 0));
      return tb - ta;
    })[0];

    if (latestBatch?.length) {
      const byName = new Map();
      const byEmail = new Map();
      for (const p of people || []) {
        const nm = String(p.DRI_Name || '').trim().toLowerCase();
        const em = String(p.Email_or_Contact || '').trim().toLowerCase();
        if (nm && !byName.has(nm)) byName.set(nm, p.DRI_ID);
        if (em && !byEmail.has(em)) byEmail.set(em, p.DRI_ID);
      }
      const toIds = [];
      const ccIds = [];
      const seen = new Set();
      let unmatched = 0;
      for (const r of latestBatch) {
        const key = String(r.recipient || '').trim().toLowerCase();
        const driId = byEmail.get(key) || byName.get(key);
        if (!driId) { unmatched++; continue; }
        if (seen.has(driId)) continue;
        seen.add(driId);
        if (r.role === 'cc') ccIds.push(driId);
        else toIds.push(driId);
      }
      const at = latestBatch.map(x => x.sentAt || x.assignedAt || '').find(Boolean) || '';
      if (toIds.length || ccIds.length) {
        receiptEntry = { toIds, ccIds, at, unmatched };
      }
    }
  }

  if (localEntry && receiptEntry) {
    const tLocal = Date.parse(localEntry.at || '') || 0;
    const tRec = Date.parse(receiptEntry.at || '') || 0;
    return tLocal >= tRec ? { ...localEntry, unmatched: 0 } : receiptEntry;
  }
  return localEntry ? { ...localEntry, unmatched: 0 } : receiptEntry;
}

export function mentionPeople(people) {
  return people.filter(person => String(person.Active).toLowerCase() !== 'false' &&
    /^[a-z0-9!#$%&'*+/=?^_\x60{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_\x60{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(String(person.Email_or_Contact || '').trim()));
}

export function mentionRecipients(people, task, { onChange, showReply = true } = {}) {
  const recentKey = 'pm-mention-recent';
  let recent = [];
  try { const saved = JSON.parse(localStorage.getItem(recentKey)); if (Array.isArray(saved)) recent = saved; } catch {}
  const selected = new Map();
  const unique = new Map();
  for (const person of people) {
    const email = person.Email_or_Contact.trim().toLowerCase();
    if (!unique.has(email)) unique.set(email, person);
  }
  const directory = [...unique.values()];
  const byId = new Map(people.map(person => [person.DRI_ID, person]));
  const relevant = new Set([task?.DRI_ID, task?.DRI, ...String(task?.Collaborators || '').split(/[、，,;；\n]/)]
    .map(value => String(value || '').trim().toLowerCase()).filter(Boolean));
  const isRelevant = person => [person.DRI_ID, person.DRI_Name, person.Email_or_Contact]
    .some(value => relevant.has(String(value || '').trim().toLowerCase()));
  const quickPeople = [...directory.filter(isRelevant), ...recent.map(id => byId.get(id)).filter(Boolean), ...directory];
  const suggestions = [...new Set(quickPeople)].slice(0, QUICK_PICK_LIMIT);
  const envelope = el('div', '', 'mail-envelope');
  const quick = el('div', '', 'quick-pick-bar');
  const counts = el('span', '', 'footer-summary');
  counts.setAttribute('aria-live', 'polite');
  let active = 'to';
  let disabled = false;
  let edited = false;
  const rows = {};
  const ids = role => [...selected].filter(([, value]) => value === role).map(([id]) => id);
  const summary = () => '主送 ' + ids('to').length + ' 人 · 抄送 ' + ids('cc').length + ' 人';
  function add(person, role) {
    if (disabled) return;
    edited = true;
    const email = person.Email_or_Contact.trim().toLowerCase();
    for (const id of selected.keys()) {
      if (byId.get(id).Email_or_Contact.trim().toLowerCase() === email) selected.delete(id);
    }
    selected.set(person.DRI_ID, role);
    rows[role].input.value = '';
    draw();
    onChange?.();
    rows[role].input.focus();
  }
  for (const [role, label] of [['to', '主送'], ['cc', '抄送']]) {
    const row = el('div', '', 'env-row');
    const name = el('div', label, 'env-label');
    name.append(el('span', role.toUpperCase(), 'env-role-tag'));
    const field = el('div', '', 'chip-field');
    const input = el('input', '', 'chip-input');
    input.setAttribute('aria-label', label + '，输入姓名或邮箱');
    input.placeholder = '输入姓名或邮箱';
    input.autocomplete = 'off';
    const dropdown = el('div', '', 'ac-dropdown');
    const entry = rows[role] = { row, field, input, dropdown, index: 0, matches: [] };
    row.append(name, field, dropdown);
    envelope.append(row);
    input.addEventListener('focus', () => { active = role; draw(); });
    input.addEventListener('blur', () => { dropdown.hidden = true; });
    input.addEventListener('input', () => { entry.index = 0; complete(role); });
    input.addEventListener('keydown', event => {
      if (event.isComposing || event.ctrlKey || event.metaKey) return;
      const { matches } = entry;
      if (event.key === 'Backspace' && !input.value) {
        edited = true;
        if (selected.delete(ids(role).at(-1))) onChange?.();
        draw();
      } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && matches.length) {
        event.preventDefault();
        entry.index = (entry.index + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
        complete(role);
        dropdown.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'Enter' && matches.length && !dropdown.hidden) {
        event.preventDefault();
        add(matches[entry.index], role);
      } else if (event.key === 'Escape' && !dropdown.hidden) {
        event.preventDefault();
        dropdown.hidden = true;
      }
    });
  }
  function complete(role) {
    const { input, dropdown, index } = rows[role];
    const query = input.value.trim().toLowerCase();
    const matches = directory.filter(p => query && selected.get(p.DRI_ID) !== role &&
      (p.DRI_Name + ' ' + p.Email_or_Contact).toLowerCase().includes(query));
    rows[role].matches = matches;
    dropdown.hidden = !matches.length || document.activeElement !== input || disabled;
    dropdown.replaceChildren(...matches.map((person, i) => {
      const option = button(person.DRI_Name + ' · ' + person.Email_or_Contact, () => add(person, role),
        'ac-item' + (i === index ? ' active' : ''));
      option.addEventListener('mousedown', event => event.preventDefault());
      return option;
    }));
  }
  function draw() {
    for (const [role, entry] of Object.entries(rows)) {
      // Keep the input mounted so typing focus survives role changes.
      for (const chip of entry.field.querySelectorAll('.recipient-chip')) chip.remove();
      if (!entry.input.parentNode) entry.field.append(entry.input);
      for (const person of ids(role).map(id => byId.get(id))) {
        const other = role === 'to' ? 'cc' : 'to';
        const chip = el('span', person.DRI_Name || person.Email_or_Contact, 'recipient-chip is-' + role);
        chip.title = person.Email_or_Contact;
        const move = button('⇄', () => add(person, other), 'chip-act');
        const remove = button('×', () => { edited = true; selected.delete(person.DRI_ID); onChange?.(); draw(); entry.input.focus(); }, 'chip-act chip-remove');
        move.setAttribute('aria-label', '将 ' + person.DRI_Name + ' 移至' + (other === 'to' ? '主送' : '抄送'));
        remove.setAttribute('aria-label', '移除 ' + person.DRI_Name);
        move.disabled = remove.disabled = disabled;
        chip.append(move, remove);
        entry.field.insertBefore(chip, entry.input);
      }
      entry.row.classList.toggle('focused-row', active === role);
      entry.input.disabled = disabled;
      complete(role);
    }
    const picks = el('div', '', 'qp-list');
    for (const person of suggestions) {
      const pick = button(person.DRI_Name || person.Email_or_Contact, () => add(person, active),
        'qp-chip' + (isRelevant(person) ? ' relevant' : '') + (selected.has(person.DRI_ID) ? ' picked' : ''));
      pick.disabled = disabled || selected.get(person.DRI_ID) === active;
      picks.append(pick);
    }
    quick.replaceChildren(el('span', '快捷加入' + (active === 'to' ? '主送' : '抄送'), 'qp-label'), picks);
    counts.textContent = summary() + (showReply ? ' · 支持全部回复' : '');
  }
  draw();
  return { envelope, quick, counts, ids, summary,
    hasEdited: () => edited,
    clearRecipients(){
      if(disabled)return;
      edited=true;
      selected.clear();
      for(const row of Object.values(rows)){
        row.input.value='';
        row.index=0;
      }
      active='to';
      draw();
      onChange?.();
      rows.to.input.focus();
    },
    prefill(rule, markEdited = false) {
      if (disabled) return 0;
      if (markEdited) edited = true;
      selected.clear();
      let missing = 0;
      const seen = new Set();
      for (const [role, ids] of [['to', rule?.toIds], ['cc', rule?.ccIds]]) {
        for (const id of ids || []) {
          const email = byId.get(id)?.Email_or_Contact.trim().toLowerCase();
          if (email && !seen.has(email)) {
            seen.add(email);
            selected.set(id, role);
          } else missing++;
        }
      }
      draw();
      if (markEdited) onChange?.();
      return missing;
    },
    setDisabled(value) { disabled = value; draw(); },
    remember() {
      try { localStorage.setItem(recentKey, JSON.stringify([...new Set([...ids('to'), ...ids('cc'), ...recent])].slice(0, QUICK_PICK_LIMIT))); } catch {}
    }
  };
}
