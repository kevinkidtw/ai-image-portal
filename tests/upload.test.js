// tests/upload.test.js — 學生上傳作品給老師（作品收件）單元與整合測試
// 只使用 Node.js 內建之 node:test、node:assert、node:vm、node:crypto

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { loadGasScript } = require('./load-gas.js');

const ROOT = path.resolve(__dirname, '..');
const Logic = loadGasScript('gas/Logic.gs');
const GAS_ORDER = ['Logic.gs', 'Providers.gs', 'Store.gs', 'Admin.gs', 'Setup.gs', 'Code.gs'];

const GEMINI_KEY = 'AIzaTESTKEY1234567890';
const ADMIN_PW = 'teacher-pass-123';
const DEV_A = 'devaaaaa-1111-2222-3333-444455556666';
const DEV_B = 'devbbbbb-1111-2222-3333-444455556666';

// 產生不同內容的合法 PNG / JPEG / WEBP base64（開頭符合魔術字元）
function makeFakePngBase64(seed) {
  const header = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  const payload = Buffer.from('FAKEPNG-' + String(seed) + '-PAYLOADDATA', 'utf8');
  return Buffer.concat([header, payload]).toString('base64');
}

function makeFakeJpegBase64(seed) {
  const header = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]);
  const payload = Buffer.from('FAKEJPG-' + String(seed) + '-PAYLOADDATA', 'utf8');
  return Buffer.concat([header, payload]).toString('base64');
}

function makeFakeWebpBase64(seed) {
  const header = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
  const payload = Buffer.from('FAKEWEBP-' + String(seed) + '-PAYLOAD', 'utf8');
  return Buffer.concat([header, payload]).toString('base64');
}

function taipeiKey(d) {
  const t = new Date(d.getTime() + 8 * 3600 * 1000);
  return '' + t.getUTCFullYear() + String(t.getUTCMonth() + 1).padStart(2, '0') + String(t.getUTCDate()).padStart(2, '0');
}

function makeIterator(items) {
  let idx = 0;
  return {
    hasNext: () => idx < items.length,
    next: () => items[idx++]
  };
}

/**
 * 建立包含完整 mock DriveApp / SpreadsheetApp / CacheService / PropertiesService / LockService / Utilities 的測試環境
 */
