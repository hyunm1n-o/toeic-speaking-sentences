// ===== State =====
let appData = { categories: [], examples: [] };
let currentCategoryId = null;
let editingSentence = null; // { categoryId, sentenceId } or null when adding
let currentApplicationTemplate = null; // { template, translation, categoryId }
let practiceTarget = null; // { en, ko }
let recognizer = null;
let isRecording = false;

// ===== Helpers =====
const $ = (sel) => document.querySelector(sel);
const $all = (sel) => document.querySelectorAll(sel);

function toast(msg, isError = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.style.background = isError ? '#dc2626' : '#1e293b';
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 2600);
}

function renderBlanks(template) {
  return template.replace(/\[([^\]]+)\]/g, '<span class="blank-tag">[$1]</span>');
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data;
}

// ===== Data loading =====
async function loadData() {
  appData = await api('/api/data');
  if (!currentCategoryId && appData.categories.length) {
    currentCategoryId = appData.categories[0].id;
  }
  renderCategoryList();
  renderSentenceList();
  renderExampleList();
  renderExampleCategoryOptions();
  renderGradingCategoryOptions();
}

// ===== Tabs =====
$all('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    $all('.tab-btn').forEach((b) => b.classList.remove('active'));
    $all('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    $(`#tab-${btn.dataset.tab}`).classList.add('active');
  });
});

// ===== Category list =====
function renderCategoryList() {
  const ul = $('#category-list');
  ul.innerHTML = '';
  appData.categories.forEach((cat) => {
    const li = document.createElement('li');
    li.className = 'category-item' + (cat.id === currentCategoryId ? ' active' : '');
    const memorized = cat.sentences.filter((s) => s.memorized).length;
    li.innerHTML = `<span>${cat.name}</span><span class="category-count">${memorized}/${cat.sentences.length}</span>`;
    li.addEventListener('click', () => {
      currentCategoryId = cat.id;
      renderCategoryList();
      renderSentenceList();
    });
    ul.appendChild(li);
  });
}

function renderExampleCategoryOptions() {
  const sel = $('#input-example-category');
  sel.innerHTML = appData.categories
    .map((c) => `<option value="${c.id}">${c.name}</option>`)
    .join('');
}

// ===== Sentence list =====
function renderSentenceList() {
  const cat = appData.categories.find((c) => c.id === currentCategoryId);
  const container = $('#sentence-list');
  container.innerHTML = '';
  $('#current-category-name').textContent = cat ? cat.name : '전체';
  $('#current-category-desc').textContent = cat ? cat.description || '' : '';

  const notesEl = $('#current-category-notes');
  if (notesEl) notesEl.remove();
  if (cat && cat.notes) {
    const notesBox = document.createElement('p');
    notesBox.id = 'current-category-notes';
    notesBox.className = 'category-notes';
    notesBox.textContent = cat.notes;
    $('#current-category-desc').insertAdjacentElement('afterend', notesBox);
  }

  if (!cat || cat.sentences.length === 0) {
    container.innerHTML = '<div class="empty-state">아직 문장이 없어요. "+ 문장 추가"로 첫 만능문장을 등록해보세요.</div>';
    return;
  }

  cat.sentences.forEach((s) => {
    const card = document.createElement('div');
    card.className = 'sentence-card' + (s.memorized ? ' memorized' : '');
    card.innerHTML = `
      ${s.tag ? `<span class="tag-badge">${s.tag}</span>` : ''}
      <p class="sentence-en">${renderBlanks(s.template)}</p>
      <p class="sentence-ko">${s.translation || ''}</p>
      <div class="card-actions">
        <button class="chip ${s.memorized ? 'on' : ''}" data-action="toggle-memorized">${s.memorized ? '✓ 암기완료' : '암기 표시'}</button>
        <button class="chip" data-action="practice">🎤 말하기 연습</button>
        <button class="chip" data-action="application">✨ 응용문장</button>
        <span class="spacer"></span>
        <button class="btn-icon" data-action="edit" title="수정">✏️</button>
        <button class="btn-icon" data-action="delete" title="삭제">🗑️</button>
      </div>
    `;
    card.querySelector('[data-action="toggle-memorized"]').addEventListener('click', () => toggleMemorized(cat.id, s));
    card.querySelector('[data-action="practice"]').addEventListener('click', () => openPractice(s.template, s.translation));
    card.querySelector('[data-action="application"]').addEventListener('click', () => openApplicationModal(cat.id, s));
    card.querySelector('[data-action="edit"]').addEventListener('click', () => openSentenceModal(cat.id, s));
    card.querySelector('[data-action="delete"]').addEventListener('click', () => deleteSentence(cat.id, s.id));
    container.appendChild(card);
  });
}

