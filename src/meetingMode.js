import { imagePreview, imageUrls } from './attachments.js';
import { compactHistory, compactUpdate } from './compact.js';
import { attachForm, captureForm, imageEditor, updateEditor } from './forms.js';
import { isOverdue, percent, STATUS, STATUS_LABEL, today, yes } from './model.js';
import { button, el } from './ui.js';

const STORAGE_KEY = 'pm-workbench.weekly-meeting.v1';

function loadState() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      ids: Array.isArray(raw.ids) ? raw.ids.filter(Boolean) : [],
      checked: Array.isArray(raw.checked) ? raw.checked.filter(Boolean) : [],
      groupBy: raw.groupBy === 'dri' ? 'dri' : 'project',
      hideDrafts: raw.hideDrafts !== false
    };
  } catch {
    return { ids: [], checked: [], groupBy: 'project', hideDrafts: true };
  }
}

function saveState(state) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* Ignore storage quota errors. */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pm-meeting-change'));
}

function syncMeetingButtons() {
  const ids = meetingIds();
  for (const btn of document.querySelectorAll('button.record-meeting-toggle[data-meeting-task]')) {
    const picked = ids.has(btn.dataset.meetingTask);
    btn.textContent = picked ? '✓ 周会' : '+ 周会';
    btn.classList.toggle('is-picked', picked);
    btn.title = picked ? '移出本周周会清单' : '加入本周周会清单';
    btn.setAttribute('aria-pressed', String(picked));
  }
  const launch = document.querySelector('button.meeting-launch-btn');
  if (launch) {
    const validIds = launch.dataset.taskIds ? new Set(launch.dataset.taskIds.split(',').filter(Boolean)) : null;
    const count = validIds ? [...ids].filter(id => validIds.has(id)).length : ids.size;
    launch.textContent = count ? `周会投屏 (${count})` : '周会投屏';
    launch.classList.toggle('meeting-launch', count > 0);
  }
}

if (typeof window !== 'undefined') window.addEventListener('pm-meeting-change', syncMeetingButtons);

export function meetingIds() {
  return new Set(loadState().ids);
}

export function toggleMeetingTask(taskId) {
  const state = loadState();
  const idx = state.ids.indexOf(taskId);
  if (idx >= 0) {
    state.ids.splice(idx, 1);
    state.checked = state.checked.filter(id => id !== taskId);
  } else {
    state.ids.push(taskId);
  }
  saveState(state);
  return idx < 0;
}

export function importMeetingCandidates(tasks) {
  const state = loadState();
  const day = today();
  const set = new Set(state.ids);
  let added = 0;
  for (const task of tasks) {
    if (task.Status === 'Blocked' || isOverdue(task, day) || yes(task.Boss_Attention)) {
      if (!set.has(task.Task_ID)) {
        set.add(task.Task_ID);
        state.ids.push(task.Task_ID);
        added++;
      }
    }
  }
  saveState(state);
  return added;
}

export function clearMeetingTasks() {
  const state = loadState();
  state.ids = [];
  state.checked = [];
  saveState(state);
}

export function meetingToggleButton(taskId, onChange) {
  const picked = meetingIds().has(taskId);
  const btn = button(picked ? '✓ 周会' : '+ 周会', event => {
    event.stopPropagation();
    toggleMeetingTask(taskId);
    onChange?.();
  }, 'record-meeting-toggle' + (picked ? ' is-picked' : ''));
  btn.dataset.meetingTask = taskId;
  btn.title = picked ? '移出本周周会清单' : '加入本周周会清单';
  btn.setAttribute('aria-pressed', String(picked));
  return btn;
}