function makeUploadEnv(initialProps = {}) {
  const props = new Map(Object.entries(Object.assign({
    PROVIDER: 'gemini',
    GEMINI_API_KEY: GEMINI_KEY,
    SERVICE_OPEN: 'true',
    COOLDOWN_SEC: '0',
    LOG_SHEET_ID: 'SHEET1',
    UPLOAD_ENABLED: 'true',
    UPLOAD_SCHOOLS: JSON.stringify(['車城國小', '恆春國小', '牡丹國小']),
    UPLOAD_MAX_PER_STUDENT: '3',
    UPLOAD_FOLDER_NAME: 'AI燈光畫作品',
    UPLOAD_FOLDER_ID: '',
    UPLOAD_DAILY_PER_DEVICE: '10'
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
    put: (k, v) => {
      if (String(k).length > 250) throw new Error('Argument too large: key');
      if (String(v).length > 100 * 1024) throw new Error('Argument too large: value');
      cache.set(k, String(v));
    },
    remove: (k) => { cache.delete(k); }
  };

  const lock = {
    held: false,
    tryLock() { if (this.held) return false; this.held = true; return true; },
    waitLock() { if (this.held) throw new Error('Lock timeout'); this.held = true; },
    releaseLock() { this.held = false; },
    hasLock() { return this.held; }
  };

  // ---- Mock DriveApp（含禁用操作監視器）----
  const forbiddenDriveCalls = [];
  const createdFolders = [];
  const createdFiles = [];
  const foldersById = new Map();
  let idSeq = 1;

  function createFileObj(blob) {
    const id = 'file-' + (idSeq++);
    const state = {
      id,
      name: blob.name,
      mime: blob.mime,
      bytes: blob.bytes,
      trashed: false
    };
    const fileObj = {
      __state: state,
      getId: () => state.id,
      getName: () => state.name,
      getUrl: () => 'https://drive.google.com/file/d/' + state.id + '/view',
      isTrashed: () => state.trashed,
      setTrashed: (v) => { forbiddenDriveCalls.push({ op: 'file.setTrashed', id, v }); state.trashed = Boolean(v); return fileObj; },
      setSharing: (...args) => { forbiddenDriveCalls.push({ op: 'file.setSharing', id, args }); return fileObj; },
      addViewer: (...args) => { forbiddenDriveCalls.push({ op: 'file.addViewer', id, args }); return fileObj; },
      addEditor: (...args) => { forbiddenDriveCalls.push({ op: 'file.addEditor', id, args }); return fileObj; }
    };
    createdFiles.push(fileObj);
    return fileObj;
  }

  function createFolderObj(name, parentId) {
    const id = 'folder-' + (idSeq++);
    const state = {
      id,
      name,
      parentId: parentId || null,
      trashed: false,
      subFolders: [],
      files: []
    };

    const folderObj = {
      __state: state,
      getId: () => state.id,
      getName: () => state.name,
      getUrl: () => 'https://drive.google.com/drive/folders/' + state.id,
      isTrashed: () => state.trashed,
      setTrashed: (v) => { forbiddenDriveCalls.push({ op: 'folder.setTrashed', id, v }); state.trashed = Boolean(v); return folderObj; },
      setSharing: (...args) => { forbiddenDriveCalls.push({ op: 'folder.setSharing', id, args }); return folderObj; },
      addViewer: (...args) => { forbiddenDriveCalls.push({ op: 'folder.addViewer', id, args }); return folderObj; },
      addEditor: (...args) => { forbiddenDriveCalls.push({ op: 'folder.addEditor', id, args }); return folderObj; },
      getFoldersByName: (targetName) => makeIterator(state.subFolders.filter((sf) => sf.getName() === targetName)),
      createFolder: (subName) => {
        const sub = createFolderObj(subName, id);
        state.subFolders.push(sub);
        return sub;
      },
      createFile: (blob) => {
        const f = createFileObj(blob);
        state.files.push(f);
        return f;
      },
      searchFiles: (query) => {
        // 解析 title contains '...'（故意不過濾 isTrashed 以測試呼叫端是否有二次過濾）
        const m = String(query || '').match(/title contains '((?:\\.|[^'\\])*)'/);
        let list = state.files.slice();
        if (m) {
          const needle = m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
          list = list.filter((f) => f.getName().includes(needle));
        }
        return makeIterator(list);
      }
    };

    foldersById.set(id, folderObj);
    createdFolders.push(folderObj);
    return folderObj;
  }

  const DriveApp = {
    createFolder: (name) => createFolderObj(name, null),
    getFolderById: (id) => {
      if (!foldersById.has(id)) throw new Error('Folder not found: ' + id);
      return foldersById.get(id);
    }
  };

  // ---- Mock SpreadsheetApp（支援多工作表：Logs 與 上傳紀錄）----
  function makeSheet(name, initialRows = []) {
    const rows = initialRows.map((r) => r.slice());
    const sheet = {
      __name: name,
      __rows: rows,
      appendRow: (r) => { rows.push(r.slice()); return sheet; },
      getLastRow: () => rows.length,
      getLastColumn: () => rows.reduce((m, r) => Math.max(m, r.length), 0),
      getRange: (row, col, numRows = 1, numCols = 1) => ({
        getValues: () => rows.slice(row - 1, row - 1 + numRows)
          .map((r) => Array.from({ length: numCols }, (_, i) => (r[col - 1 + i] === undefined ? '' : r[col - 1 + i])))
      }),
      setName: (n) => { sheet.__name = n; return sheet; },
      setFrozenRows: () => sheet
    };
    return sheet;
  }

  const sheetsMap = new Map();
  sheetsMap.set('Logs', makeSheet('Logs', [['時間', '裝置短碼', '模式', '風格', '學生描述', '結果代碼', '耗時(ms)', '供應商', '錯誤細節', '模型']]));

  const ss = {
    getId: () => 'SHEET1',
    getSheetByName: (name) => sheetsMap.get(name) || null,
    getSheets: () => Array.from(sheetsMap.values()),
    insertSheet: (name) => {
      const sh = makeSheet(name, []);
      sheetsMap.set(name, sh);
      return sh;
    }
  };

  const SpreadsheetApp = {
    openById: (id) => { if (id !== 'SHEET1') throw new Error('Spreadsheet not found'); return ss; },
    create: () => ss
  };

  // ---- Mock UrlFetchApp（可自訂每次回傳不同圖片）----
  let nextGenImage = makeFakePngBase64('default');
  let nextGenMime = 'image/png';
  const UrlFetchApp = {
    fetch: () => ({
      getResponseCode: () => 200,
      getContentText: () => JSON.stringify({
        candidates: [{
          finishReason: 'STOP',
          content: {
            parts: [{ inlineData: { mimeType: nextGenMime, data: nextGenImage } }]
          }
        }]
      })
    })
  };

  // ---- Mock Utilities ----
  const Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (_alg, str) => Array.from(crypto.createHash('sha256').update(String(str), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
    formatDate: (d, tz, fmt) => {
      if (tz !== 'Asia/Taipei' || fmt !== 'yyyyMMdd') throw new Error('Unsupported formatDate');
      return taipeiKey(d);
    },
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
    DriveApp, UrlFetchApp, SpreadsheetApp, Utilities, ContentService, ScriptApp
  });

  for (const f of GAS_ORDER) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'gas', f), 'utf8'), ctx, { filename: f });
  }
  ctx.setAdminPassword(ADMIN_PW);

  const parse = (out) => JSON.parse(out.getContent());

  return {
    ctx,
    props,
    cache,
    lock,
    sheetsMap,
    createdFolders,
    createdFiles,
    forbiddenDriveCalls,
    setNextImage: (b64, mime = 'image/png') => { nextGenImage = b64; nextGenMime = mime; },
    get: (params) => parse(ctx.doGet({ parameter: params })),
    post: (body) => parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } })),
    generateImage(seed, deviceId = DEV_A, mime = 'image/png', classCode = '') {
      const img = mime === 'image/jpeg'
        ? makeFakeJpegBase64(seed)
        : (mime === 'image/webp' ? makeFakeWebpBase64(seed) : makeFakePngBase64(seed));
      nextGenImage = img;
      nextGenMime = mime;
      const res = parse(ctx.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'generate',
            deviceId,
            classCode,
            mode: 'text',
            style: 'pixar',
            prompt: '一隻可愛的小貓在草地散步 ' + seed
          })
        }
      }));
      assert.strictEqual(res.ok, true, '生圖應成功：' + JSON.stringify(res));
      return { image: res.data.image, mime: res.data.mime };
    }
  };
}