async function toggleMemorized(categoryId, sentence) {
  try {
    const updated = await api(`/api/sentences/${categoryId}/${sentence.id}`, {
      method: 'PUT',
      body: JSON.stringify({ memorized: !sentence.memorized }),
    });
    sentence.memorized = updated.memorized;
    renderCategoryList();
    renderSentenceList();
  } catch (err) {
    toast(err.message, true);
  }
}

async function deleteSentence(categoryId, sentenceId) {
  if (!confirm('이 문장을 삭제할까요?')) return;
  try {
    await api(`/api/sentences/${categoryId}/${sentenceId}`, { method: 'DELETE' });
    await loadData();
    toast('삭제했습니다.');
  } catch (err) {
    toast(err.message, true);
  }
}

// ===== Sentence add/edit modal =====
function openSentenceModal(categoryId, sentence = null) {
  editingSentence = sentence ? { categoryId, sentenceId: sentence.id } : { categoryId, sentenceId: null };
  $('#sentence-modal-title').textContent = sentence ? '문장 수정' : '문장 추가';
  $('#input-template').value = sentence ? sentence.template : '';
  $('#input-translation').value = sentence ? sentence.translation : '';
  $('#input-tag').value = sentence ? sentence.tag || '' : '';
  $('#modal-sentence').classList.remove('hidden');
}

$('#btn-add-sentence').addEventListener('click', () => {
  if (!currentCategoryId) {
    toast('카테고리를 먼저 선택하세요.', true);
    return;
  }
  openSentenceModal(currentCategoryId);
});

$('#btn-cancel-sentence').addEventListener('click', () => $('#modal-sentence').classList.add('hidden'));

