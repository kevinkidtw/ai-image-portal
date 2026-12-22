// tests/v2-features.test.js — 改版 v2 功能測試（模型白名單、xAI、AI 範例提示詞、關鍵字詞庫）
// 只使用 Node.js 內建之 node:test、node:assert、node:vm

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { loadGasScript } = require('./load-gas.js');

const ROOT = path.resolve(__dirname, '..');
const Logic = loadGasScript('gas/Logic.gs');
const Providers = loadGasScript('gas/Providers.gs');

const GAS_ORDER = ['Logic.gs', 'Providers.gs', 'Store.gs', 'Admin.gs', 'Setup.gs', 'Code.gs'];
const GEMINI_KEY = 'AIzaTESTKEY1234567890';
const XAI_KEY = 'xai-TESTKEY1234567890';
const ADMIN_PW = 'teacher-pass-123';
const DEV_A = 'devaaaaa-1111-2222-3333-444455556666';
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function taipeiKey(d) {
  const t = new Date(d.getTime() + 8 * 3600 * 1000);
  return '' + t.getUTCFullYear() + String(t.getUTCMonth() + 1).padStart(2, '0') + String(t.getUTCDate()).padStart(2, '0');
}

function makeEnv(initialProps = {}) {
  const props = new Map(Object.entries(Object.assign({
    PROVIDER: 'gemini',
    GEMINI_API_KEY: GEMINI_KEY,
    SERVICE_OPEN: 'true',
    COOLDOWN_SEC: '0',
    LOG_SHEET_ID: 'SHEET1'
  }, initialProps)));
  const scriptProps = {
    getProperty: (k) => (props.has(k) ? props.get(k) : null),
    setProperty: (k, v) => { props.set(k, String(v)); return scriptProps; },
    setProperties: (obj) => { for (const k of Object.keys(obj)) props.set(k, String(obj[k])); return scriptProps; },
    getProperties: () => Object.fromEntries(props),
    deleteProperty: (k) => { props.delete(k); return scriptProps; }
  };

  const cache = new Map();
  const scriptCache = {
    get: (k) => (cache.has(k) ? cache.get(k) : null),
    put: (k, v) => { cache.set(k, String(v)); },
    remove: (k) => { cache.delete(k); }
  };

  const lock = {
    held: false,
    tryLock() { if (this.held) return false; this.held = true; return true; },
    waitLock() { if (this.held) throw new Error('Lock timeout'); this.held = true; },
    releaseLock() { this.held = false; },
    hasLock() { return this.held; }
  };

  const fetchCalls = [];
  let fetchHandler = () => ({
    code: 200,
    text: fs.readFileSync(path.join(__dirname, 'fixtures', 'gemini-success.json'), 'utf8')
  });
  const UrlFetchApp = {
    fetch(url, opt) {
      fetchCalls.push({ url, opt, lockHeldDuringFetch: lock.held });
      const r = fetchHandler(url, opt);
      return { getContentText: () => r.text, getResponseCode: () => r.code };
    }
  };

  const rows = [['時間', '裝置短碼', '模式', '風格', '學生描述', '結果代碼', '耗時(ms)', '供應商', '錯誤細節', '模型']];
  const sheet = {
    appendRow: (r) => { rows.push(r.slice()); return sheet; },
    getLastRow: () => rows.length,
    getLastColumn: () => Math.max(...rows.map((r) => r.length)),
    getRange: (row, col, numRows = 1, numCols = 1) => ({
      getValues: () => rows.slice(row - 1, row - 1 + numRows)
        .map((r) => Array.from({ length: numCols }, (_, i) => (r[col - 1 + i] === undefined ? '' : r[col - 1 + i])))
    }),
    setName: () => sheet,
    setFrozenRows: () => sheet
  };
  const ss = { getId: () => 'SHEET1', getSheetByName: () => sheet, getSheets: () => [sheet] };
  const SpreadsheetApp = {
    openById: (id) => { if (id !== 'SHEET1') throw new Error('Spreadsheet not found'); return ss; },
    create: () => ss
  };

  const Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (_alg, str) => Array.from(crypto.createHash('sha256').update(str, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
    formatDate: (d) => taipeiKey(d),
    base64Decode: (b64) => Array.from(Buffer.from(b64, 'base64')),
    newBlob: (bytes, mime, name) => ({ __blob: true, bytes, mime, name }),
    getUuid: () => crypto.randomUUID()
  };

  const ContentService = {
    MimeType: { JSON: 'JSON' },
    createTextOutput: (s) => ({ content: s, setMimeType() { return this; }, getContent() { return this.content; } })
  };

  const ScriptApp = {
    getProjectTriggers: () => [],
    newTrigger: () => {
      const chain = { timeBased: () => chain, atHour: () => chain, everyDays: () => chain, inTimezone: () => chain, create: () => ({}) };
      return chain;
    }
  };

  const ctx = vm.createContext({
    console: { log() {}, info() {}, warn() {}, error() {} },
    PropertiesService: { getScriptProperties: () => scriptProps },
    CacheService: { getScriptCache: () => scriptCache },
    LockService: { getScriptLock: () => lock },
    UrlFetchApp, SpreadsheetApp, Utilities, ContentService, ScriptApp
  });
  for (const f of GAS_ORDER) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'gas', f), 'utf8'), ctx, { filename: f });
  }
  ctx.setAdminPassword(ADMIN_PW);

  const parse = (out) => JSON.parse(out.getContent());
  return {
    ctx, props, cache, lock, rows, fetchCalls,
    setFetch(fn) { fetchHandler = fn; },
    get: (params) => parse(ctx.doGet({ parameter: params })),
    post: (body) => parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } })),
    count() { return parseInt(props.get('count_' + taipeiKey(new Date())) || '0', 10); }
  };
}