// =========================================================================
// 1. Logic 純函式單元測試
// =========================================================================
describe('作品收件：Logic 純函式測試', () => {
  test('normalizeUploadName：原住民族名、中點統一、空白處理與非法字元拒絕', () => {
    // 正常中文與原住民族名（含 ·，長度 20）
    assert.strictEqual(Logic.normalizeUploadName('王小明'), '王小明');
    assert.strictEqual(Logic.normalizeUploadName('Ljaljeng·Pavavaljung'), 'Ljaljeng·Pavavaljung');
    assert.strictEqual(Logic.normalizeUploadName('A-123'), 'A-123');

    // 各種中點統一為 · (U+00B7)
    assert.strictEqual(Logic.normalizeUploadName('阿‧美•族・名･稱'), '阿·美·族·名·稱');

    // NFC 正規化（分解式 e + combining acute -> 單字元 é）
    assert.strictEqual(Logic.normalizeUploadName('Rene\u0301'), 'Ren\u00e9');

    // 空白去除；純空白失敗
    assert.strictEqual(Logic.normalizeUploadName(' 王　小 明 '), '王小明');
    assert.strictEqual(Logic.normalizeUploadName('   　\t '), null);

    // 含底線、斜線、特殊符號、空字串、21 字與非字串皆失敗
    assert.strictEqual(Logic.normalizeUploadName('王_小明'), null);
    assert.strictEqual(Logic.normalizeUploadName('王/小明'), null);
    assert.strictEqual(Logic.normalizeUploadName('王\\小明'), null);
    assert.strictEqual(Logic.normalizeUploadName('王.小明'), null);
    assert.strictEqual(Logic.normalizeUploadName('王@小明'), null);
    assert.strictEqual(Logic.normalizeUploadName(''), null);
    assert.strictEqual(Logic.normalizeUploadName(null), null);
    assert.strictEqual(Logic.normalizeUploadName(12345), null);
    assert.strictEqual(Logic.normalizeUploadName('一'.repeat(20)), '一'.repeat(20));
    assert.strictEqual(Logic.normalizeUploadName('一'.repeat(21)), null);
  });

  test('validateUploadSchool：必須完全等於清單中的某一項', () => {
    const schools = ['車城國小', '恆春國小', '牡丹國小'];
    assert.strictEqual(Logic.validateUploadSchool('車城國小', schools), true);
    assert.strictEqual(Logic.validateUploadSchool('恆春國小', schools), true);
    assert.strictEqual(Logic.validateUploadSchool(' 車城國小 ', schools), false);
    assert.strictEqual(Logic.validateUploadSchool('車城', schools), false);
    assert.strictEqual(Logic.validateUploadSchool('其他國小', schools), false);
    assert.strictEqual(Logic.validateUploadSchool('', schools), false);
    assert.strictEqual(Logic.validateUploadSchool('車城國小', []), false);
  });

  test('mimeToExt：只接受 png/jpeg/webp', () => {
    assert.strictEqual(Logic.mimeToExt('image/png'), 'png');
    assert.strictEqual(Logic.mimeToExt('image/jpeg'), 'jpg');
    assert.strictEqual(Logic.mimeToExt('image/webp'), 'webp');
    assert.strictEqual(Logic.mimeToExt('image/gif'), null);
    assert.strictEqual(Logic.mimeToExt('image/svg+xml'), null);
    assert.strictEqual(Logic.mimeToExt(''), null);
  });

  test('validateUploadImage：魔術字元、base64 字元集與 10MB 上限檢查', () => {
    const png = makeFakePngBase64('ok');
    const jpg = makeFakeJpegBase64('ok');
    const webp = makeFakeWebpBase64('ok');

    assert.strictEqual(Logic.validateUploadImage(png, 'image/png').valid, true);
    assert.strictEqual(Logic.validateUploadImage(jpg, 'image/jpeg').valid, true);
    assert.strictEqual(Logic.validateUploadImage(webp, 'image/webp').valid, true);

    // 魔術字元與 mime 不符
    assert.strictEqual(Logic.validateUploadImage(png, 'image/jpeg').valid, false);
    assert.strictEqual(Logic.validateUploadImage(jpg, 'image/png').valid, false);
    assert.strictEqual(Logic.validateUploadImage(png, 'image/webp').valid, false);

    // 非法 base64 字元（含 data URI 前綴或空白/符號）
    assert.strictEqual(Logic.validateUploadImage('data:image/png;base64,' + png, 'image/png').valid, false);
    assert.strictEqual(Logic.validateUploadImage('iVBORw0KGgo$$$invalid', 'image/png').valid, false);

    // 不支援 mime
    assert.strictEqual(Logic.validateUploadImage(png, 'image/gif').valid, false);

    // 超過 10MB（10MB 解碼後約需 13,981,014 base64 字元；構造 14,000,000 字元）
    const oversized = 'iVBORw0KGgo' + 'A'.repeat(14000000);
    const overRes = Logic.validateUploadImage(oversized, 'image/png');
    assert.strictEqual(overRes.valid, false);
    assert.strictEqual(overRes.code, 'BAD_REQUEST');
  });

  test('buildUploadFileName：正確組合檔名', () => {
    assert.strictEqual(Logic.buildUploadFileName('車城國小', '王小明', 2, 'png'), '車城國小_王小明_2.png');
    assert.strictEqual(Logic.buildUploadFileName('牡丹國小', 'Ljaljeng·Pavavaljung', 1, 'jpg'), '牡丹國小_Ljaljeng·Pavavaljung_1.jpg');
  });

  test('nextUploadSeq：空清單、補洞、滿額、防相似名稱誤算、regex 特殊字元跳脫', () => {
    // 1. 空清單
    const emptyRes = Logic.nextUploadSeq([], '車城國小', '王小明', 3);
    assert.strictEqual(emptyRes.seq, 1);
    assert.deepStrictEqual(Array.from(emptyRes.used), []);

    // 2. 補洞 [1, 3] -> 2
    const holeRes = Logic.nextUploadSeq(['車城國小_王小明_3.jpg', '車城國小_王小明_1.png'], '車城國小', '王小明', 3);
    assert.strictEqual(holeRes.seq, 2);
    assert.deepStrictEqual(Array.from(holeRes.used), [1, 3]);

    // 3. 滿額 -> null
    const fullRes = Logic.nextUploadSeq([
      '車城國小_王小明_1.png',
      '車城國小_王小明_2.webp',
      '車城國小_王小明_3.jpg'
    ], '車城國小', '王小明', 3);
    assert.strictEqual(fullRes.seq, null);
    assert.deepStrictEqual(Array.from(fullRes.used), [1, 2, 3]);

    // 4. 他人相似名稱（「王小明明」、「王小」）不可誤算
    const similarRes = Logic.nextUploadSeq([
      '車城國小_王小明明_1.png',
      '車城國小_王小明明_2.png',
      '車城國小_王小_1.png',
      '恆春國小_王小明_1.png'
    ], '車城國小', '王小明', 3);
    assert.strictEqual(similarRes.seq, 1);
    assert.deepStrictEqual(Array.from(similarRes.used), []);

    // 5. 學校名稱含 regex 特殊字元
    const regexSchool = '測試(A+B).[1]國小';
    const regexRes = Logic.nextUploadSeq([
      regexSchool + '_王小明_1.png',
      '測試X國小_王小明_2.png'
    ], regexSchool, '王小明', 3);
    assert.strictEqual(regexRes.seq, 2);
    assert.deepStrictEqual(Array.from(regexRes.used), [1]);
  });
});