$('#btn-save-sentence').addEventListener('click', async () => {
  const template = $('#input-template').value.trim();
  const translation = $('#input-translation').value.trim();
  const tag = $('#input-tag').value.trim();
  if (!template) {
    toast('영어 문장을 입력하세요.', true);
    return;
  }
  const blanks = [...template.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
  try {
    if (editingSentence.sentenceId) {
      await api(`/api/sentences/${editingSentence.categoryId}/${editingSentence.sentenceId}`, {
        method: 'PUT',
        body: JSON.stringify({ template, translation, blanks, tag }),
      });
    } else {
      await api(`/api/sentences/${editingSentence.categoryId}`, {
        method: 'POST',
        body: JSON.stringify({ template, translation, blanks, tag }),
      });
    }
    $('#modal-sentence').classList.add('hidden');
    await loadData();
    toast('저장했습니다.');
  } catch (err) {
    toast(err.message, true);
  }
});

// ===== Example questions =====
function renderExampleList() {
  const container = $('#example-list');
  container.innerHTML = '';
  if (!appData.examples.length) {
    container.innerHTML = '<div class="empty-state">아직 예시문제가 없어요. "+ 예시문제 추가"로 등록해보세요.</div>';
    return;
  }
  appData.examples.forEach((ex) => {
    const cat = appData.categories.find((c) => c.id === ex.categoryId);
    const card = document.createElement('div');
    card.className = 'example-card';
    card.innerHTML = `
      <span class="category-tag">${cat ? cat.name : '기타'}</span>
      <p class="example-question">${ex.question}</p>
      ${ex.modelAnswer ? `
        <div class="answer-box">
          <div class="en">${ex.modelAnswer}</div>
          <div class="ko">${ex.modelAnswerKorean || ''}</div>
        </div>
      ` : ''}
      <div class="card-actions">
        <button class="chip" data-action="gen-answer">${ex.modelAnswer ? '🔁 답변 다시 생성' : '✨ AI 모범답안 생성'}</button>
        ${ex.modelAnswer ? '<button class="chip" data-action="practice-answer">🎤 답변 말하기 연습</button>' : ''}
        <span class="spacer"></span>
        <button class="btn-icon" data-action="delete-example" title="삭제">🗑️</button>
      </div>
    `;
    card.querySelector('[data-action="gen-answer"]').addEventListener('click', () => generateAnswer(ex, card));
    if (ex.modelAnswer) {
      card.querySelector('[data-action="practice-answer"]').addEventListener('click', () =>
        openPractice(ex.modelAnswer, ex.modelAnswerKorean || '')
      );
    }
    card.querySelector('[data-action="delete-example"]').addEventListener('click', () => deleteExample(ex.id));
    container.appendChild(card);
  });
}

async function deleteExample(id) {
  if (!confirm('이 예시문제를 삭제할까요?')) return;
  try {
    await api(`/api/examples/${id}`, { method: 'DELETE' });
    await loadData();
  } catch (err) {
    toast(err.message, true);
  }
}

async function generateAnswer(example, cardEl) {
  const btn = cardEl.querySelector('[data-action="gen-answer"]');
  btn.disabled = true;
  btn.textContent = '생성 중...';
  try {
    const cat = appData.categories.find((c) => c.id === example.categoryId);
    const templates = cat ? cat.sentences.map((s) => s.template) : [];
    const answer = await api('/api/generate/answer', {
      method: 'POST',
      body: JSON.stringify({ question: example.question, templates }),
    });
    example.modelAnswer = answer.english;
    example.modelAnswerKorean = answer.korean;
    renderExampleList();
    toast('모범답안을 생성했습니다.');
  } catch (err) {
    toast(err.message, true);
    btn.disabled = false;
    btn.textContent = example.modelAnswer ? '🔁 답변 다시 생성' : '✨ AI 모범답안 생성';
  }
}

$('#btn-add-example').addEventListener('click', () => {
  $('#input-example-question').value = '';
  renderExampleCategoryOptions();
  $('#modal-example').classList.remove('hidden');
});

$('#btn-cancel-example').addEventListener('click', () => $('#modal-example').classList.add('hidden'));

$('#btn-save-example').addEventListener('click', async () => {
  const categoryId = $('#input-example-category').value;
  const question = $('#input-example-question').value.trim();
  if (!question) {
    toast('문제 내용을 입력하세요.', true);
    return;
  }
  try {
    await api('/api/examples', { method: 'POST', body: JSON.stringify({ categoryId, question }) });
    $('#modal-example').classList.add('hidden');
    await loadData();
    toast('예시문제를 추가했습니다.');
  } catch (err) {
    toast(err.message, true);
  }
});

// ===== Application (응용문장) generation =====
function openApplicationModal(categoryId, sentence) {
  currentApplicationTemplate = { categoryId, template: sentence.template, translation: sentence.translation };
  $('#modal-application').classList.remove('hidden');
  $('#application-list').innerHTML = '';
  runApplicationGeneration();
}

async function runApplicationGeneration() {
  const statusEl = $('#application-status');
  const listEl = $('#application-list');
  statusEl.className = 'status-msg';
  statusEl.textContent = '응용문장을 만드는 중입니다...';
  listEl.innerHTML = '';
  try {
    const { sentences } = await api('/api/generate/application', {
      method: 'POST',
      body: JSON.stringify({
        template: currentApplicationTemplate.template,
        translation: currentApplicationTemplate.translation,
        count: 5,
      }),
    });
    statusEl.textContent = `${sentences.length}개의 응용문장을 만들었어요.`;
    sentences.forEach((s) => {
      const item = document.createElement('div');
      item.className = 'app-sentence-item';
      item.innerHTML = `
        <div class="text">
          <p class="en">${s.english}</p>
          <p class="ko">${s.korean || ''}</p>
        </div>
        <div class="card-actions" style="flex-direction:column; align-items:stretch;">
          <button class="chip" data-action="practice">🎤 연습</button>
          <button class="chip" data-action="save">＋ 저장</button>
        </div>
      `;
      item.querySelector('[data-action="practice"]').addEventListener('click', () => openPractice(s.english, s.korean));
      item.querySelector('[data-action="save"]').addEventListener('click', async (e) => {
        try {
          await api(`/api/sentences/${currentApplicationTemplate.categoryId}`, {
            method: 'POST',
            body: JSON.stringify({ template: s.english, translation: s.korean, blanks: [] }),
          });
          e.target.textContent = '저장됨 ✓';
          e.target.disabled = true;
          await loadData();
        } catch (err) {
          toast(err.message, true);
        }
      });
      listEl.appendChild(item);
    });
  } catch (err) {
    statusEl.classList.add('error');
    statusEl.textContent = err.message;
  }
}

$('#btn-close-application').addEventListener('click', () => $('#modal-application').classList.add('hidden'));
$('#btn-regen-application').addEventListener('click', runApplicationGeneration);

// ===== Practice modal (voice recognition) =====
function openPractice(english, korean) {
  practiceTarget = { en: english.replace(/\[([^\]]+)\]/g, '$1'), ko: korean || '' };
  $('#practice-target-en').textContent = practiceTarget.en;
  $('#practice-target-ko').textContent = practiceTarget.ko;
  $('#practice-transcript').textContent = '아직 녹음하지 않았습니다.';
  $('#practice-score').classList.add('hidden');
  $('#practice-diff').innerHTML = '';
  $('#record-status').textContent = '';
  $('#modal-practice').classList.remove('hidden');
}