describe('Providers v2 單元測試（xAI 與 Gemini 文字模型）', () => {
  test('buildXAIRequest 文字模式組裝正確', () => {
    const req = Providers.buildXAIRequest(XAI_KEY, 'grok-imagine-image', {
      prompt: '一隻在草地奔跑的小狗',
      mode: 'text',
      quality: 'low'
    });
    assert.strictEqual(req.url, 'https://api.x.ai/v1/images/generations');
    assert.strictEqual(req.headers.Authorization, 'Bearer ' + XAI_KEY);
    const body = JSON.parse(req.payload);
    assert.strictEqual(body.model, 'grok-imagine-image');
    assert.strictEqual(body.response_format, 'b64_json');
    assert.strictEqual(body.quality, undefined);
  });

  test('buildXAIRequest 2.0 照片模式使用 JSON data URI 與 quality', () => {
    const req = Providers.buildXAIRequest(XAI_KEY, 'grok-imagine-image-2.0', {
      prompt: '變成水彩畫',
      mode: 'photo',
      image: TINY_PNG,
      imageMime: 'image/png',
      quality: 'medium'
    });
    assert.strictEqual(req.url, 'https://api.x.ai/v1/images/edits');
    const body = JSON.parse(req.payload);
    assert.strictEqual(body.model, 'grok-imagine-image-2.0');
    assert.strictEqual(body.quality, 'medium');
    assert.strictEqual(body.response_format, 'b64_json');
    assert.deepStrictEqual(body.image, {
      url: 'data:image/png;base64,' + TINY_PNG,
      type: 'image_url'
    });
  });

  test('buildXAIRequest 缺少金鑰或照片模式缺圖時拋出例外', () => {
    assert.throws(() => Providers.buildXAIRequest('', 'grok-imagine-image', { prompt: 'hi' }), /apiKey is required/);
    assert.throws(() => Providers.buildXAIRequest(XAI_KEY, 'grok-imagine-image', { mode: 'photo', prompt: 'hi' }), /image is required/);
  });

  test('parseXAIResponse 支援 b64_json、MIME 偵測、respect_moderation=false 與錯誤分類', () => {
    const pngRes = Providers.parseXAIResponse({ data: [{ b64_json: TINY_PNG, respect_moderation: true }] });
    assert.strictEqual(pngRes.ok, true);
    assert.strictEqual(pngRes.mime, 'image/png');

    const jpgRes = Providers.parseXAIResponse({ data: [{ b64_json: '/9j/4AAQSkZJRg==', respect_moderation: true }] });
    assert.strictEqual(jpgRes.ok, true);
    assert.strictEqual(jpgRes.mime, 'image/jpeg');

    const modFalse = Providers.parseXAIResponse({ data: [{ respect_moderation: false }] });
    assert.strictEqual(modFalse.ok, false);
    assert.strictEqual(modFalse.code, 'SAFETY_BLOCKED');

    const urlOnly = Providers.parseXAIResponse({ data: [{ url: 'https://example.com/a.png', respect_moderation: true }] });
    assert.strictEqual(urlOnly.ok, false);
    assert.strictEqual(urlOnly.code, 'PROVIDER_ERROR');

    const safetyErr = Providers.parseXAIResponse({ error: { code: 'content_policy_violation', message: 'safety blocked' } });
    assert.strictEqual(safetyErr.code, 'SAFETY_BLOCKED');
  });

  test('buildGeminiTextRequest 與 parseGeminiTextResponse 運作正確', () => {
    const req = Providers.buildGeminiTextRequest(GEMINI_KEY, 'gemini-3.5-flash-lite', { prompt: '測試指令' });
    assert.ok(req.url.includes('gemini-3.5-flash-lite:generateContent'));
    assert.strictEqual(req.headers['x-goog-api-key'], GEMINI_KEY);
    const body = JSON.parse(req.payload);
    assert.strictEqual(body.safetySettings.length, 4);

    const okRes = Providers.parseGeminiTextResponse({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '「一隻在星空下的小貓」' }] } }]
    });
    assert.strictEqual(okRes.ok, true);
    assert.strictEqual(okRes.text, '一隻在星空下的小貓');

    const safetyRes = Providers.parseGeminiTextResponse({
      candidates: [{ finishReason: 'SAFETY' }]
    });
    assert.strictEqual(safetyRes.ok, false);
    assert.strictEqual(safetyRes.code, 'SAFETY_BLOCKED');
  });
});

