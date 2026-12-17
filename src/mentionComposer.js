import {mailGrid} from './gridCodec.js';
import { button, el } from './ui.js';

const QUICK_PICK_LIMIT = 20;

export function mentionEmailHtml(subject, fact, message, url) {
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const prose = value => escape(value).replace(/\r?\n/g, '<br>');
  return '<div style="font:15px Arial,sans-serif;color:#24211d;background:#eee9e1;padding:20px">' +
    '<div style="max-width:620px;margin:auto;background:#faf7f0;border:1px solid #d8d0c4;border-radius:10px;overflow:hidden">' +
    '<div style="background:#201e1a;color:white;padding:18px;font-weight:bold">' + escape(subject) + '</div>' +
    '<div style="padding:18px"><p>请查看这条项目动态。</p>' + (message ? '<p>' + prose(message) + '</p>' : '') +
    '<div style="padding:14px;border-left:3px solid #e4b92e;background:#f1ebe0"><strong>本次动态</strong><div>' + mailGrid(fact,prose,4500) + '</div></div>' +
    '<p><a style="display:inline-block;background:#f3cf4b;color:#24211d;padding:10px 16px;border-radius:5px;text-decoration:none"' +
    (url ? ' href="' + escape(url) + '"' : '') + '>打开动态页面 ↗</a></p></div></div></div>';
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
    prefill(rule) {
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
      return missing;
    },
    setDisabled(value) { disabled = value; draw(); },
    remember() {
      try { localStorage.setItem(recentKey, JSON.stringify([...new Set([...ids('to'), ...ids('cc'), ...recent])].slice(0, QUICK_PICK_LIMIT))); } catch {}
    }
  };
}