$('#btn-close-practice').addEventListener('click', () => {
  stopRecording();
  $('#modal-practice').classList.add('hidden');
});

$('#btn-tts').addEventListener('click', () => {
  if (!practiceTarget) return;
  if (!('speechSynthesis' in window)) {
    toast('이 브라우저는 음성 합성을 지원하지 않습니다.', true);
    return;
  }
  const utter = new SpeechSynthesisUtterance(practiceTarget.en);
  utter.lang = 'en-US';
  utter.rate = 0.95;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utter);
});

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

// Generic factory so practice/quiz/grading modes can share one speech-recognition setup.
// maxAlternatives > 1 lets callers re-score against alternate guesses when the top
// recognition result is wrong (see bestAlternative below) — helps with misrecognition.
function createSpeechRecognizer({ continuous = false, maxAlternatives = 1, onStart, onInterim, onError, onEnd } = {}) {
  const rec = new SpeechRecognition();
  rec.lang = 'en-US';
  rec.interimResults = true;
  rec.continuous = continuous;
  rec.maxAlternatives = maxAlternatives;

  let finalTranscript = '';
  let finalChunks = []; // array of alternative-text arrays, one per finalized speech segment

  rec.onstart = () => {
    finalTranscript = '';
    finalChunks = [];
    onStart && onStart();
  };

  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalTranscript += transcript + ' ';
        const alts = [];
        for (let k = 0; k < event.results[i].length; k++) alts.push(event.results[i][k].transcript);
        finalChunks.push(alts);
      } else {
        interim += transcript;
      }
    }
    onInterim && onInterim((finalTranscript + interim).trim());
  };

  rec.onerror = (event) => onError && onError(event.error);
  rec.onend = () => onEnd && onEnd(finalTranscript.trim(), finalChunks);

  return rec;
}