describe('Logic v2 單元測試（模型白名單與關鍵字擴寫驗證）', () => {
  test('getAvailableModels 僅回傳已核准且有金鑰的模型，無白名單時向後相容', () => {
    const list1 = Logic.getAvailableModels({
      provider: 'gemini',
      geminiApiKey: GEMINI_KEY,
      xaiApiKey: '',
      allowedModels: ['gemini-nano-banana-2.1', 'grok-imagine-image']
    });
    assert.deepStrictEqual(Array.from(list1, (m) => m.id), ['gemini-nano-banana-2.1']);

    const list2 = Logic.getAvailableModels({
      provider: 'gemini',
      geminiApiKey: GEMINI_KEY,
      xaiApiKey: XAI_KEY,
      allowedModels: ['gemini-3.1-flash-lite-image', 'grok-imagine-image']
    });
    assert.deepStrictEqual(Array.from(list2, (m) => m.id), ['gemini-3.1-flash-lite-image', 'grok-imagine-image']);

    const fallback = Logic.getAvailableModels({
      provider: 'gemini',
      geminiApiKey: GEMINI_KEY,
      geminiModel: 'gemini-nano-banana-2.1',
      allowedModels: []
    });
    assert.deepStrictEqual(Array.from(fallback, (m) => m.id), ['gemini-nano-banana-2.1']);
  });

  test('resolveSelectedModel 驗證白名單並選用 defaultModel', () => {
    const cfg = {
      provider: 'gemini',
      geminiApiKey: GEMINI_KEY,
      xaiApiKey: XAI_KEY,
      allowedModels: ['gemini-nano-banana-2.1', 'grok-imagine-image'],
      defaultModel: 'grok-imagine-image'
    };

    const defRes = Logic.resolveSelectedModel('', cfg);
    assert.strictEqual(defRes.valid, true);
    assert.strictEqual(defRes.model.id, 'grok-imagine-image');

    const pickRes = Logic.resolveSelectedModel('gemini-nano-banana-2.1', cfg);
    assert.strictEqual(pickRes.valid, true);
    assert.strictEqual(pickRes.model.provider, 'gemini');

    const badRes = Logic.resolveSelectedModel('gemini-3-pro-image', cfg);
    assert.strictEqual(badRes.valid, false);
    assert.strictEqual(badRes.code, 'BAD_REQUEST');
  });

  test('validateExpandPromptRequest 驗證關鍵字與年段', () => {
    assert.strictEqual(Logic.validateExpandPromptRequest({
      deviceId: DEV_A,
      keywords: ['橘色小貓', '星空圖書館'],
      level: 'upper',
      style: 'watercolor'
    }).valid, true);

    assert.strictEqual(Logic.validateExpandPromptRequest({
      deviceId: DEV_A,
      keywords: []
    }).valid, false);

    assert.strictEqual(Logic.validateExpandPromptRequest({
      deviceId: DEV_A,
      keywords: ['<script>']
    }).valid, false);

    assert.strictEqual(Logic.validateExpandPromptRequest({
      deviceId: DEV_A,
      keywords: Array(11).fill('貓')
    }).valid, false);
  });
});

