require('dotenv').config();
const express = require('express');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data', 'sentences.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const anthropic = process.env.ANTHROPIC_API_KEY
  ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  : null;

async function readData() {
  const raw = await fs.readFile(DATA_FILE, 'utf-8');
  return JSON.parse(raw);
}

async function writeData(data) {
  await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function requireAI(res) {
  if (!anthropic) {
    res.status(503).json({
      error: 'ANTHROPIC_API_KEY가 설정되어 있지 않습니다. .env 파일에 키를 추가한 뒤 서버를 재시작하세요.',
    });
    return false;
  }
  return true;
}

// ---------- Sentence categories & CRUD ----------

app.get('/api/data', async (req, res) => {
  try {
    const data = await readData();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sentences/:categoryId', async (req, res) => {
  try {
    const { categoryId } = req.params;
    const { template, translation, blanks, tag } = req.body;
    if (!template || !template.trim()) {
      return res.status(400).json({ error: '문장 내용을 입력하세요.' });
    }
    const data = await readData();
    const category = data.categories.find((c) => c.id === categoryId);
    if (!category) return res.status(404).json({ error: '카테고리를 찾을 수 없습니다.' });

    const sentence = {
      id: crypto.randomUUID(),
      tag: (tag || '').trim(),
      template: template.trim(),
      translation: (translation || '').trim(),
      blanks: Array.isArray(blanks) ? blanks : [],
      memorized: false,
    };
    category.sentences.push(sentence);
    await writeData(data);
    res.json(sentence);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/sentences/:categoryId/:sentenceId', async (req, res) => {
  try {
    const { categoryId, sentenceId } = req.params;
    const data = await readData();
    const category = data.categories.find((c) => c.id === categoryId);
    if (!category) return res.status(404).json({ error: '카테고리를 찾을 수 없습니다.' });
    const sentence = category.sentences.find((s) => s.id === sentenceId);
    if (!sentence) return res.status(404).json({ error: '문장을 찾을 수 없습니다.' });

    const { template, translation, blanks, memorized, tag } = req.body;
    if (template !== undefined) sentence.template = template;
    if (translation !== undefined) sentence.translation = translation;
    if (blanks !== undefined) sentence.blanks = blanks;
    if (memorized !== undefined) sentence.memorized = memorized;
    if (tag !== undefined) sentence.tag = tag;

    await writeData(data);
    res.json(sentence);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/sentences/:categoryId/:sentenceId', async (req, res) => {
  try {
    const { categoryId, sentenceId } = req.params;
    const data = await readData();
    const category = data.categories.find((c) => c.id === categoryId);
    if (!category) return res.status(404).json({ error: '카테고리를 찾을 수 없습니다.' });
    category.sentences = category.sentences.filter((s) => s.id !== sentenceId);
    await writeData(data);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- Example questions CRUD ----------

app.post('/api/examples', async (req, res) => {
  try {
    const { categoryId, question } = req.body;
    if (!categoryId || !question || !question.trim()) {
      return res.status(400).json({ error: '카테고리와 질문 내용을 입력하세요.' });
    }
    const data = await readData();
    const example = {
      id: crypto.randomUUID(),
      categoryId,
      question: question.trim(),
      modelAnswer: '',
    };
    data.examples.push(example);
    await writeData(data);
    res.json(example);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/examples/:exampleId', async (req, res) => {
  try {
    const data = await readData();
    data.examples = data.examples.filter((e) => e.id !== req.params.exampleId);
    await writeData(data);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- AI generation ----------

// 만능문장의 빈칸을 채운 다양한 응용문장을 생성
app.post('/api/generate/application', async (req, res) => {
  if (!requireAI(res)) return;
  try {
    const { template, translation, count } = req.body;
    if (!template) return res.status(400).json({ error: 'template이 필요합니다.' });

    const n = Math.min(Math.max(Number(count) || 5, 1), 10);
    const msg = await anthropic.messages.create({
      model: 'claude-sonnet-4-5',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: `너는 토익 스피킹(TOEIC Speaking) 학습을 돕는 튜터야.
아래는 학습자가 외우고 있는 "만능문장" 템플릿이야. 이 문장의 [빈칸] 부분을 서로 다른 자연스러운 내용으로 채운 응용문장을 ${n}개 만들어줘.

만능문장 템플릿: ${template}
${translation ? `한글 뜻: ${translation}` : ''}

조건:
- 실제 토익 스피킹 답변에서 쓸 법한 자연스럽고 다양한 주제로 만들 것 (직장, 학교, 여행, 쇼핑, 취미 등 다양하게)
- 문장은 문법적으로 정확한 영어로 작성
- 각 응용문장 아래에 한 줄로 간단한 한글 해석을 붙일 것
- 반드시 아래 JSON 배열 형식으로만 응답하고 다른 설명은 절대 추가하지 마:
[{"english": "...", "korean": "..."}]`,
        },
      ],
    });

    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error('AI 응답을 해석할 수 없습니다.');
    const sentences = JSON.parse(jsonMatch[0]);
    res.json({ sentences });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 예시문제에 대한 모범답안을 만능문장을 활용해 생성
app.post('/api/generate/answer', async (req, res) => {
  if (!requireAI(res)) return;
  try {
    const { question, templates } = req.body;
    if (!question) return res.status(400).json({ error: 'question이 필요합니다.' });

    const templateList = Array.isArray(templates) && templates.length
      ? templates.map((t, i) => `${i + 1}. ${t}`).join('\n')
      : '(제공된 만능문장 없음, 일반적인 토익 스피킹 답변 구조 사용)';

    const msg = await anthropic.messages.create({
      model: 'claude-sonnet-4-5',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: `너는 토익 스피킹(TOEIC Speaking) 모범답안을 작성해주는 튜터야.

문제: "${question}"

학습자가 외우고 있는 만능문장(가능하면 이 표현들을 자연스럽게 활용해줘):
${templateList}

조건:
- 30~45초 분량으로 말할 수 있는 길이의 답변 (약 5~8문장)
- 서론(의견/도입) - 이유/설명 - 마무리 구조를 갖출 것
- 위에 제시된 만능문장 표현을 최소 1개 이상 자연스럽게 녹여서 사용할 것
- 자연스럽고 실전에서 바로 쓸 수 있는 영어로 작성
- 반드시 아래 JSON 형식으로만 응답하고 다른 설명은 절대 추가하지 마:
{"english": "...", "korean": "..."}`,
        },
      ],
    });

    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('AI 응답을 해석할 수 없습니다.');
    const answer = JSON.parse(jsonMatch[0]);

    const data = await readData();
    const example = data.examples.find((e) => e.question === question);
    if (example) {
      example.modelAnswer = answer.english;
      example.modelAnswerKorean = answer.korean;
      await writeData(data);
    }

    res.json(answer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 실전 모의고사 답변 채점: 점수, 총평, 첨삭, 만능문장 활용 추천 답안
app.post('/api/grade-answer', async (req, res) => {
  if (!requireAI(res)) return;
  try {
    const { question, transcript, durationSeconds, templates } = req.body;
    if (!question || !question.trim()) return res.status(400).json({ error: 'question이 필요합니다.' });
    if (!transcript || !transcript.trim()) return res.status(400).json({ error: 'transcript가 필요합니다.' });

    const templateList = Array.isArray(templates) && templates.length
      ? templates.slice(0, 20).map((t, i) => `${i + 1}. ${t}`).join('\n')
      : '(제공된 만능문장 없음)';

    const msg = await anthropic.messages.create({
      model: 'claude-sonnet-4-5',
      max_tokens: 1536,
      messages: [
        {
          role: 'user',
          content: `너는 공인된 토익 스피킹(TOEIC Speaking) 채점관이야. 실제 시험 채점 기준(발음, 억양과 강세, 문법, 어휘, 응집성, 내용의 적합성과 완성도)을 참고해서 학습자의 답변을 평가해줘.

문제: "${question.trim()}"

학습자가 실제로 말한 답변(음성인식으로 받아적은 스크립트라 발음 자체는 알 수 없으니, 내용/문법/어휘/구성 위주로 평가):
"${transcript.trim()}"
${durationSeconds ? `답변 길이: 약 ${durationSeconds}초` : ''}

학습자가 외우고 있는 만능문장(추천 답안 작성 시 자연스럽게 최소 1개 이상 활용해줘):
${templateList}

조건:
- 0~200점 척도로 예상 점수를 매길 것 (참고: 190-200 최상위, 150-180 상위, 110-140 중상위, 70-100 중위, 그 이하 초급)
- level에는 그 점수대의 숙련도를 한글로 간단히 설명 (예: "Intermediate High 수준 (상위권)")
- summary는 2~3문장으로 총평
- goodPoints, improvementPoints는 각각 2~4개의 구체적인 항목 (문법, 어휘, 내용 구성, 논리 전개, 답변 길이 등 관점에서)
- corrected는 학습자의 답변을 자연스럽고 문법적으로 정확하게 다듬은 영어 버전 (학습자가 말한 내용의 의미는 최대한 유지)
- recommendedAnswer는 위 만능문장 표현을 활용한, 30~45초 분량으로 말할 수 있는 모범답안 (서론-이유-마무리 구조)
- 모든 한글 필드는 자연스러운 한국어로 작성
- 반드시 아래 JSON 형식으로만 응답하고 다른 설명은 절대 추가하지 마:
{"score": 150, "level": "...", "summary": "...", "goodPoints": ["...", "..."], "improvementPoints": ["...", "..."], "corrected": "...", "correctedKorean": "...", "recommendedAnswer": "...", "recommendedAnswerKorean": "..."}`,
        },
      ],
    });

    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('AI 응답을 해석할 수 없습니다.');
    const result = JSON.parse(jsonMatch[0]);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`서버 실행 중: http://localhost:${PORT}`);
  if (!anthropic) {
    console.warn('경고: ANTHROPIC_API_KEY가 설정되지 않아 AI 생성 기능은 비활성화됩니다.');
  }
});