// Given the alternative guesses per speech segment, try swapping in each alternative
// (one segment at a time) and keep whichever full transcript scores closest to target.
function bestAlternative(target, finalText, finalChunks) {
  let bestText = finalText;
  let bestAccuracy = diffWords(target, finalText).accuracy;
  finalChunks.forEach((alts, idx) => {
    alts.forEach((altText) => {
      const candidate = finalChunks.map((chunk, i2) => (i2 === idx ? altText : chunk[0])).join(' ').trim();
      const accuracy = diffWords(target, candidate).accuracy;
      if (accuracy > bestAccuracy) {
        bestAccuracy = accuracy;
        bestText = candidate;
      }
    });
  });
  return bestText;
}

function stopRecording() {
  if (recognizer && isRecording) {
    recognizer.stop();
  }
}

$('#btn-record').addEventListener('click', () => {
  if (!SpeechRecognition) {
    toast('이 브라우저는 음성 인식을 지원하지 않습니다. Chrome 브라우저를 사용해주세요.', true);
    return;
  }
  if (isRecording) {
    stopRecording();
    return;
  }
  recognizer = createSpeechRecognizer({
    continuous: false,
    maxAlternatives: 5,
    onStart: () => {
      isRecording = true;
      $('#btn-record').textContent = '⏹️ 녹음 중지';
      $('#btn-record').classList.add('recording');
      $('#record-status').textContent = '듣고 있어요...';
      $('#practice-transcript').textContent = '';
      $('#practice-score').classList.add('hidden');
      $('#practice-diff').innerHTML = '';
    },
    onInterim: (text) => {
      $('#practice-transcript').textContent = text || '...';
    },
    onError: (err) => {
      $('#record-status').textContent = `오류: ${err}`;
    },
    onEnd: (finalText, finalChunks) => {
      isRecording = false;
      $('#btn-record').textContent = '🎙️ 녹음 시작';
      $('#btn-record').classList.remove('recording');
      $('#record-status').textContent = '완료';
      if (finalText) {
        const bestText = bestAlternative(practiceTarget.en, finalText, finalChunks);
        $('#practice-transcript').textContent = bestText;
        scorePractice(bestText);
      } else {
        $('#practice-transcript').textContent = '인식된 내용이 없습니다. 다시 시도해보세요.';
      }
    },
  });
  recognizer.start();
});