describe('整合測試 v2（模型白名單、xAI 生圖、expandPrompt）', () => {
  test('status 回傳核准模型白名單與 promptHelper 狀態', () => {
    const env = makeEnv({
      XAI_API_KEY: XAI_KEY,
      ALLOWED_MODELS: JSON.stringify(['gemini-3.1-flash-lite-image', 'grok-imagine-image']),
      DEFAULT_MODEL: 'grok-imagine-image'
    });
    const r = env.get({ action: 'status', deviceId: DEV_A });
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(r.data.models.map((m) => m.id), ['gemini-3.1-flash-lite-image', 'grok-imagine-image']);
    assert.strictEqual(r.data.defaultModel, 'grok-imagine-image');
    assert.strictEqual(r.data.promptHelper.enabled, true);
  });

  test('學生指定白名單內的 xAI 模型可生圖（文字與照片），未核准模型回 BAD_REQUEST 且不扣額度', () => {
    const env = makeEnv({
      XAI_API_KEY: XAI_KEY,
      ALLOWED_MODELS: JSON.stringify(['gemini-nano-banana-2.1', 'grok-imagine-image-2.0'])
    });

    env.setFetch(() => ({ code: 200, text: JSON.stringify({ data: [{ b64_json: TINY_PNG, respect_moderation: true }] }) }));

    const rText = env.post({
      action: 'generate',
      deviceId: DEV_A,
      mode: 'text',
      style: 'pixar',
      modelId: 'grok-imagine-image-2.0',
      prompt: '一隻在花叢飛舞的蝴蝶'
    });
    assert.strictEqual(rText.ok, true);
    assert.strictEqual(rText.data.model, 'grok-imagine-image-2.0');
    assert.strictEqual(env.fetchCalls[0].url, 'https://api.x.ai/v1/images/generations');
    assert.strictEqual(env.fetchCalls[0].lockHeldDuringFetch, false);
    assert.strictEqual(env.count(), 1);

    const rPhoto = env.post({
      action: 'generate',
      deviceId: DEV_A,
      mode: 'photo',
      style: 'watercolor',
      modelId: 'grok-imagine-image-2.0',
      image: TINY_PNG,
      imageMime: 'image/png',
      prompt: '改成柔和的水彩風景'
    });
    assert.strictEqual(rPhoto.ok, true);
    assert.strictEqual(env.fetchCalls[1].url, 'https://api.x.ai/v1/images/edits');
    assert.strictEqual(env.count(), 2);

    const rUnapproved = env.post({
      action: 'generate',
      deviceId: DEV_A,
      mode: 'text',
      style: 'pixar',
      modelId: 'gemini-3-pro-image',
      prompt: '一隻可愛的小貓'
    });
    assert.strictEqual(rUnapproved.ok, false);
    assert.strictEqual(rUnapproved.code, 'BAD_REQUEST');
    assert.strictEqual(env.count(), 2);
  });

  test('xAI respect_moderation=false 回 SAFETY_BLOCKED 且不退還額度', () => {
    const env = makeEnv({
      XAI_API_KEY: XAI_KEY,
      ALLOWED_MODELS: JSON.stringify(['grok-imagine-image'])
    });
    env.setFetch(() => ({ code: 200, text: JSON.stringify({ data: [{ respect_moderation: false }] }) }));
    const r = env.post({
      action: 'generate',
      deviceId: DEV_A,
      mode: 'text',
      style: 'pixar',
      modelId: 'grok-imagine-image',
      prompt: '一隻小貓在公園玩'
    });
    assert.strictEqual(r.code, 'SAFETY_BLOCKED');
    assert.strictEqual(env.count(), 1);
  });

  test('expandPrompt 成功生成提示詞、不扣生圖額度、不計入今日生圖統計，且受黑名單與冷卻保護', () => {
    const env = makeEnv({ PROMPT_HELPER_COOLDOWN_SEC: '10' });
    env.setFetch(() => ({
      code: 200,
      text: JSON.stringify({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '一隻戴著圍巾的小狐狸在星空圖書館專心看書，柔和晨光灑在書桌上。' }] } }]
      })
    }));

    const r = env.post({
      action: 'expandPrompt',
      deviceId: DEV_A,
      keywords: ['小狐狸', '星空圖書館', '專心看書'],
      level: 'upper',
      style: 'watercolor'
    });
    assert.strictEqual(r.ok, true);
    assert.ok(r.data.prompt.includes('小狐狸'));
    assert.strictEqual(env.count(), 0, '提示詞生成不可扣除生圖額度');
    assert.strictEqual(env.fetchCalls[0].lockHeldDuringFetch, false);

    // 10 秒冷卻內再次呼叫回 COOLDOWN
    const rCool = env.post({
      action: 'expandPrompt',
      deviceId: DEV_A,
      keywords: ['海龜']
    });
    assert.strictEqual(rCool.code, 'COOLDOWN');

    // 黑名單關鍵字直接回 BLOCKED_PROMPT
    const rBlocked = env.post({
      action: 'expandPrompt',
      deviceId: DEV_A,
      keywords: ['血腥']
    });
    assert.strictEqual(rBlocked.code, 'BLOCKED_PROMPT');

    // admin.stats 不應將 prompt_helper 算進成功張數
    const stats = env.post({ action: 'admin.stats', adminPassword: ADMIN_PW });
    assert.strictEqual(stats.data.success, 0);
  });

  test('admin.login 不洩漏 XAI_API_KEY，admin.setConfig 可設定模型白名單', () => {
    const env = makeEnv({ XAI_API_KEY: XAI_KEY });
    const loginRes = env.post({ action: 'admin.login', adminPassword: ADMIN_PW });
    assert.strictEqual(loginRes.ok, true);
    assert.ok(!JSON.stringify(loginRes).includes(XAI_KEY));
    assert.strictEqual(loginRes.data.config.hasXaiKey, true);

    const setOk = env.post({
      action: 'admin.setConfig',
      adminPassword: ADMIN_PW,
      provider: 'xai',
      allowedModels: ['gemini-nano-banana-2.1', 'grok-imagine-image'],
      defaultModel: 'grok-imagine-image',
      promptHelperEnabled: true,
      promptHelperModel: 'gemini-3.5-flash-lite'
    });
    assert.strictEqual(setOk.ok, true);
    assert.deepStrictEqual(setOk.data.allowedModels, ['gemini-nano-banana-2.1', 'grok-imagine-image']);

    const setBad = env.post({
      action: 'admin.setConfig',
      adminPassword: ADMIN_PW,
      allowedModels: ['unknown-model-xyz']
    });
    assert.strictEqual(setBad.code, 'BAD_REQUEST');
  });
});