// =========================================================================
// 2. submitWork / uploadInfo / admin.uploads 整合測試
// =========================================================================
describe('作品收件：後端整合測試', () => {
  test('連續上傳得序號 1→2→3，第 4 張回 UPLOAD_LIMIT，資料夾只建一次且無禁用 Drive 操作', () => {
    const env = makeUploadEnv();

    // 先查詢 uploadInfo，不應提前建立任何資料夾
    const info0 = env.post({
      action: 'uploadInfo',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明'
    });
    assert.strictEqual(info0.ok, true, JSON.stringify(info0));
    assert.deepStrictEqual(info0.data, { used: [], remaining: 3, max: 3 });
    assert.strictEqual(env.createdFolders.length, 0, 'uploadInfo 不應主動建立資料夾');

    // 連續生成並上傳 3 張不同作品
    for (let i = 1; i <= 3; i++) {
      const gen = env.generateImage('pic-' + i, DEV_A, 'image/png');
      const up = env.post({
        action: 'submitWork',
        deviceId: DEV_A,
        school: '車城國小',
        studentName: ' 王 小 明 ', // 測試姓名去空白正規化
        image: gen.image,
        mime: gen.mime,
        prompt: '燈籠畫作 ' + i
      });
      assert.strictEqual(up.ok, true, JSON.stringify(up));
      assert.strictEqual(up.data.seq, i);
      assert.strictEqual(up.data.fileName, '車城國小_王小明_' + i + '.png');
      assert.strictEqual(up.data.remaining, 3 - i);
      assert.strictEqual(up.data.max, 3);
    }

    // 驗證根資料夾 + 學校子資料夾各只建立 1 次（共 2 個）
    assert.strictEqual(env.createdFolders.length, 2);
    assert.strictEqual(env.createdFolders[0].getName(), 'AI燈光畫作品');
    assert.strictEqual(env.createdFolders[1].getName(), '車城國小');
    assert.strictEqual(env.createdFiles.length, 3);
    assert.strictEqual(env.lock.held, false);

    // 查詢 uploadInfo 應為已滿
    const info3 = env.post({
      action: 'uploadInfo',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明'
    });
    assert.strictEqual(info3.ok, true);
    assert.deepStrictEqual(info3.data, { used: [1, 2, 3], remaining: 0, max: 3 });

    // 第 4 張應回 UPLOAD_LIMIT，且訊息包含 3
    const gen4 = env.generateImage('pic-4', DEV_A, 'image/png');
    const up4 = env.post({
      action: 'submitWork',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明',
      image: gen4.image,
      mime: gen4.mime
    });
    assert.strictEqual(up4.ok, false);
    assert.strictEqual(up4.code, 'UPLOAD_LIMIT');
    assert.ok(up4.message.includes('3'));

    // 全程絕不呼叫 setSharing / addViewer / addEditor / setTrashed
    assert.strictEqual(env.forbiddenDriveCalls.length, 0, '不應呼叫任何分享或刪除 API');

    // 上傳紀錄表應有表頭 + 3 筆資料
    const uploadSheet = env.sheetsMap.get('上傳紀錄');
    assert.ok(uploadSheet, '應自動建立「上傳紀錄」工作表');
    assert.strictEqual(uploadSheet.__rows.length, 4);
    assert.strictEqual(uploadSheet.__rows[1][4], '車城國小_王小明_1.png');
  });

  test('垃圾桶中的檔案不佔名額（老師手動刪除後學生可補傳該序號）', () => {
    const env = makeUploadEnv();
    for (let i = 1; i <= 3; i++) {
      const gen = env.generateImage('trash-pic-' + i, DEV_A);
      const up = env.post({
        action: 'submitWork',
        deviceId: DEV_A,
        school: '車城國小',
        studentName: '王小明',
        image: gen.image,
        mime: gen.mime
      });
      assert.strictEqual(up.ok, true);
    }

    // 模擬老師在 Google 雲端硬碟把第 2 張移到垃圾桶
    env.createdFiles[1].__state.trashed = true;

    const infoAfterTrash = env.post({
      action: 'uploadInfo',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明'
    });
    assert.strictEqual(infoAfterTrash.ok, true);
    assert.deepStrictEqual(infoAfterTrash.data, { used: [1, 3], remaining: 1, max: 3 });

    // 再上傳一張應補洞得到序號 2
    const genNew = env.generateImage('trash-pic-new', DEV_A);
    const upNew = env.post({
      action: 'submitWork',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明',
      image: genNew.image,
      mime: genNew.mime
    });
    assert.strictEqual(upNew.ok, true, JSON.stringify(upNew));
    assert.strictEqual(upNew.data.seq, 2);
    assert.strictEqual(upNew.data.fileName, '車城國小_王小明_2.png');
    assert.strictEqual(env.forbiddenDriveCalls.length, 0);
  });

  test('各種拒絕情境：IMAGE_EXPIRED、DUPLICATE_UPLOAD、UPLOAD_CLOSED、BAD_CODE、DEVICE_BLOCKED、BAD_SCHOOL、BAD_NAME、UPLOAD_DEVICE_LIMIT', () => {
    // 1. IMAGE_EXPIRED（未經過本系統生圖）
    const env = makeUploadEnv();
    const unknownPng = makeFakePngBase64('never-generated');
    const rExpired = env.post({
      action: 'submitWork',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明',
      image: unknownPng,
      mime: 'image/png'
    });
    assert.strictEqual(rExpired.code, 'IMAGE_EXPIRED');

    // 2. DUPLICATE_UPLOAD（同一張圖上傳第二次）
    const gen1 = env.generateImage('dup-1', DEV_A);
    assert.strictEqual(env.post({
      action: 'submitWork',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明',
      image: gen1.image,
      mime: gen1.mime
    }).ok, true);
    const rDup = env.post({
      action: 'submitWork',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明',
      image: gen1.image,
      mime: gen1.mime
    });
    assert.strictEqual(rDup.code, 'DUPLICATE_UPLOAD');

    // 3. BAD_SCHOOL 與 BAD_NAME
    const gen2 = env.generateImage('check-2', DEV_A);
    assert.strictEqual(env.post({
      action: 'submitWork',
      deviceId: DEV_A,
      school: '不存在國小',
      studentName: '王小明',
      image: gen2.image,
      mime: gen2.mime
    }).code, 'BAD_SCHOOL');
    assert.strictEqual(env.post({
      action: 'submitWork',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王_小明',
      image: gen2.image,
      mime: gen2.mime
    }).code, 'BAD_NAME');

    // 4. UPLOAD_CLOSED
    const envClosed = makeUploadEnv({ UPLOAD_ENABLED: 'false' });
    assert.strictEqual(envClosed.post({
      action: 'uploadInfo',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明'
    }).code, 'UPLOAD_CLOSED');
    assert.strictEqual(envClosed.post({
      action: 'submitWork',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明',
      image: unknownPng,
      mime: 'image/png'
    }).code, 'UPLOAD_CLOSED');

    // 5. BAD_CODE
    const envCode = makeUploadEnv({ CLASS_CODE: '4821' });
    assert.strictEqual(envCode.post({
      action: 'uploadInfo',
      deviceId: DEV_A,
      classCode: '0000',
      school: '車城國小',
      studentName: '王小明'
    }).code, 'BAD_CODE');

    // 6. DEVICE_BLOCKED
    const envBlocked = makeUploadEnv({ BLOCKED_DEVICES: JSON.stringify([DEV_A.substring(0, 8)]) });
    assert.strictEqual(envBlocked.post({
      action: 'uploadInfo',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明'
    }).code, 'DEVICE_BLOCKED');

    // 7. UPLOAD_DEVICE_LIMIT（每台裝置每日最多 2 次）
    const envDevLimit = makeUploadEnv({ UPLOAD_DAILY_PER_DEVICE: '2', UPLOAD_MAX_PER_STUDENT: '5' });
    for (let i = 1; i <= 2; i++) {
      const g = envDevLimit.generateImage('devlim-' + i, DEV_B);
      assert.strictEqual(envDevLimit.post({
        action: 'submitWork',
        deviceId: DEV_B,
        school: '車城國小',
        studentName: '陳小華',
        image: g.image,
        mime: g.mime
      }).ok, true);
    }
    const g3 = envDevLimit.generateImage('devlim-3', DEV_B);
    const rDevLim = envDevLimit.post({
      action: 'submitWork',
      deviceId: DEV_B,
      school: '車城國小',
      studentName: '陳小華',
      image: g3.image,
      mime: g3.mime
    });
    assert.strictEqual(rDevLim.code, 'UPLOAD_DEVICE_LIMIT');
  });

  test('status、setupUploadFolder、admin.setConfig（含改資料夾名清 ID）、admin.uploads 與公式注入防護', () => {
    const env = makeUploadEnv();

    // status 包含 upload 設定
    const st = env.get({ action: 'status', deviceId: DEV_A });
    assert.strictEqual(st.ok, true);
    assert.deepStrictEqual(st.data.upload, {
      enabled: true,
      schools: ['車城國小', '恆春國小', '牡丹國小'],
      maxPerStudent: 3
    });

    // setupUploadFolder 建立根資料夾並寫入 UPLOAD_FOLDER_ID
    const setupRes = env.ctx.setupUploadFolder();
    assert.ok(setupRes.id && setupRes.url.startsWith('https://drive.google.com/'));
    assert.strictEqual(env.props.get('UPLOAD_FOLDER_ID'), setupRes.id);

    // 上傳兩筆不同學校作品（含公式注入提示詞）
    const g1 = env.generateImage('adm-1', DEV_A);
    assert.strictEqual(env.post({
      action: 'submitWork',
      deviceId: DEV_A,
      school: '車城國小',
      studentName: '王小明',
      image: g1.image,
      mime: g1.mime,
      prompt: '=SUM(A1:A5) 測試公式'
    }).ok, true);

    const g2 = env.generateImage('adm-2', DEV_B);
    assert.strictEqual(env.post({
      action: 'submitWork',
      deviceId: DEV_B,
      school: '牡丹國小',
      studentName: 'Ljaljeng·Pavavaljung',
      image: g2.image,
      mime: g2.mime,
      prompt: '夕陽下的燈籠'
    }).ok, true);

    // 確認試算表公式注入被跳脫
    const upSheet = env.sheetsMap.get('上傳紀錄');
    const promptCell = upSheet.__rows[1][7];
    assert.ok(!/^[=+\-@]/.test(promptCell), '提示詞開頭不可為公式字元：' + promptCell);

    // admin.uploads 回傳新到舊與各校統計
    const uploadsRes = env.post({ action: 'admin.uploads', adminPassword: ADMIN_PW, limit: 50 });
    assert.strictEqual(uploadsRes.ok, true, JSON.stringify(uploadsRes));
    assert.strictEqual(uploadsRes.data.items.length, 2);
    assert.strictEqual(uploadsRes.data.items[0].studentName, 'Ljaljeng·Pavavaljung');
    assert.strictEqual(uploadsRes.data.items[1].studentName, '王小明');
    assert.deepStrictEqual(uploadsRes.data.countsBySchool, { '車城國小': 1, '牡丹國小': 1 });
    assert.strictEqual(uploadsRes.data.folderUrl, setupRes.url);

    // admin.setConfig 驗證不合法值
    assert.strictEqual(env.post({
      action: 'admin.setConfig',
      adminPassword: ADMIN_PW,
      uploadSchools: ['車城_國小']
    }).code, 'BAD_REQUEST');
    assert.strictEqual(env.post({
      action: 'admin.setConfig',
      adminPassword: ADMIN_PW,
      uploadSchools: ['車城國小', '車城國小']
    }).code, 'BAD_REQUEST');
    assert.strictEqual(env.post({
      action: 'admin.setConfig',
      adminPassword: ADMIN_PW,
      uploadMaxPerStudent: 11
    }).code, 'BAD_REQUEST');
    assert.strictEqual(env.post({
      action: 'admin.setConfig',
      adminPassword: ADMIN_PW,
      uploadFolderName: '非法/資料夾'
    }).code, 'BAD_REQUEST');

    // admin.setConfig 改資料夾名稱時清空 UPLOAD_FOLDER_ID
    const changeFolder = env.post({
      action: 'admin.setConfig',
      adminPassword: ADMIN_PW,
      uploadFolderName: 'AI燈光畫2026'
    });
    assert.strictEqual(changeFolder.ok, true);
    assert.strictEqual(changeFolder.data.uploadFolderName, 'AI燈光畫2026');
    assert.strictEqual(changeFolder.data.uploadFolderUrl, null);
    assert.strictEqual(env.props.get('UPLOAD_FOLDER_ID'), '');
  });
});

