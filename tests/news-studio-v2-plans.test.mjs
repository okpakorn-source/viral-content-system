import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import {
  loadEnrichedKnowledgeBase,
  formatFullAngleExemplars,
  formatAllTeachersFullPosts,
  formatTeacherCatalogForAI,
  rankTeachersByFullDNA,
} from '../src/lib/services/newsStudio/enrichedLibrary.js';
import {
  isStudioDiscordEnabled,
  studioActivePlan,
  isPlan1SubUltraEnabled,
  isPlanBEnabled,
  shouldUseStudioForJob,
} from '../src/lib/services/newsStudio/switches.js';
import { planBModels, formatReadableThreeParagraphs } from '../src/lib/services/newsStudio/planBPipeline.js';
import { plan1SubUltraModels, runNewsStudioPlan1 } from '../src/lib/services/newsStudio/plan1SubUltraPipeline.js';
import { createSubUltraHub, parseAvailableGeminiSlugsFromError } from '../src/lib/services/newsStudio/subUltraCallers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('formatReadableThreeParagraphs บังคับเรียง 3 ย่อหน้าเสมอ และเว้นวรรครอบเครื่องหมายคำพูด/ตัวเลขให้อ่านง่าย', () => {
  const raw = 'จากเด็กไร้พ่อแม่“เก่ง”ทำงานร้านขนมได้20บาทต่อวัน\n\nครูแนะแนว"สมญา เพ็ชรรุ่ง"ซื้อขนมมาฝากเสมอ\n\nส่วนครูที่ปรึกษา"อรัญญา"บอกให้มาหาที่ห้องพักครู\n\nวันนี้เก่งเรียนจบและกำลังสอบบรรจุเป็นครู';
  const out = formatReadableThreeParagraphs(raw);
  const paras = out.split('\n\n');
  assert.equal(paras.length, 3);
  assert.ok(out.includes(' "เก่ง" '));
  assert.ok(out.includes('20 บาท'));
  assert.ok(out.includes(' "สมญา เพ็ชรรุ่ง" '));
});

test('loadEnrichedKnowledgeBase โหลดคลังครูครบ 254 ใบ และผูก card-essences ครบ 254/254 ใบ', () => {
  const kb = loadEnrichedKnowledgeBase({ rootDir: ROOT });
  assert.equal(kb.teachers.length, 254);
  assert.equal(kb.exemplars.length, 33);
  const withEssence = kb.teachers.filter((t) => t.cardEssence && t.cardEssence.length > 10);
  assert.equal(withEssence.length, 254);
  const withParagraphs = kb.teachers.filter((t) => t.openingParagraph && t.closingParagraph);
  assert.equal(withParagraphs.length, 254);
});

test('formatFullAngleExemplars และ formatAllTeachersFullPosts ส่งต้นแบบปกครบ 33 ใบ และโพสต์ครูเต็ม 3 ย่อหน้าครบทั้ง 254 ใบโดยไม่ตัดทอน', () => {
  const kb = loadEnrichedKnowledgeBase({ rootDir: ROOT });
  const text = formatFullAngleExemplars(kb.exemplars);
  assert.ok(text.includes('[a01]'));
  assert.ok(text.includes('[a33]'));
  assert.ok(text.includes('หน้าที่แต่ละบรรทัด:'));
  assert.ok(text.includes('ทำไมปกนี้ถึงปัง:'));

  const full254 = formatAllTeachersFullPosts(kb.teachers, { avoidIds: [kb.teachers[0].id] });
  assert.ok(full254.includes(`[${kb.teachers[0].id}] [เพิ่งใช้ล่าสุด:`));
  for (const t of kb.teachers) {
    assert.ok(full254.includes(`[${t.id}]`), `ต้องมีรหัสครู ${t.id}`);
    assert.ok(full254.includes(String(t.post).trim()), `ต้องมีเนื้อโพสต์ครูฉบับเต็มครบทุกตัวอักษรของ ${t.id}`);
    assert.ok(full254.includes(String(t.cardEssence).trim()), `ต้องมี DNA ฉบับเต็มของ ${t.id}`);
  }
});