describe('前端關鍵字資料 keywords.js 檢查', () => {
  test('所有關鍵字詞卡安全、無禁用角色、無 < > 且 Mock 產生器正常', () => {
    const ctx = vm.createContext({ console });
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'site', 'assets', 'keywords.js'), 'utf8'), ctx, { filename: 'keywords.js' });
    assert.ok(Array.isArray(ctx.KEYWORDS_DATA) && ctx.KEYWORDS_DATA.length >= 4);

    const BANNED_IP = /lego|樂高|星巴克|starbucks|minecraft|麥塊|寶可夢|pokemon|pikachu|皮卡丘|迪士尼|disney|吉卜力|ghibli|漫威|marvel|鋼彈|gundam|皮克敏|pikmin|hello\s?kitty/i;
    for (const cat of ctx.KEYWORDS_DATA) {
      assert.ok(cat.label && Array.isArray(cat.items) && cat.items.length >= 5);
      for (const word of cat.items) {
        assert.ok(typeof word === 'string' && word.trim().length > 0 && word.length <= 20);
        assert.ok(!/[<>]/.test(word));
        assert.strictEqual(Logic.checkBlocked(word), false, '關鍵字被黑名單誤擋：' + word);
        assert.ok(!BANNED_IP.test(word), '關鍵字含禁用品牌角色：' + word);
      }
    }

    const mockMiddle = ctx.KeywordsUtil.buildMockPrompt(['橘色小貓', '森林樹屋'], 'middle');
    const mockUpper = ctx.KeywordsUtil.buildMockPrompt(['橘色小貓', '森林樹屋'], 'upper');
    const mockJunior = ctx.KeywordsUtil.buildMockPrompt(['橘色小貓', '森林樹屋'], 'junior');
    assert.ok(mockMiddle.includes('橘色小貓') && mockMiddle.length <= 120);
    assert.ok(mockUpper.includes('橘色小貓') && mockUpper.length <= 300);
    assert.ok(mockJunior.includes('橘色小貓') && mockJunior.length <= 600);
  });

  test('頁面架構分離：index.html 為雙欄年段教學台，quick.html 為三步驟關鍵字快速生圖頁', () => {
    const indexHtml = fs.readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8');
    const quickHtml = fs.readFileSync(path.join(ROOT, 'site', 'quick.html'), 'utf8');
    const adminHtml = fs.readFileSync(path.join(ROOT, 'site', 'admin.html'), 'utf8');
    const quickJsPath = path.join(ROOT, 'site', 'assets', 'quick.js');

    assert.ok(indexHtml.includes('studio-split'), 'index.html 應採用雙欄工作台');
    assert.ok(!indexHtml.includes('keywordHelperCard'), 'index.html 不應包含關鍵字 AI 提示詞產生器');
    assert.ok(!indexHtml.includes('keywords.js'), 'index.html 不應載入 keywords.js');

    assert.ok(fs.existsSync(quickJsPath), '應存在 site/assets/quick.js');
    assert.ok(quickHtml.includes('stepper-container'), 'quick.html 應採用三步驟精靈容器');
    assert.ok(quickHtml.includes('stepPanel1') && quickHtml.includes('stepPanel2') && quickHtml.includes('stepPanel3'), 'quick.html 應包含三個步驟面板');
    assert.ok(quickHtml.includes('keywords.js'), 'quick.html 應載入 keywords.js');
    assert.ok(adminHtml.includes('urlQuick'), 'admin.html 應提供快速生圖頁連結');
  });
});