function normalizeWords(text) {
  return text
    .toLowerCase()
    .replace(/[.,!?;:"']/g, '')
    .split(/\s+/)
    .filter(Boolean);
}

// Word-level LCS to align spoken words against target words
function diffWords(target, spoken) {
  const t = normalizeWords(target);
  const s = normalizeWords(spoken);
  const n = t.length, m = s.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      if (t[i - 1] === s[j - 1]) dp[i][j] = dp[i - 1][j - 1] + 1;
      else dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const matchedTargetIdx = new Set();
  let i = n, j = m;
  while (i > 0 && j > 0) {
    if (t[i - 1] === s[j - 1]) {
      matchedTargetIdx.add(i - 1);
      i--; j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }
  const lcsLen = dp[n][m];
  const accuracy = n === 0 ? 0 : Math.round((lcsLen / n) * 100);
  return { targetWords: t, matchedTargetIdx, accuracy };
}

function scorePractice(spokenText) {
  const { targetWords, matchedTargetIdx, accuracy } = diffWords(practiceTarget.en, spokenText);

  $('#practice-score').classList.remove('hidden');
  $('#score-bar').style.width = accuracy + '%';
  $('#score-bar').style.background = accuracy >= 80 ? '#16a34a' : accuracy >= 50 ? '#f59e0b' : '#dc2626';
  $('#score-text').textContent = `정확도 ${accuracy}%`;

  const diffEl = $('#practice-diff');
  diffEl.innerHTML = targetWords
    .map((w, idx) => `<span class="${matchedTargetIdx.has(idx) ? 'word-ok' : 'word-bad'}">${w}</span>`)
    .join(' ');
}

// ===== Random recall quiz mode =====
let quizPool = [];
let quizQueue = [];
let quizCurrent = null; // { categoryId, categoryName, sentence }
let quizStats = { attempted: 0, correct: 0 };
let quizRecognizer = null;
let isQuizRecording = false;

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildQuizPool(scope) {
  const pool = [];
  appData.categories.forEach((cat) => {
    if (scope === 'category' && cat.id !== currentCategoryId) return;
    cat.sentences.forEach((s) => {
      if (scope === 'unmemorized' && s.memorized) return;
      pool.push({ categoryId: cat.id, categoryName: cat.name, sentence: s });
    });
  });
  return pool;
}

function nextQuizItem() {
  if (quizQueue.length === 0) {
    if (quizPool.length === 0) return null;
    quizQueue = shuffleArray(quizPool);
  }
  return quizQueue.pop();
}

function updateQuizProgress() {
  $('#quiz-progress').textContent = `${quizStats.attempted}문제 진행 · 정답 ${quizStats.correct}개`;
}

function stopQuizRecording() {
  if (quizRecognizer && isQuizRecording) quizRecognizer.stop();
}

function loadNextQuizQuestion() {
  quizCurrent = nextQuizItem();
  if (!quizCurrent) {
    toast('선택한 범위에 문장이 없어요.', true);
    $('#modal-quiz').classList.add('hidden');
    return;
  }
  $('#quiz-category-name').textContent = quizCurrent.categoryName;
  updateQuizProgress();
  $('#quiz-korean').textContent = quizCurrent.sentence.translation || '(한글 해석 없음)';
  const tagEl = $('#quiz-tag');
  if (quizCurrent.sentence.tag) {
    tagEl.textContent = quizCurrent.sentence.tag;
    tagEl.classList.remove('hidden');
  } else {
    tagEl.classList.add('hidden');
  }
  $('#quiz-transcript').textContent = '아직 녹음하지 않았습니다.';
  $('#quiz-score').classList.add('hidden');
  $('#quiz-diff').innerHTML = '';
  $('#quiz-record-status').textContent = '';
  $('#quiz-answer').classList.add('hidden');
  $('#quiz-answer-en').innerHTML = '';
}

$('#btn-random-quiz').addEventListener('click', () => {
  $('#quiz-setup').classList.remove('hidden');
  $('#quiz-play').classList.add('hidden');
  $('#modal-quiz').classList.remove('hidden');
});

$('#btn-quiz-cancel-setup').addEventListener('click', () => $('#modal-quiz').classList.add('hidden'));

$('#btn-quiz-start').addEventListener('click', () => {
  const scope = $('#quiz-scope').value;
  quizPool = buildQuizPool(scope);
  if (quizPool.length === 0) {
    toast('선택한 범위에 문장이 없어요.', true);
    return;
  }
  quizQueue = shuffleArray(quizPool);
  quizStats = { attempted: 0, correct: 0 };
  $('#quiz-setup').classList.add('hidden');
  $('#quiz-play').classList.remove('hidden');
  loadNextQuizQuestion();
});

$('#btn-quiz-reveal').addEventListener('click', () => {
  if (!quizCurrent) return;
  $('#quiz-answer-en').innerHTML = renderBlanks(quizCurrent.sentence.template);
  $('#quiz-answer').classList.remove('hidden');
});

$('#btn-quiz-mark').addEventListener('click', async () => {
  if (!quizCurrent) return;
  await toggleMemorized(quizCurrent.categoryId, quizCurrent.sentence);
  toast('암기 표시했습니다.');
});

$('#btn-quiz-next').addEventListener('click', loadNextQuizQuestion);

$('#btn-quiz-close').addEventListener('click', () => {
  stopQuizRecording();
  $('#modal-quiz').classList.add('hidden');
});

function scoreQuiz(spokenText) {
  const { targetWords, matchedTargetIdx, accuracy } = diffWords(quizCurrent.sentence.template, spokenText);

  $('#quiz-score').classList.remove('hidden');
  $('#quiz-score-bar').style.width = accuracy + '%';
  $('#quiz-score-bar').style.background = accuracy >= 80 ? '#16a34a' : accuracy >= 50 ? '#f59e0b' : '#dc2626';
  $('#quiz-score-text').textContent = `정확도 ${accuracy}%`;

  $('#quiz-diff').innerHTML = targetWords
    .map((w, idx) => `<span class="${matchedTargetIdx.has(idx) ? 'word-ok' : 'word-bad'}">${w}</span>`)
    .join(' ');

  quizStats.attempted += 1;
  if (accuracy >= 80) {
    quizStats.correct += 1;
    $('#quiz-answer-en').innerHTML = renderBlanks(quizCurrent.sentence.template);
    $('#quiz-answer').classList.remove('hidden');
  }
  updateQuizProgress();
}

$('#btn-quiz-record').addEventListener('click', () => {
  if (!SpeechRecognition) {
    toast('이 브라우저는 음성 인식을 지원하지 않습니다. Chrome 브라우저를 사용해주세요.', true);
    return;
  }
  if (isQuizRecording) {
    stopQuizRecording();
    return;
  }
  quizRecognizer = createSpeechRecognizer({
    continuous: false,
    maxAlternatives: 5,
    onStart: () => {
      isQuizRecording = true;
      $('#btn-quiz-record').textContent = '⏹️ 녹음 중지';
      $('#btn-quiz-record').classList.add('recording');
      $('#quiz-record-status').textContent = '듣고 있어요...';
      $('#quiz-transcript').textContent = '';
      // Clear the previous attempt's score/diff/answer so retrying doesn't leak the correct sentence.
      $('#quiz-score').classList.add('hidden');
      $('#quiz-diff').innerHTML = '';
      $('#quiz-answer').classList.add('hidden');
      $('#quiz-answer-en').innerHTML = '';
    },
    onInterim: (text) => {
      $('#quiz-transcript').textContent = text || '...';
    },
    onError: (err) => {
      $('#quiz-record-status').textContent = `오류: ${err}`;
    },
    onEnd: (finalText, finalChunks) => {
      isQuizRecording = false;
      $('#btn-quiz-record').textContent = '🎙️ 말하기';
      $('#btn-quiz-record').classList.remove('recording');
      $('#quiz-record-status').textContent = '완료';
      if (finalText) {
        const bestText = bestAlternative(quizCurrent.sentence.template, finalText, finalChunks);
        $('#quiz-transcript').textContent = bestText;
        scoreQuiz(bestText);
      } else {
        $('#quiz-transcript').textContent = '인식된 내용이 없습니다. 다시 시도해보세요.';
      }
    },
  });
  quizRecognizer.start();
});

// ===== Mock-exam answer grading =====
let gradingRecognizer = null;
let isGradingRecording = false;
let gradingTimerInterval = null;
let gradingSeconds = 0;

function renderGradingCategoryOptions() {
  const sel = $('#grading-category');
  sel.innerHTML =
    '<option value="">자동 (Part 3 만능문장 참고)</option>' +
    appData.categories.map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
}

function formatTimer(totalSeconds) {
  const m = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const s = String(totalSeconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function stopGradingRecording() {
  if (gradingRecognizer && isGradingRecording) gradingRecognizer.stop();
}

$('#btn-grading-record').addEventListener('click', () => {
  if (!SpeechRecognition) {
    toast('이 브라우저는 음성 인식을 지원하지 않습니다. Chrome 브라우저를 사용해주세요.', true);
    return;
  }
  if (isGradingRecording) {
    stopGradingRecording();
    return;
  }
  $('#grading-transcript').value = '';
  gradingSeconds = 0;
  $('#grading-timer').textContent = formatTimer(0);

  gradingRecognizer = createSpeechRecognizer({
    continuous: true,
    onStart: () => {
      isGradingRecording = true;
      $('#btn-grading-record').textContent = '⏹️ 녹음 중지';
      $('#btn-grading-record').classList.add('recording');
      clearInterval(gradingTimerInterval);
      gradingTimerInterval = setInterval(() => {
        gradingSeconds += 1;
        $('#grading-timer').textContent = formatTimer(gradingSeconds);
      }, 1000);
    },
    onInterim: (text) => {
      $('#grading-transcript').value = text;
    },
    onError: (err) => {
      toast(`음성 인식 오류: ${err}`, true);
    },
    onEnd: (finalText) => {
      isGradingRecording = false;
      $('#btn-grading-record').textContent = '🎙️ 답변 녹음 시작';
      $('#btn-grading-record').classList.remove('recording');
      clearInterval(gradingTimerInterval);
      if (finalText) $('#grading-transcript').value = finalText;
    },
  });
  gradingRecognizer.start();
});

$('#btn-grading-submit').addEventListener('click', async () => {
  const question = $('#grading-question').value.trim();
  const transcript = $('#grading-transcript').value.trim();
  if (!question) {
    toast('문제를 입력하세요.', true);
    return;
  }
  if (!transcript) {
    toast('답변 내용이 없어요. 녹음하거나 직접 입력하세요.', true);
    return;
  }

  const btn = $('#btn-grading-submit');
  btn.disabled = true;
  btn.textContent = '채점 중...';
  try {
    const categoryId = $('#grading-category').value;
    const refCategory = appData.categories.find((c) => c.id === (categoryId || 'part3'));
    const templates = refCategory ? refCategory.sentences.map((s) => s.template) : [];

    const result = await api('/api/grade-answer', {
      method: 'POST',
      body: JSON.stringify({ question, transcript, durationSeconds: gradingSeconds, templates }),
    });
    renderGradingResult(result);
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = '✨ AI 채점 받기';
  }
});

function renderGradingResult(r) {
  const el = $('#grading-result');
  el.classList.remove('hidden');
  el.innerHTML = `
    <div class="grading-score-card">
      <div class="grading-score-num">${r.score}<span>/200</span></div>
      <div class="grading-score-level">${r.level || ''}</div>
      <p class="grading-score-summary">${r.summary || ''}</p>
    </div>
    <div class="grading-section good">
      <h4>👍 잘한 점</h4>
      <ul>${(r.goodPoints || []).map((p) => `<li>${p}</li>`).join('')}</ul>
    </div>
    <div class="grading-section improve">
      <h4>✏️ 개선할 점</h4>
      <ul>${(r.improvementPoints || []).map((p) => `<li>${p}</li>`).join('')}</ul>
    </div>
    <div class="grading-section">
      <h4>📝 첨삭된 답변</h4>
      <div class="answer-box"><div class="en">${r.corrected || ''}</div><div class="ko">${r.correctedKorean || ''}</div></div>
    </div>
    <div class="grading-section">
      <h4>⭐ 만능문장 활용 추천 답안</h4>
      <div class="answer-box"><div class="en">${r.recommendedAnswer || ''}</div><div class="ko">${r.recommendedAnswerKorean || ''}</div></div>
      <div class="card-actions" style="margin-top:10px;">
        <button class="chip" id="btn-grading-practice-recommended">🎤 추천 답안으로 연습</button>
      </div>
    </div>
  `;
  $('#btn-grading-practice-recommended').addEventListener('click', () =>
    openPractice(r.recommendedAnswer, r.recommendedAnswerKorean)
  );
  el.scrollIntoView({ behavior: 'smooth' });
}

// ===== Init =====
loadData().catch((err) => toast(err.message, true));