// =========================================================================
// 3. 前端靜態檢查
// =========================================================================
describe('作品收件：前端靜態檢查', () => {
  test('index.html、quick.html 有上傳按鈕與面板；admin.html 有作品收件卡片；版本號皆更新為 20261202d', () => {
    const indexHtml = fs.readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8');
    const quickHtml = fs.readFileSync(path.join(ROOT, 'site', 'quick.html'), 'utf8');
    const adminHtml = fs.readFileSync(path.join(ROOT, 'site', 'admin.html'), 'utf8');

    assert.ok(indexHtml.includes('id="uploadToggleBtn"'), 'index.html 應有上傳給老師按鈕');
    assert.ok(indexHtml.includes('id="uploadWorkPanel"'), 'index.html 應有就地上傳面板');
    assert.ok(indexHtml.includes('上傳作品時，你的學校和姓名會一起傳給老師。'), 'index.html 頁尾應有上傳告知文字');

    assert.ok(quickHtml.includes('id="quickUploadToggleBtn"'), 'quick.html 應有上傳給老師按鈕');
    assert.ok(quickHtml.includes('id="quickUploadWorkPanel"'), 'quick.html 應有就地上傳面板');
    assert.ok(quickHtml.includes('上傳作品時，你的學校和姓名會一起傳給老師。'), 'quick.html 頁尾應有上傳告知文字');

    assert.ok(adminHtml.includes('作品收件（上傳給老師）'), 'admin.html 應有作品收件卡片');
    assert.ok(adminHtml.includes('id="inputUploadSchools"'), 'admin.html 應有學校清單輸入框');
    assert.ok(adminHtml.includes('id="uploadFolderLink"'), 'admin.html 應有開啟收件資料夾連結');

    for (const [name, html] of [['index.html', indexHtml], ['quick.html', quickHtml], ['admin.html', adminHtml]]) {
      assert.ok(!/\?v=20261202a/.test(html), name + ' 不可殘留舊版號 20261202a');
      assert.ok(/\?v=20261202d/.test(html), name + ' 應更新為 ?v=20261202d');
    }
  });

  test('app.js 與 quick.js 上傳作品使用原始 rawBase64，絕不經過浮水印函式', () => {
    for (const file of ['app.js', 'quick.js']) {
      const src = fs.readFileSync(path.join(ROOT, 'site', 'assets', file), 'utf8');
      const submitIdx = src.indexOf('ApiClient.submitWork(');
      assert.ok(submitIdx !== -1, file + ' 應呼叫 ApiClient.submitWork');
      const snippet = src.slice(submitIdx, submitIdx + 350);
      assert.ok(snippet.includes('rawBase64'), file + ' 上傳時應使用原始 rawBase64');
      assert.ok(!/Watermark|renderWatermarkedCanvas/i.test(snippet), file + ' 上傳時不可呼叫浮水印函式');
    }
  });
});