describe('2026-12-02 Gemini 模型升級驗證（Nano Banana 2.1）', () => {
  test('buildGeminiRequest 的 generationConfig 為 IMAGE、1K 且固定 1:1（文字與照片模式皆同）', () => {
    const req = Providers.buildGeminiRequest(GEMINI_KEY, 'gemini-nano-banana-2.1', {
      prompt: '一隻在草地奔跑的小貓',
      mode: 'text'
    });
    const body = JSON.parse(req.payload);
    assert.deepStrictEqual(
      JSON.parse(JSON.stringify(body.generationConfig)),
      { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '1:1', imageSize: '1K' } }
    );
    const photoReq = Providers.buildGeminiRequest(GEMINI_KEY, 'gemini-nano-banana-2.1', {
      prompt: '變成動畫角色', mode: 'photo', image: 'AAAA', imageMime: 'image/jpeg'
    });
    assert.strictEqual(JSON.parse(photoReq.payload).generationConfig.imageConfig.aspectRatio, '1:1');
  });

  test('MODEL_CATALOG 包含 gemini-nano-banana-2.1 且保留淘汰中的 gemini-3.1-flash-image', () => {
    const catalog = Array.from(Logic.MODEL_CATALOG);
    const nb21 = catalog.find((m) => m.id === 'gemini-nano-banana-2.1');
    assert.ok(nb21, '應包含 gemini-nano-banana-2.1');
    assert.ok(nb21.label.includes('Nano Banana 2.1'));

    const legacy = catalog.find((m) => m.id === 'gemini-3.1-flash-image');
    assert.ok(legacy, '應保留 gemini-3.1-flash-image');
    assert.ok(legacy.label.includes('淘汰'));
  });

  test('Store 預設 geminiModel 與 promptHelperModel 正確', () => {
    const StoreModule = loadGasScript('gas/Store.gs');
    const cfg = StoreModule.Store.getConfig({});
    assert.strictEqual(cfg.geminiModel, 'gemini-nano-banana-3');
    assert.strictEqual(cfg.promptHelperModel, 'gemini-3.5-flash-lite');
  });

  test('parseGeminiResponse 對只含 inlineData（無 text part）的回應回傳 ok: true', () => {
    const res = Providers.parseGeminiResponse({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            role: 'model',
            parts: [
              {
                inlineData: {
                  mimeType: 'image/png',
                  data: TINY_PNG
                }
              }
            ]
          }
        }
      ]
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.image, TINY_PNG);
    assert.strictEqual(res.mime, 'image/png');
  });
});