test('rankTeachersByFullDNA คัดกรองครูตามหมวด อารมณ์ และตัดครูไว้อาลัยออกจากข่าวทั่วไป', () => {
  const kb = loadEnrichedKnowledgeBase({ rootDir: ROOT });
  const top = rankTeachersByFullDNA({
    teachers: kb.teachers,
    analysis: {
      primaryCategory: 'อบอุ่นใจ',
      secondaryCategories: ['ช่วยเหลือกัน'],
      emotionalTags: ['ชื่นชม', 'ตื้นตัน'],
      conflictTags: [],
      narrativeArchetype: 'น้ำใจคนไทย',
    },
    angles: [{ focus: 'ไม่ขายที่ดิน 18 ล้าน เก็บให้ชาวนาทำกินฟรี' }],
    rawText: 'เฟี้ยว์ฟ้าวไม่ขายที่ดิน 18 ล้าน ให้ชาวบ้านทำกินฟรี',
    topK: 30,
  });
  assert.equal(top.length, 30);
  assert.notEqual(top[0].openingType, 'tribute');
  const catalog = formatTeacherCatalogForAI(top.slice(0, 5));
  assert.ok(catalog.includes('DNA:'));
  assert.ok(catalog.includes('กลไกที่ทำให้ปัง:'));
});

test('สวิตช์และสายไฟท่อหลัก: ค่าตั้งต้นเป็น Plan 1 Turbo Sub Ultra และถอยกลับ plan_b หรือ v1 ได้ด้วย env', () => {
  assert.equal(isStudioDiscordEnabled({}), true);
  assert.equal(studioActivePlan({}), 'plan_1');
  assert.equal(isPlan1SubUltraEnabled({}), true);
  assert.equal(isPlanBEnabled({}), false);
  assert.equal(shouldUseStudioForJob({ userId: 'discord-999' }, {}), true);

  assert.equal(studioActivePlan({ NEWS_STUDIO_PLAN: 'plan_b' }), 'plan_b');
  assert.equal(isPlanBEnabled({ NEWS_STUDIO_PLAN: 'plan_b' }), true);

  assert.equal(studioActivePlan({ NEWS_STUDIO_PLAN: 'v1' }), 'v1');
  assert.equal(isPlan1SubUltraEnabled({ NEWS_STUDIO_PLAN: 'v1' }), false);

  const p1 = plan1SubUltraModels();
  assert.equal(p1.director.model, 'gpt-5.6-sol');
  assert.equal(p1.checker.model, 'gpt-5.6-sol');

  const pb = planBModels();
  assert.equal(pb.analyzer.model, 'gemini-4-hydrogen');

  const serverSrc = fs.readFileSync(new URL('../src/lib/services/newsStudio/server.js', import.meta.url), 'utf8');
  assert.ok(serverSrc.includes('isPlan1SubUltraEnabled()'));
  assert.ok(serverSrc.includes('runNewsStudioPlan1'));
  assert.ok(serverSrc.includes('isPlanBEnabled()'));
});

