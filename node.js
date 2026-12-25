'use strict';

(async () => {
  const host = document.getElementById('node-main');
  const query = new URLSearchParams(location.search);
  const nodeId = query.get('node');

  const make = (tag, text, className) => {
    const item = document.createElement(tag);
    if (text !== undefined && text !== null) item.textContent = text;
    if (className) item.className = className;
    return item;
  };
  const anchor = (text, href, className = 'secondary') => {
    const item = make('a', text, className);
    item.href = href;
    return item;
  };
  const action = (text, handler, className = 'secondary') => {
    const item = make('button', text, className);
    item.type = 'button';
    item.addEventListener('click', handler);
    return item;
  };
  const math = item => {
    if (item && window.renderMathInElement) {
      renderMathInElement(item, {
        delimiters: [
          { left: '\\(', right: '\\)', display: false },
          { left: '\\[', right: '\\]', display: true }
        ],
        throwOnError: false,
        trust: false
      });
    }
  };
  const statusNames = ['待探索', '学习中', '已掌握'];
  const getProgress = () => {
    try {
      const value = JSON.parse(localStorage.getItem('knowledge-constellation-v1') || 'null');
      return value && typeof value === 'object' ? value : { version: 1, progress: {} };
    } catch {
      return { version: 1, progress: {} };
    }
  };
  const setProgress = (id, value) => {
    const state = getProgress();
    if (!state.progress || typeof state.progress !== 'object') state.progress = {};
    state.progress[id] = value;
    state.selected = id;
    state.version = 1;
    localStorage.setItem('knowledge-constellation-v1', JSON.stringify(state));
    return value;
  };
  const textOr = (value, fallback) => typeof value === 'string' && value.trim() ? value : fallback;

  await KSMLibrary.ready;
  KSMLibrary.apply(APP_DATA);
  const node = APP_DATA.nodes.find(item => item.id === nodeId);
  host.replaceChildren();

  if (!node) {
    host.className = 'standalone node-fallback';
    host.append(
      make('div', 'NODE NOT FOUND', 'eyebrow'),
      make('h1', '没有找到这个考点'),
      make('p', '如果这是本机资料中新增加的考点，请先在“本机资料”页面导入对应的 source-index.json。'),
      make('div', null, 'button-row')
    );
    host.lastElementChild.append(anchor('导入本机资料', 'sources.html', 'primary'), anchor('返回图谱', 'index.html'));
    document.documentElement.dataset.nodeReady = 'true';
    return;
  }

  const chapter = APP_DATA.chapters.find(item => item.id === node.chapter);
  const subjectLabel = node.subject === 'math' ? '数学二' : '传热学';
  const chapterLabel = chapter?.title || (node.subject === 'math' ? '数学二考点' : '传热学考点');
  const refs = Array.isArray(node.docRefs) ? node.docRefs : [];
  const sourceIndex = KSMLibrary.getIndex();
  const sourceFor = ref => sourceIndex?.sources?.find(item => item.id === ref.sourceId);
  const allVerified = refs.length > 0 && refs.every(ref => ref.confidence === 'verified');
  const sourceKind = refs.length ? (allVerified ? 'verified' : 'review') : 'builtin';
  const sourceText = sourceKind === 'verified' ? '原文已核对' : sourceKind === 'review' ? '定位待核' : '内置示例';
  const progress = getProgress();
  let currentStatus = Number(progress.progress?.[node.id]);
  if (!Number.isInteger(currentStatus) || currentStatus < 0 || currentStatus > 2) currentStatus = 0;
  document.title = `${node.title} · 知识星图`;

  const heading = make('section', null, 'node-heading');
  heading.append(anchor('← 返回图谱', `index.html?node=${encodeURIComponent(node.id)}`, 'node-back'));
  heading.append(make('div', `${subjectLabel} / ${chapterLabel} / ${node.title}`, 'node-breadcrumb'));
  const headingRow = make('div', null, 'node-heading-row');
  const headingCopy = make('div');
  headingCopy.append(make('div', `KNOWLEDGE NODE · ${node.id}`, 'eyebrow'), make('h1', node.title));
  const meta = make('div', null, 'node-meta');
  const level = make('span', `优先级 ${node.level}`, 'pill');
  level.title = '复习建议，不代表真实考频';
  meta.append(make('span', subjectLabel, 'pill'), make('span', node.id, 'pill'), level);
  const statusChip = make('span', statusNames[currentStatus], 'node-status-chip');
  statusChip.dataset.state = String(currentStatus);
  meta.append(statusChip);
  const sourceChip = make('span', sourceText, 'node-source-chip');
  sourceChip.dataset.source = sourceKind;
  meta.append(sourceChip);
  headingCopy.append(meta);
  headingRow.append(headingCopy);
  heading.append(headingRow);
  host.append(heading);

  const note = make('p', null, `notice node-disclaimer${node.needsReview ? ' warn' : ''}`);
  note.append(make('strong', sourceText + '。'), document.createTextNode(
    ` 优先级 ${node.level} 只是复习建议，不代表真实考频。${node.needsReview ? '公式、步骤和定位请结合原文再次核对。' : ''}`
  ));
  host.append(note);

  const sourceBar = make('section', null, 'node-source-bar');
  const sourceRow = make('div', null, 'node-source-row');
  sourceRow.append(make('span', '来源', 'node-source-label'));
  if (refs.length) {
    const firstSource = sourceFor(refs[0]);
    sourceRow.append(
      make('strong', firstSource?.title || refs[0].sourceId, 'node-source-title'),
      make('span', `PDF第 ${refs[0].page} 页`, 'node-source-page'),
      make('span', sourceText, `node-source-status${sourceKind === 'review' ? ' review' : ''}`),
      anchor('打开原PDF', `sources.html?source=${encodeURIComponent(refs[0].sourceId)}&page=${refs[0].page}#viewer`, 'secondary')
    );
  } else {
    sourceRow.append(make('strong', '当前页的内置示范内容', 'node-source-title'), make('span', sourceText, 'node-source-status builtin'), anchor('导入本机资料', 'sources.html', 'secondary'));
  }
  sourceBar.append(sourceRow);
  if (refs.length) {
    const details = document.createElement('details');
    details.className = 'node-source-detail';
    details.append(make('summary', `查看段落路径与摘录（${refs.length} 个定位）`));
    refs.forEach(ref => {
      const source = sourceFor(ref);
      const item = make('div', null, 'node-source-ref');
      item.append(
        make('div', `${source?.title || ref.sourceId} · PDF第 ${ref.page} 页 · 段落 ${ref.para} · ${ref.confidence === 'verified' ? '原文已核对' : '定位待核'}`, 'node-source-path'),
        make('div', (ref.path || []).join(' › ') || '未提供段落路径', 'node-source-path'),
        make('p', ref.excerpt || '未提供摘录。', 'node-source-excerpt')
      );
      details.append(item);
    });
    sourceBar.append(details);
  } else {
    sourceBar.append(make('p', '没有本机资料定位时，这里只显示公开站点的内置示范；导入资料后，匹配到的考点会显示原文页码。', 'node-source-empty'));
  }

  const layout = make('div', null, 'node-layout');
  const mainColumn = make('div', null, 'node-main-column');
  const aside = make('aside', null, 'node-aside');
  layout.append(mainColumn, aside);
  host.append(layout);

  const summary = make('section', null, 'node-card node-summary-card');
  const summaryHead = make('div', null, 'node-section-head');
  const summaryTitle = make('div');
  summaryTitle.append(make('div', 'FIRST LOOK', 'node-section-kicker'), make('h2', '考点速记'));
  summaryHead.append(summaryTitle, make('span', '先记结论，再做题', 'node-section-note'));
  summary.append(summaryHead, make('p', textOr(node.core, '请先查看来源定位，整理这一考点的一句话结论。'), 'node-summary-lead'));
  const quick = make('div', null, 'node-summary-grid');
  const formula = make('div', null, 'node-quick-item');
  formula.append(make('span', '关键公式'), make('div', textOr(node.formula, '当前考点没有可靠公式摘录，请以原文为准。'), 'node-math'));
  const conditions = make('div', null, 'node-quick-item');
  const conditionText = node.lesson?.conditions?.length ? node.lesson.conditions.join('\n') : textOr(node.method, '先确认定义域、适用条件和题目要求，再选择方法。');
  conditions.append(make('span', '适用条件'), make('div', conditionText, 'node-math'));
  quick.append(formula, conditions);
  summary.append(quick);
  const summaryMore = document.createElement('details');
  summaryMore.className = 'node-summary-more';
  summaryMore.append(make('summary', '展开解题方法与例子'));
  summaryMore.append(make('div', textOr(node.method, '暂无整理方法。'), 'node-math'));
  if (node.example) summaryMore.append(make('div', node.example, 'node-math'));
  summary.append(summaryMore);
  mainColumn.append(summary);

  const lesson = node.lesson || { question: '', steps: [], answer: '' };
  const lessonCard = make('section', null, 'node-card node-lesson');
  const lessonHead = make('div', null, 'node-section-head');
  const lessonTitle = make('div');
  lessonTitle.append(make('div', 'MAIN PATH', 'node-section-kicker'), make('h2', '典型题'));
  const lessonOrigin = lesson.origin || (node.origin === 'builtin' ? '内置示例 · 原创题型' : '依据本机文档整理 · 非历年题库');
  lessonHead.append(lessonTitle, make('span', lessonOrigin, 'node-section-note'));
  lessonCard.append(lessonHead);
  const question = make('div', null, 'node-question');
  question.append(make('div', '题干', 'node-question-label'), make('div', textOr(lesson.question, '当前考点暂无题干，请先核对来源。'), 'node-math'));
  lessonCard.append(question);

  const steps = (Array.isArray(lesson.steps) ? lesson.steps : []).map(step => typeof step === 'string' ? { type: 'derive', text: step } : step).filter(step => step && step.text);
  const stepsDetails = document.createElement('details');
  stepsDetails.className = 'node-steps';
  stepsDetails.append(make('summary', `展开解题步骤（${steps.length || 0} 步）`));
  if (steps.length) {
    const list = make('ol', null, 'node-step-list');
    steps.forEach(step => {
      const item = make('li', null);
      item.dataset.type = ['condition', 'derive', 'conclude'].includes(step.type) ? step.type : 'derive';
      item.append(make('span', item.dataset.type === 'condition' ? '适用条件' : item.dataset.type === 'conclude' ? '归纳结论' : '推导过程', 'node-step-label'), make('div', step.text, 'node-math'));
      list.append(item);
    });
    stepsDetails.append(list);
  } else {
    stepsDetails.append(make('p', '暂无可展开的步骤，请回到来源定位页核对。', 'node-source-empty'));
  }
  const answer = make('div', null, 'node-answer');
  answer.append(make('strong', '答案与检查'), make('div', textOr(lesson.answer, '暂无整理答案，请以原文为准。'), 'node-math'));
  stepsDetails.append(answer);
  if (lesson.check) stepsDetails.append(make('p', `自检问题：${lesson.check}`, 'node-source-empty'));
  if (lesson.conditions?.length) {
    const conditionsList = make('ul', null, 'node-condition-list');
    lesson.conditions.forEach(value => conditionsList.append(make('li', value)));
    stepsDetails.append(make('h3', '使用前检查'), conditionsList);
  }
  lessonCard.append(stepsDetails);

  const boardDetails = document.createElement('details');
  boardDetails.className = 'node-board';
  boardDetails.append(make('summary', '动态板书（无旁白，按步骤自动播放）'));
  const player = make('div', null, 'node-player');
  const phase = make('div', '', 'node-player-phase');
  const board = make('div', '', 'node-player-board');
  const playerControls = make('div', null, 'node-player-controls');
  const speed = document.createElement('select');
  speed.setAttribute('aria-label', '动态板书速度');
  [0.75, 1, 1.5, 2].forEach(value => speed.add(new Option(`${value}×`, value, value === 1, value === 1)));
  player.append(phase, board, playerControls);
  boardDetails.append(player);
  lessonCard.append(boardDetails);
  mainColumn.append(lessonCard);

  const pitfall = make('section', null, 'node-card node-pitfall');
  const pitfallHead = make('div', null, 'node-section-head');
  const pitfallTitle = make('div');
  pitfallTitle.append(make('div', 'CHECKPOINT', 'node-section-kicker'), make('h2', '易错点'));
  pitfallHead.append(pitfallTitle);
  pitfall.append(pitfallHead, make('p', textOr(node.pitfall, '暂未整理易错点，做题后把自己的错误补在错题复盘中。')));
  mainColumn.append(pitfall);
  const sourceSlot = make('div', null, 'node-source-slot');
  mainColumn.append(sourceSlot);

  if (node.builtinLesson?.question || node.builtinLesson?.steps?.length) {
    const supplement = make('section', null, 'node-card node-supplement');
    const detail = document.createElement('details');
    detail.append(make('summary', '补充练习（内置示例，与文档整理题分开）'));
    const body = make('div', null, 'node-supplement-body');
    body.append(make('div', textOr(node.builtinLesson.question, '补充题目'), 'node-math'));
    if (node.builtinLesson.steps?.length) {
      const list = make('ol', null, 'node-step-list');
      node.builtinLesson.steps.forEach(step => list.append(make('li', typeof step === 'string' ? step : step.text, 'node-math')));
      body.append(list);
    }
    if (node.builtinLesson.answer) body.append(make('div', node.builtinLesson.answer, 'node-answer node-math'));
    detail.append(body);
    supplement.append(detail);
    mainColumn.append(supplement);
  }

  const placeSourceBar = () => {
    if (window.matchMedia('(max-width: 680px)').matches) sourceSlot.append(sourceBar);
    else host.insertBefore(sourceBar, layout);
  };
  placeSourceBar();
  window.addEventListener('resize', placeSourceBar, { passive: true });

  const statusSection = make('section', null, 'node-aside-section');
  statusSection.append(make('h2', '掌握状态'));
  const statusButtons = make('div', null, 'node-progress');
  const statusLabel = make('p', `当前：${statusNames[currentStatus]}`, 'node-progress-label');
  statusNames.forEach((label, value) => {
    const item = action(label, () => {
      currentStatus = setProgress(node.id, value);
      statusLabel.textContent = `当前：${label}`;
      statusChip.textContent = label;
      statusChip.dataset.state = String(value);
      statusButtons.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', button.textContent === label ? 'true' : 'false'));
    });
    item.setAttribute('aria-pressed', value === currentStatus ? 'true' : 'false');
    statusButtons.append(item);
  });
  statusSection.append(statusButtons, statusLabel);
  aside.append(statusSection);

  const prerequisitesSection = make('section', null, 'node-aside-section');
  prerequisitesSection.append(make('h2', '建议先学'));
  prerequisitesSection.append(make('p', '图谱连线是复习建议，不会限制跨章节学习。'));
  const prerequisites = make('div', null, 'node-prerequisites');
  (node.prerequisites || []).forEach(id => {
    const item = APP_DATA.nodes.find(candidate => candidate.id === id);
    if (item) prerequisites.append(anchor(`${item.id} · ${item.title}`, `node.html?node=${encodeURIComponent(item.id)}`, ''));
  });
  if (!prerequisites.children.length) prerequisites.append(make('p', '当前节点没有前置考点。', 'node-related-empty'));
  prerequisitesSection.append(prerequisites);
  aside.append(prerequisitesSection);

  const relatedSection = make('section', null, 'node-aside-section');
  const relatedHeading = make('h2', null);
  relatedHeading.append(document.createTextNode('关联错题 '));
  const relatedCount = make('span', '', 'node-related-count');
  relatedHeading.append(relatedCount);
  const related = make('div', null, 'node-related');
  relatedSection.append(relatedHeading, related);
  aside.append(relatedSection);

  let timer = null;
  let stepIndex = 0;
  let playbackSpeed = 1;
  const paintBoard = () => {
    if (!steps.length) {
      phase.textContent = 'NO STEPS';
      board.textContent = '暂无可播放步骤，请回到来源定位页核对。';
      return;
    }
    const step = steps[stepIndex];
    phase.textContent = `STEP ${stepIndex + 1} / ${steps.length}`;
    board.textContent = step.text;
    math(board);
  };
  const stopPlayback = () => { if (timer) clearTimeout(timer); timer = null; playButton.textContent = '自动播放'; };
  const playNext = () => {
    paintBoard();
    timer = setTimeout(() => {
      if (stepIndex >= steps.length - 1) { stopPlayback(); return; }
      stepIndex += 1;
      playNext();
    }, Math.max(2600, (steps[stepIndex]?.text?.length || 20) * 75) / playbackSpeed);
  };
  const playButton = action('自动播放', () => {
    if (timer) stopPlayback();
    else { if (stepIndex >= steps.length - 1) stepIndex = 0; playNext(); playButton.textContent = '暂停播放'; }
  }, 'primary');
  playerControls.prepend(action('上一步', () => { stopPlayback(); stepIndex = Math.max(0, stepIndex - 1); paintBoard(); }), playButton, action('下一步', () => { stopPlayback(); stepIndex = Math.min(Math.max(steps.length - 1, 0), stepIndex + 1); paintBoard(); }), speed);
  speed.addEventListener('change', () => {
    playbackSpeed = Number(speed.value) || 1;
    if (timer) { stopPlayback(); playNext(); playButton.textContent = '暂停播放'; }
  });
  paintBoard();

  try {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('knowledge-study-hub', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('kv');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const request = db.transaction('kv', 'readonly').objectStore('kv').get('state');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const records = (state?.records || []).filter(record => record.node === node.id);
    relatedCount.textContent = records.length ? `${records.length} 道` : '';
    if (records.length) records.forEach(record => related.append(anchor(record.title || '未命名错题', `study.html?app=review&view=detail&id=${encodeURIComponent(record.id)}`, '')));
    else related.append(make('p', '还没有关联错题。', 'node-related-empty'));
  } catch {
    related.append(make('p', '暂时无法读取本机错题记录。', 'node-related-empty'));
  }

  document.addEventListener('visibilitychange', () => { if (document.hidden) stopPlayback(); });
  window.addEventListener('pagehide', stopPlayback);
  math(host);
  document.documentElement.dataset.nodeReady = 'true';
})();