describe('通行碼後選工具：老師分別開放「生圖小幫手」與「快速生圖室」', () => {
  const geminiImage = () => ({
    code: 200,
    text: JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData: { mimeType: 'image/png', data: TINY_PNG } }] } }] })
  });
  const genBody = (entry) => {
    const b = { action: 'generate', deviceId: DEV_A, mode: 'text', style: 'pixar', prompt: '一隻在花叢飛舞的蝴蝶' };
    if (entry !== undefined) b.entry = entry;
    return b;
  };

  test('預設兩個入口都開放（相容舊設定），status 回傳 entries', () => {
    const env = makeEnv();
    const r = env.get({ action: 'status', deviceId: DEV_A });
    assert.deepStrictEqual(r.data.entries, { helper: true, quick: true });
    assert.strictEqual(Logic.isEntryOpen({}, 'quick'), true);
    assert.strictEqual(Logic.isEntryOpen({ quickOpen: false }, 'quick'), false);
    assert.strictEqual(Logic.isEntryOpen({ quickOpen: false }, undefined), true, '未帶 entry 視為生圖小幫手');
    assert.strictEqual(Logic.isEntryOpen({ helperOpen: false }, 'xyz'), false, '不認得的 entry 視為生圖小幫手');
    assert.strictEqual(Logic.isEntryOpen(null, 'quick'), false);
  });

  test('快速生圖室關閉：quick 生圖與 AI 範例提示詞都回 ENTRY_CLOSED 且不扣額度；小幫手照常可用', () => {
    const env = makeEnv({ QUICK_OPEN: 'false' });
    env.setFetch(geminiImage);
    assert.deepStrictEqual(env.get({ action: 'status', deviceId: DEV_A }).data.entries, { helper: true, quick: false });

    const q = env.post(genBody('quick'));
    assert.strictEqual(q.ok, false);
    assert.strictEqual(q.code, 'ENTRY_CLOSED');
    assert.strictEqual(q.message, Logic.ERROR_MESSAGES.ENTRY_CLOSED);
    assert.strictEqual(env.count(), 0, '被擋的請求不可扣額度');
    assert.strictEqual(env.fetchCalls.length, 0, '被擋的請求不可呼叫 AI');
    assert.strictEqual(env.lock.held, false);

    const e = env.post({ action: 'expandPrompt', deviceId: DEV_A, keywords: ['小狐狸'], level: 'upper', entry: 'quick' });
    assert.strictEqual(e.code, 'ENTRY_CLOSED');
    assert.strictEqual(env.fetchCalls.length, 0);

    const h = env.post(genBody('helper'));
    assert.strictEqual(h.ok, true, JSON.stringify(h));
    assert.strictEqual(env.count(), 1);
  });

  test('生圖小幫手關閉：helper 與未帶 entry 的請求都被擋，快速生圖室照常可用', () => {
    const env = makeEnv({ HELPER_OPEN: 'false' });
    env.setFetch(geminiImage);
    assert.strictEqual(env.post(genBody('helper')).code, 'ENTRY_CLOSED');
    assert.strictEqual(env.post(genBody()).code, 'ENTRY_CLOSED');
    assert.strictEqual(env.count(), 0);
    const q = env.post(genBody('quick'));
    assert.strictEqual(q.ok, true, JSON.stringify(q));
  });

  test('admin.setConfig 可切換兩個入口（只接受布林），getConfig 回傳目前狀態', () => {
    const env = makeEnv();
    const bad = env.post({ action: 'admin.setConfig', adminPassword: ADMIN_PW, quickOpen: 'false' });
    assert.strictEqual(bad.code, 'BAD_REQUEST');
    assert.strictEqual(env.props.has('QUICK_OPEN') && env.props.get('QUICK_OPEN') === 'false', false, '不合法的值不可寫入');

    const ok = env.post({ action: 'admin.setConfig', adminPassword: ADMIN_PW, helperOpen: true, quickOpen: false });
    assert.strictEqual(ok.ok, true, JSON.stringify(ok));
    assert.strictEqual(ok.data.helperOpen, true);
    assert.strictEqual(ok.data.quickOpen, false);
    assert.strictEqual(env.props.get('QUICK_OPEN'), 'false');
    assert.deepStrictEqual(env.get({ action: 'status', deviceId: DEV_A }).data.entries, { helper: true, quick: false });

    const back = env.post({ action: 'admin.setConfig', adminPassword: ADMIN_PW, quickOpen: true });
    assert.strictEqual(back.data.quickOpen, true);
  });

  test('前端：index 有兩張大卡片與換工具按鈕；quick 有未開放卡片與回選單；生圖請求帶 entry', () => {
    const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const index = read('site/index.html');
    assert.ok(/id="entryPickerSection"/.test(index));
    assert.ok(/<button id="entryHelperCard" class="entry-card[^"]*" type="button" data-entry="helper">/.test(index));
    assert.ok(/<button id="entryQuickCard" class="entry-card[^"]*" type="button" data-entry="quick">/.test(index));
    assert.ok(/id="switchEntryBtn"/.test(index));
    assert.ok(index.indexOf('id="classCodeCard"') < index.indexOf('id="entryPickerSection"'), '選工具畫面排在通行碼之後');

    const quick = read('site/quick.html');
    assert.ok(/id="quickClosedCard"/.test(quick));
    assert.ok(/id="backToMenuLink"[^>]*href="index.html"/.test(quick));

    const app = read('site/assets/app.js');
    assert.ok(/entry: 'helper'/.test(app));
    assert.ok(/window\.location\.href = 'quick\.html'/.test(app));
    assert.ok(!/\n  initLevel\(\);\n  checkStatus\(\);/.test(app), '不可在狀態回來前就初始化年段');
    const quickJs = read('site/assets/quick.js');
    assert.strictEqual((quickJs.match(/entry: 'quick'/g) || []).length, 2, '生圖與 AI 範例提示詞都要帶 entry: quick');
    assert.ok(/data\.entries\.quick === false/.test(quickJs));

    const admin = read('site/admin.html');
    assert.ok(/id="inputHelperOpen"/.test(admin) && /id="inputQuickOpen"/.test(admin));
    assert.ok(/id="urlEntry"/.test(admin));
  });
});