test('createSubUltraHub + runNewsStudioPlan1 Full-254: GPT Sub อ่านครบ 254 ใบ + ปก 33 ใบเต็ม แล้วส่งโพสต์ครูเต็มใบให้ Gemini 4 Sub เขียน 3 เวอร์ชัน', async () => {
  const kb = loadEnrichedKnowledgeBase({ rootDir: ROOT });
  const tempCodexSource = fs.mkdtempSync(path.join(os.tmpdir(), 'viralflow-test-codex-src-'));
  fs.writeFileSync(path.join(tempCodexSource, 'auth.json'), '{"token":"mock"}', 'utf8');

  try {
    const calls = [];
    let strategistInputPrompt = '';
    const writerInputs = [];
    let stratDone = false;

    const fakeHub = createSubUltraHub({
      env: { CODEX_SOURCE_HOME: tempCodexSource },
      runCommand: async (_cmd, args, opts) => {
        const isCodex = args.includes('exec');
        const mIdx = args.indexOf('--model');
        const model = isCodex ? 'codex-gpt-sub' : (mIdx !== -1 ? args[mIdx + 1] : 'unknown');
        calls.push(model);

        if (isCodex && !stratDone) {
          stratDone = true;
          strategistInputPrompt = String(opts?.input || '');
          const stratJson = JSON.stringify({
            primaryCategory: 'อบอุ่นใจ',
            emotionalTags: ['ชื่นชม'],
            coreStory: 'โฟกัส จีระกุล สวมชุดไทยไปทำบัตรประชาชนใบใหม่',
            factGuard: {
              cleanedRawText: 'โฟกัส จีระกุล เดินทางไปทำบัตรประชาชนใบใหม่โดยสวมชุดไทยห่มสไบสีเหลืองทอง แฟนคลับชมว่าน้อยหน่าสวยตลอดกาล',
              whoIsWho: 'นักแสดงสาวเจ้าของบทบาทน้อยหน่า',
              keyPeopleNames: ['โฟกัส จีระกุล'],
              exactQuotesAllowed: ['น้อยหน่าสวยตลอดกาล'],
              indirectDoNotQuote: [],
              numberFacts: [],
            },
            plans: [
              {
                angleName: 'มุมชุดไทย',
                focus: 'สวมชุดไทยทำบัตรประชาชน',
                coverLines: ['สวมชุดไทยทำบัตร', 'สวยสง่าจำแทบไม่ได้', 'ตำนานน้อยหน่า'],
                teacherP1Blueprint: 'เปิดด้วยความต่างจากการทำบัตรทั่วไป',
                teacherP2Blueprint: 'ไล่รายละเอียดชุดไทยทีละชิ้น',
                teacherP3Blueprint: 'ปิดด้วยเสียงชมแฟนคลับโยงบทน้อยหน่า',
                leadHook: 'เปิดด้วยชุดไทย',
                middleLens: 'รายละเอียดสไบทอง',
                closingHoldback: 'แฟนคลับชมน้อยหน่าสวยตลอดกาล',
                mustKeep: ['โฟกัส จีระกุล'],
                exemplarIds: ['a01'],
                teacherId: kb.teachers[5].id,
              },
              {
                angleName: 'มุมแฟนคลับแซว',
                focus: 'คำชมน้อยหน่าสวยตลอดกาล',
                coverLines: ['น้อยหน่าสวยตลอดกาล', 'ทำบัตรประชาชนลุคไทย', 'แฟนคลับแห่ชม'],
                teacherP1Blueprint: 'เปิดด้วยกระแสฮือฮาของชาวเน็ต',
                teacherP2Blueprint: 'เฉลยที่มาลุคทำบัตรประชาชน',
                teacherP3Blueprint: 'ขมวดจบด้วยภาพจำวัยเด็ก',
                leadHook: 'เปิดด้วยคำชมแฟนคลับ',
                middleLens: 'ลุคแต่งหน้าทำผม',
                closingHoldback: 'รวบผมประดับดอกไม้',
                mustKeep: ['โฟกัส จีระกุล'],
                exemplarIds: ['a02'],
                teacherId: kb.teachers[120].id,
              },
              {
                angleName: 'มุมการเปลี่ยนลุค',
                focus: 'ลุคใหม่ที่สวยขึ้นจนจำแทบไม่ได้',
                coverLines: ['จำแทบไม่ได้', 'โฟกัสลุคชุดไทย', 'ทำบัตรประชาชนใบใหม่'],
                teacherP1Blueprint: 'เปิดด้วยภาพจำบทน้อยหน่า',
                teacherP2Blueprint: 'เล่าเครื่องประดับทองคำและทับทิม',
                teacherP3Blueprint: 'ปิดด้วยความสวยตลอดกาล',
                leadHook: 'เปิดด้วยภาพลักษณ์ใหม่',
                middleLens: 'เครื่องประดับทองคำและทับทิม',
                closingHoldback: 'รอยยิ้มสดใสในวันทำบัตรใหม่',
                mustKeep: ['โฟกัส จีระกุล'],
                exemplarIds: ['a33'],
                teacherId: kb.teachers[253].id,
              },
            ],
          });
          return { code: 0, ms: 10, stdout: stratJson, stderr: 'tokens used 180,000' };
        }

        if (isCodex && stratDone) {
          const criticJson = JSON.stringify({
            reviews: [
              { version: 1, pass: true, issues: [] },
              { version: 2, pass: true, issues: [] },
              { version: 3, pass: true, issues: [] },
            ],
          });
          return { code: 0, ms: 10, stdout: criticJson, stderr: 'tokens used 4,200' };
        }

        // Gemini 4 Sub writers
        writerInputs.push(String(opts?.input || ''));
        const postDraft = [
          'สร้างความฮือฮาไม่น้อยเมื่อนักแสดงสาว "โฟกัส จีระกุล" เดินทางไปทำบัตรประชาชนใบใหม่ ด้วยลุคชุดไทยห่มสไบสีเหลืองทองสุดสง่างาม จนใครเห็นเป็นต้องสะดุดตาตั้งแต่แรกมอง',
          'ความพิเศษของลุคนี้คือการจับคู่สไบปักลวดลายประณีตเข้ากับผ้านุ่งสีเขียวอมฟ้า พร้อมเครื่องประดับทองคำและทับทิมที่ขับผิวให้ดูผ่องใส รับกับการรวบผมหางม้าประดับดอกไม้เล็กๆ ที่ดูเรียบร้อยและอ่อนหวานในเวลาเดียวกัน',
          'ทันทีที่ภาพนี้ถูกเผยแพร่ออกไป แฟนคลับจำนวนมากต่างเข้ามากดไลก์และชื่นชมเป็นเสียงเดียวกันว่าสวยขึ้นมากจนแทบจำไม่ได้ พร้อมย้อนรำลึกถึงภาพจำในวัยเด็กว่า "น้อยหน่าสวยตลอดกาล" อย่างแท้จริง',
        ].join('\n\n');
        const streamLine = JSON.stringify({
          event: 'result',
          result: { status: 'SUCCESS', response: postDraft, usage: { input_tokens: 100, output_tokens: 50 } },
        });
        return { code: 0, ms: 10, stdout: streamLine + '\n', stderr: '' };
      },
    });

    const out = await runNewsStudioPlan1({
      rawText: 'โฟกัส จีระกุล เดินทางไปทำบัตรประชาชนใบใหม่ โดยสวมชุดไทยห่มสไบสีเหลืองทองปักลวดลาย จับคู่กับผ้านุ่งสีเขียวอมฟ้า เครื่องประดับทองคำและทับทิม แฟนคลับชมว่าน้อยหน่าสวยตลอดกาล',
      rootDir: ROOT,
      hub: fakeHub,
    });

    assert.equal(out.ok, true);
    assert.equal(out.plan, 'plan_1_sub_ultra');
    assert.equal(out.versions.length, 3);
    assert.ok(out.versions.every((v) => v.content.split('\n\n').length === 3));

    // ยืนยัน 100%: GPT Sub Strategist เห็นทั้งครูใบแรก (#1) ใบกลาง (#121) และใบสุดท้าย (#254) พร้อมปกใบแรก [a01] ถึงใบสุดท้าย [a33]!
    assert.ok(strategistInputPrompt.includes(`[${kb.teachers[0].id}]`), 'ต้องเห็นครูใบแรกสุด');
    assert.ok(strategistInputPrompt.includes(`[${kb.teachers[253].id}]`), 'ต้องเห็นครูใบที่ 254 (ไม่โดนตัดท้าย!)');
    assert.ok(strategistInputPrompt.includes(String(kb.teachers[253].closingParagraph).trim()), 'ต้องเห็นถึงย่อหน้าสุดท้ายของครูใบที่ 254 ครบทุกตัวอักษร!');
    assert.ok(strategistInputPrompt.includes('[a01]') && strategistInputPrompt.includes('[a33]'), 'ต้องเห็นปกครบทั้ง 33 ใบ');

    // ยืนยันว่า Gemini 4 Sub นักเขียนได้รับทั้ง 3 ย่อหน้าของครูใบที่ถูกเลือก (แม้จะเป็นใบที่ #254 ท้ายสุดของคลัง) + โครง 3 ย่อหน้าจริง
    assert.equal(out.versions[2].teacher.id, kb.teachers[253].id);
    assert.ok(writerInputs.some((inp) => inp.includes('โครงย่อหน้า 3 ของครู: ปิดด้วยความสวยตลอดกาล')));
  } finally {
    fs.rmSync(tempCodexSource, { recursive: true, force: true });
  }
});