export function openMeetingModal(ctx, onClose) {
  let state = loadState();
  let selectedId = state.ids[0] || '';
  let composerMode = null; // null | 'add' | 'edit' | 'image' | 'attach'
  let activeUpdate = null;

  const dialog = document.createElement('dialog');
  dialog.className = 'meeting-dialog';
  dialog.setAttribute('aria-label', '周一跨部门进度核对');

  const shell = el('div', '', 'meeting-shell');
  const topbar = el('header', '', 'meeting-topbar');
  const body = el('div', '', 'meeting-body');
  const rail = el('aside', '', 'meeting-rail');
  const agendaList = el('div', '', 'meeting-agenda');
  const railFoot = el('div', '', 'meeting-rail-foot');
  const stage = el('main', '', 'meeting-stage');
  const stageInner = el('div', '', 'meeting-stage-inner');

  stage.append(stageInner);
  rail.append(agendaList, railFoot);
  body.append(rail, stage);
  shell.append(topbar, body);
  dialog.append(shell);
  document.body.append(dialog);

  const liveModel = () => ctx.current?.()?.model || ctx.model;
  const liveSnapshot = () => ctx.current?.()?.snapshot || ctx.snapshot;
  const projectCode = task => liveModel().projectById.get(task.Project_ID)?.Project_Code || '未指定项目';

  function selectedTasks() {
    const model = liveModel();
    const byId = new Map(model.tasks.map(t => [t.Task_ID, t]));
    return state.ids.map(id => byId.get(id)).filter(Boolean);
  }

  function groupedTasks() {
    const groups = new Map();
    for (const task of selectedTasks()) {
      const key = state.groupBy === 'dri' ? (task.DRI || '未指定负责人') : projectCode(task);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(task);
    }
    return groups;
  }

  function taskUpdates(task) {
    return liveModel().updates.filter(u => u.Task_ID === task.Task_ID);
  }

  function visibleUpdates(task) {
    const all = taskUpdates(task);
    return state.hideDrafts ? all.filter(u => u.Publish_Status === 'Published') : all;
  }

  function stepAgenda(delta) {
    const flat = [...groupedTasks().values()].flat();
    if (!flat.length) return;
    const idx = flat.findIndex(t => t.Task_ID === selectedId);
    const next = flat[(idx + delta + flat.length) % flat.length];
    selectedId = next.Task_ID;
    composerMode = null;
    render();
  }

  function toggleChecked(taskId) {
    const idx = state.checked.indexOf(taskId);
    if (idx >= 0) state.checked.splice(idx, 1);
    else state.checked.push(taskId);
    saveState(state);
    render();
  }

  function renderTopbar() {
    const list = selectedTasks();
    const checkedCount = list.filter(t => state.checked.includes(t.Task_ID)).length;
    const titleWrap = el('div', '', 'meeting-title');
    titleWrap.append(
      el('h2', '周一跨部门进度核对'),
      el('span', `已核对 ${checkedCount} / ${list.length}`, 'meeting-counter mono')
    );

    const controls = el('div', '', 'meeting-controls');
    const seg = el('div', '', 'meeting-seg');
    const byProj = button('按项目', () => { state.groupBy = 'project'; saveState(state); render(); }, state.groupBy === 'project' ? 'active' : '');
    const byDri = button('按 DRI', () => { state.groupBy = 'dri'; saveState(state); render(); }, state.groupBy === 'dri' ? 'active' : '');
    seg.append(byProj, byDri);

    const draftLabel = el('label', '', 'meeting-chip');
    const draftInput = el('input');
    draftInput.type = 'checkbox';
    draftInput.checked = state.hideDrafts;
    draftInput.onchange = () => { state.hideDrafts = draftInput.checked; saveState(state); renderStage(); };
    draftLabel.append(draftInput, el('span', '隐藏团队内部草稿'));

    const importBtn = button('导入阻塞/逾期/BOSS关注', () => {
      const added = importMeetingCandidates(liveModel().tasks);
      state = loadState();
      if (!selectedId && state.ids.length) selectedId = state.ids[0];
      ctx.notify?.(added ? `已导入 ${added} 条重点任务` : '没有新的候选任务');
      render();
    });

    const clearBtn = button('清空清单', () => {
      if (!state.ids.length) return;
      clearMeetingTasks();
      state = loadState();
      selectedId = '';
      composerMode = null;
      render();
    }, 'ghost');

    const closeBtn = button('返回项目记录', () => dialog.close());
    controls.append(seg, draftLabel, importBtn, clearBtn, closeBtn);
    topbar.replaceChildren(titleWrap, controls);
  }

  function renderAgenda() {
    const list = selectedTasks();
    if (list.length && !list.some(t => t.Task_ID === selectedId)) selectedId = list[0].Task_ID;
    agendaList.replaceChildren();
    if (!list.length) {
      agendaList.append(el('p', '暂无周会任务。可点右上角「导入阻塞/逾期/BOSS关注」，或返回项目记录逐条勾选。', 'meeting-empty'));
      railFoot.replaceChildren();
      return;
    }
    const day = today();
    for (const [groupName, items] of groupedTasks()) {
      agendaList.append(el('div', `${groupName} · ${items.length}`, 'meeting-group'));
      for (const task of items) {
        const isChecked = state.checked.includes(task.Task_ID);
        const item = el('div', '', 'meeting-item' + (task.Task_ID === selectedId ? ' active' : '') + (isChecked ? ' checked' : ''));
        item.onclick = () => { selectedId = task.Task_ID; composerMode = null; render(); };

        const cb = el('input', '', 'meeting-check');
        cb.type = 'checkbox';
        cb.checked = isChecked;
        cb.title = '标记本次会议已核对';
        cb.onclick = e => { e.stopPropagation(); toggleChecked(task.Task_ID); };

        const meta = el('div', '', 'meeting-item-meta');
        meta.append(el('div', task.Task_Name, 'meeting-item-name'));
        const sub = el('div', '', 'meeting-item-sub');
        if (task.DRI) sub.append(el('span', task.DRI));
        const st = el('span', STATUS_LABEL[task.Status] || task.Status, 'meeting-status' + (task.Status === 'Blocked' ? ' blocked' : task.Status === 'Done' ? ' done' : ''));
        sub.append(st, el('span', percent(task.Progress) + '%', 'mono'));
        if (isOverdue(task, day)) sub.append(el('span', '逾期', 'meeting-overdue'));
        meta.append(sub);
        item.append(cb, meta);
        agendaList.append(item);
      }
    }
    railFoot.replaceChildren(
      button('← 上一条 (↑)', () => stepAgenda(-1)),
      button('下一条 (↓) →', () => stepAgenda(1))
    );
  }

  function renderComposer(task, latest) {
    const wrap = el('section', '', 'meeting-composer');
    const titleText = {
      add: '现场追加动态',
      edit: '编辑最新动态',
      image: '编辑动态图片',
      attach: '挂接动态报告'
    }[composerMode] || '编辑动态';
    const head = el('div', '', 'meeting-composer-head');
    head.append(el('h4', titleText), button('取消', () => { composerMode = null; renderStage(); }, 'ghost'));
    wrap.append(head);

    const done = () => {
      composerMode = null;
      render();
    };
    const save = async (action, payload) => {
      if (action) await ctx.submit(action, payload);
      done();
    };

    let form;
    if (composerMode === 'add') {
      form = captureForm(ctx.current?.() || ctx, 'Update', { task, onSaved: done });
      compactUpdate(form);
    } else if (composerMode === 'image' && activeUpdate) {
      form = imageEditor('Update', activeUpdate, payload => save('editImage', payload), ctx.fetchDrawerImage);
    } else if (composerMode === 'attach' && activeUpdate) {
      form = attachForm('Update', activeUpdate.Update_ID, save, ctx.current?.() || ctx);
    } else if (latest) {
      activeUpdate = latest;
      form = updateEditor(latest, save, liveSnapshot().activity, ctx.member);
      compactHistory(form, {
        image: () => { composerMode = 'image'; activeUpdate = latest; renderStage(); },
        attach: () => { composerMode = 'attach'; activeUpdate = latest; renderStage(); }
      });
    }
    if (form) wrap.append(form);
    return wrap;
  }

  function renderStage() {
    stageInner.replaceChildren();
    const list = selectedTasks();
    const task = list.find(t => t.Task_ID === selectedId);
    if (!task) {
      const empty = el('section', '', 'meeting-card');
      empty.append(
        el('h3', '还没有选中要展示的任务'),
        el('p', '点击右上角「导入阻塞/逾期/BOSS关注」快速生成议程，或返回「项目记录」逐条勾选。', 'muted')
      );
      stageInner.append(empty);
      return;
    }

    const day = today();
    const late = isOverdue(task, day);
    const isChecked = state.checked.includes(task.Task_ID);
    const allUpdates = taskUpdates(task);
    const updates = visibleUpdates(task);
    const latest = updates[0];
    const history = updates.slice(1);
    const hiddenDraftCount = allUpdates.length - updates.length;

    // 1. Task Header Card
    const headCard = el('section', '', 'meeting-card meeting-head');
    const kicker = el('div', '', 'meeting-kicker');
    kicker.append(el('span', projectCode(task), 'meeting-proj'), el('span', task.Task_ID, 'mono muted'));
    if (late) kicker.append(el('span', '● 已逾期', 'meeting-overdue'));
    if (yes(task.Boss_Attention)) kicker.append(el('span', '★ BOSS 关注', 'meeting-boss'));
    headCard.append(kicker, el('h1', task.Task_Name, 'meeting-task-title'));

    const metrics = el('div', '', 'meeting-metrics');
    // Status inline select
    const statusBox = el('div', '', 'meeting-metric');
    statusBox.append(el('span', '状态', 'meeting-metric-label'));
    if (ctx.readOnly) {
      statusBox.append(el('strong', STATUS_LABEL[task.Status] || task.Status));
    } else {
      const sel = el('select', '', 'meeting-select');
      for (const s of STATUS) {
        const opt = el('option', STATUS_LABEL[s] || s);
        opt.value = s;
        if (s === task.Status) opt.selected = true;
        sel.append(opt);
      }
      sel.onchange = async () => {
        const nextStatus = sel.value;
        sel.disabled = true;
        try {
          await ctx.submit('updateTask', {
            Task_ID: task.Task_ID,
            Status: nextStatus,
            baseTask: { Project_ID: task.Project_ID, Status: task.Status }
          });
          render();
        } catch (err) {
          ctx.notify?.(err.message);
          sel.value = task.Status;
        } finally {
          sel.disabled = false;
        }
      };
      statusBox.append(sel);
    }

    // DRI
    const driBox = el('div', '', 'meeting-metric');
    driBox.append(el('span', '负责人', 'meeting-metric-label'), el('strong', task.DRI || '—'));

    // Progress inline slider
    const progBox = el('div', '', 'meeting-metric');
    progBox.append(el('span', '进度', 'meeting-metric-label'));
    const curProg = percent(task.Progress);
    const progVal = el('strong', curProg + '%', 'mono');
    if (ctx.readOnly) {
      progBox.append(progVal);
    } else {
      const slider = el('input', '', 'meeting-range');
      slider.type = 'range';
      slider.min = '0';
      slider.max = '100';
      slider.value = String(curProg);
      slider.oninput = () => { progVal.textContent = slider.value + '%'; };
      slider.onchange = async () => {
        const nextProg = Number(slider.value);
        if (nextProg === curProg) return;
        slider.disabled = true;
        try {
          await ctx.submit('updateTask', {
            Task_ID: task.Task_ID,
            Progress: nextProg,
            baseTask: { Project_ID: task.Project_ID, Progress: task.Progress ?? '' }
          });
          render();
        } catch (err) {
          ctx.notify?.(err.message);
          slider.value = String(curProg);
          progVal.textContent = curProg + '%';
        } finally {
          slider.disabled = false;
        }
      };
      progBox.append(slider, progVal);
    }

    // Due date
    const dueBox = el('div', '', 'meeting-metric');
    dueBox.append(el('span', '截止', 'meeting-metric-label'), el('strong', task.Due_Date || '—', 'mono' + (late ? ' meeting-overdue' : '')));

    metrics.append(statusBox, driBox, progBox, dueBox);
    headCard.append(metrics);

    // Action buttons
    const actions = el('div', '', 'meeting-actions');
    if (!ctx.readOnly) {
      actions.append(button('＋ 现场追加动态', () => { composerMode = 'add'; renderStage(); }, 'primary'));
      if (latest) actions.append(button('✎ 编辑最新动态', () => { composerMode = 'edit'; activeUpdate = latest; renderStage(); }));
    }
    actions.append(
      button(isChecked ? '✓ 已核对（取消）' : '标记本条已核对', () => toggleChecked(task.Task_ID)),
      button('移出本周周会', () => {
        toggleMeetingTask(task.Task_ID);
        state = loadState();
        composerMode = null;
        render();
      }, 'ghost')
    );
    headCard.append(actions);
    stageInner.append(headCard);

    // 2. Inline Composer (when open)
    if (composerMode && !ctx.readOnly) {
      stageInner.append(renderComposer(task, latest));
    }

    // 3. Latest Update Spotlight
    const spot = el('section', '', 'meeting-card meeting-spotlight');
    const spotHead = el('div', '', 'meeting-spot-head');
    const spotTitle = el('h3', '最新动态');
    if (latest) {
      spotTitle.append(el('span', latest.Publish_Status === 'Published' ? '已发布' : '团队内部草稿', 'meeting-pub' + (latest.Publish_Status === 'Published' ? '' : ' draft')));
    }
    spotHead.append(spotTitle, el('span', latest ? [latest.Update_Date, latest.Update_Type].filter(Boolean).join(' · ') : '暂无动态', 'mono muted'));
    spot.append(spotHead);

    if (latest) {
      const addProse = (label, text, kind = '') => {
        if (!text) return;
        const block = el('div', '', 'meeting-prose-block');
        block.append(el('div', label, 'meeting-prose-label ' + kind), el('p', text, 'meeting-prose-text'));
        spot.append(block);
      };
      addProse('客观事实 · FACT', latest.Fact);
      addProse('影响评估 · IMPACT', latest.Impact, 'impact');
      addProse('下一步行动 · NEXT STEP', latest.Next_Step, 'next');

      if (latest.Image_URL) {
        const media = el('div', '', 'meeting-media');
        for (const url of imageUrls(latest.Image_URL)) {
          media.append(imagePreview(url, latest.Image_Description || '动态图片', {
            drawer: true,
            fetchDrive: ctx.fetchDrawerImage && (() => ctx.fetchDrawerImage('Update', latest.Update_ID, url))
          }));
        }
        spot.append(media);
      }
    } else {
      spot.append(el('p', hiddenDraftCount ? `当前已隐藏 ${hiddenDraftCount} 条团队内部草稿，暂无已发布动态。` : '暂无动态记录。', 'muted'));
    }

    // Linked resources
    const links = liveModel().related ? liveModel().related('Task', task.Task_ID) : [];
    const updateLinks = latest && liveModel().related ? liveModel().related('Update', latest.Update_ID) : [];
    const allLinks = [...links, ...updateLinks];
    if (allLinks.length) {
      const resWrap = el('div', '', 'meeting-resources');
      for (const res of allLinks) {
        if (!res.Link) continue;
        const a = el('a', '📎 ' + (res.Resource_Name || res.Link), 'meeting-res-chip');
        a.href = res.Link;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        resWrap.append(a);
      }
      if (resWrap.childElementCount) spot.append(resWrap);
    }
    stageInner.append(spot);

    // 4. Collapsible History
    const histBox = el('details', '', 'meeting-history');
    const summaryText = `历史动态 (${history.length} 条)` + (hiddenDraftCount ? ` · 已自动隐藏 ${hiddenDraftCount} 条团队内部草稿` : '');
    histBox.append(el('summary', summaryText));
    if (history.length) {
      for (const item of history) {
        const row = el('div', '', 'meeting-history-item');
        row.append(
          el('div', [item.Update_Date, item.Update_Type, item.Publish_Status === 'Published' ? '已发布' : '团队内部草稿'].filter(Boolean).join(' · '), 'meeting-history-meta mono')
        );
        const addHistProse = (label, text, kind = '') => {
          if (!text) return;
          const block = el('div', '', 'meeting-prose-block');
          block.append(el('div', label, 'meeting-prose-label ' + kind), el('p', text, 'meeting-history-fact'));
          row.append(block);
        };
        addHistProse('客观事实 · FACT', item.Fact);
        addHistProse('影响评估 · IMPACT', item.Impact, 'impact');
        addHistProse('下一步行动 · NEXT STEP', item.Next_Step, 'next');
        if (item.Image_URL) {
          const media = el('div', '', 'meeting-media');
          for (const url of imageUrls(item.Image_URL)) {
            media.append(imagePreview(url, item.Image_Description || '历史动态图片', {
              drawer: true,
              fetchDrive: ctx.fetchDrawerImage && (() => ctx.fetchDrawerImage('Update', item.Update_ID, url))
            }));
          }
          row.append(media);
        }
        const itemLinks = liveModel().related ? liveModel().related('Update', item.Update_ID) : [];
        if (itemLinks.length) {
          const resWrap = el('div', '', 'meeting-resources');
          for (const res of itemLinks) {
            if (!res.Link) continue;
            const a = el('a', '📎 ' + (res.Resource_Name || res.Link), 'meeting-res-chip');
            a.href = res.Link;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            resWrap.append(a);
          }
          if (resWrap.childElementCount) row.append(resWrap);
        }
        histBox.append(row);
      }
    } else {
      histBox.append(el('p', '无更多历史动态。', 'muted'));
    }
    stageInner.append(histBox);
  }

  function render() {
    renderTopbar();
    renderAgenda();
    renderStage();
  }

  const onKeyDown = e => {
    if (composerMode) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); stepAgenda(1); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); stepAgenda(-1); }
  };
  dialog.addEventListener('keydown', onKeyDown);
  dialog.addEventListener('close', () => {
    dialog.removeEventListener('keydown', onKeyDown);
    dialog.remove();
    onClose?.();
  });

  render();
  dialog.showModal();
}