describe('2026-12-22 模型升級驗證（Nano Banana 3、GPT Image 2.6）', () => {
  test('Nano Banana 3 固定 1:1、1K 並把思考調到最低；其他 Gemini 模型不送 thinkingConfig', () => {
    const cfgOf = (model) => JSON.parse(Providers.buildGeminiRequest(GEMINI_KEY, model, { prompt: '小貓', mode: 'text' }).payload).generationConfig;
    assert.deepStrictEqual(cfgOf('gemini-nano-banana-3'), {
      responseModalities: ['IMAGE'],
      imageConfig: { aspectRatio: '1:1', imageSize: '1K' },
      thinkingConfig: { thinkingLevel: 'MINIMAL' }
    });
    assert.strictEqual(cfgOf('gemini-nano-banana-2.1').thinkingConfig, undefined);
    assert.strictEqual(cfgOf('gemini-3.1-flash-lite-image').thinkingConfig, undefined);
  });

  test('parseGeminiResponse 跳過思考草稿圖，回傳成品', () => {
    const res = Providers.parseGeminiResponse({
      candidates: [{ finishReason: 'STOP', content: { parts: [
        { thought: true, inlineData: { mimeType: 'image/png', data: 'DRAFT' } },
        { inlineData: { mimeType: 'image/png', data: TINY_PNG } }
      ] } }]
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.image, TINY_PNG);
  });

  test('模型目錄有新模型，且不再列出已停用的 gpt-image-1', () => {
    const ids = Array.from(Logic.MODEL_CATALOG, (m) => m.id);
    ['gemini-nano-banana-3', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'].forEach((id) => assert.ok(ids.includes(id), id));
    assert.ok(!ids.includes('gpt-image-1'));
  });

  test('指令碼屬性殘留 gpt-image-1 時，自動改用接替模型', () => {
    const list = Logic.getAvailableModels({ provider: 'openai', openaiApiKey: 'sk-test', openaiModel: 'gpt-image-1', allowedModels: [] });
    assert.deepStrictEqual(Array.from(list, (m) => m.id), ['gpt-image-2.6-flare']);
  });

  test('OpenAI 照片模式的 multipart 欄位不得有數字（Apps Script 會把 1 轉成 1.0）', () => {
    const req = Providers.buildOpenAIRequest('sk-test', 'gpt-image-2.6-flare', {
      prompt: '變成動畫', mode: 'photo', image: TINY_PNG, imageMime: 'image/png'
    }, () => ({ _type: 'Blob' }));
    Object.entries(req.payload).forEach(([k, v]) => assert.notStrictEqual(typeof v, 'number', k));
  });
});