test('parseAvailableGeminiSlugsFromError + Dead-Model Memory สกัดรุ่นใหม่จาก agy CLI อัตโนมัติเมื่อมีการถอดชื่อโมเดล', async () => {
  const errSample = [
    'invalid model selection (--model "gemini-4-argon-low"): model gemini-4-argon-low is not recognized',
    'Available models:',
    '  Gemini 4 Neon (High)',
    '  Gemini 4 Carbon (Medium)',
    '  Gemini 4 Hydrogen (Low)',
  ].join('\n');
  const slugs = parseAvailableGeminiSlugsFromError(errSample);
  assert.deepEqual(slugs, ['gemini-4-carbon-medium', 'gemini-4-hydrogen-low', 'gemini-4-neon-high']);

  const tried = [];
  const hub = createSubUltraHub({
    allowGptFallback: false,
    runCommand: async (_cmd, args) => {
      const m = args[args.indexOf('--model') + 1];
      tried.push(m);
      if (m === 'gemini-4-obsolete-low') {
        return {
          code: 1,
          ms: 5,
          stdout: JSON.stringify({ event: 'result', result: { status: 'ERROR', error: errSample } }) + '\n',
          stderr: errSample,
        };
      }
      return {
        code: 0,
        ms: 5,
        stdout: JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'สวัสดีครับ' } }) + '\n',
        stderr: '',
      };
    },
  });

  const r1 = await hub.callGeminiSub({ models: ['gemini-4-obsolete-low'], allowGptFallback: false });
  assert.equal(r1.modelUsed, 'gemini-4-carbon-medium');
  assert.equal(r1.data, 'สวัสดีครับ');

  // รอบถัดไปต้องข้ามรุ่นที่ตายแล้วทันทีโดยไม่ยิงซ้ำ
  tried.length = 0;
  const r2 = await hub.callGeminiSub({ models: ['gemini-4-obsolete-low', 'gemini-4-hydrogen-low'], allowGptFallback: false });
  assert.deepEqual(tried, ['gemini-4-hydrogen-low']);
  assert.equal(r2.modelUsed, 'gemini-4-hydrogen-low');
});
