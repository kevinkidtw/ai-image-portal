// site/assets/api.js — 前端 API 呼叫封裝與 Mock 模式處理

var ApiClient = {
  ERROR_MESSAGES: {
    CLOSED: '老師還沒開放喔，等老師說開始再試！',
    ENTRY_CLOSED: '老師還沒開放這個工具喔，請回到選單選別的工具！',
    BAD_CODE: '班級通行碼不對，再問一下老師～',
    COOLDOWN: '休息一下，{n} 秒後再畫下一張',
    DEVICE_LIMIT: '你今天的次數都用完了，明天再來！',
    DAILY_LIMIT: '今天全班的額度用完了，明天再來喔！',
    BUSY: '現在排隊的人很多，等幾秒自動幫你重試…',
    BLOCKED_PROMPT: '這個描述不適合喔，換個說法試試看',
    SAFETY_BLOCKED: 'AI 覺得這張圖不太適合，換個描述吧',
    DEVICE_BLOCKED: '請找老師幫忙',
    BAD_REQUEST: '好像少了什麼，檢查一下再送出',
    PROVIDER_ERROR: 'AI 暫時忙不過來，稍後再試',
    ADMIN_AUTH: '管理密碼錯誤',
    ADMIN_LOCKED: '錯誤次數過多，請 10 分鐘後再試',
    UPLOAD_CLOSED: '老師還沒開放上傳作品喔！',
    UPLOAD_LIMIT: '你已經上傳 {n} 張了，如果想換一張，請找老師幫忙刪掉一張',
    BAD_NAME: '姓名只能用中文、英文或數字，不能有空白或符號喔',
    BAD_SCHOOL: '請從選單選擇你的學校',
    IMAGE_EXPIRED: '找不到這張圖的生成紀錄（可能超過 6 小時了），請重新畫一張再上傳',
    DUPLICATE_UPLOAD: '這張圖已經上傳過囉！',
    UPLOAD_DEVICE_LIMIT: '這台裝置今天上傳太多次了，請找老師幫忙',
    UPLOAD_FAILED: '作品沒有傳成功，請舉手告訴老師'
  },

  STYLES: [
    { id: 'free', label: '✍️ 自訂風格', emoji: '✍️' },
    { id: 'pixar', label: '🎬 3D 動畫風', emoji: '🎬' },
    { id: 'watercolor', label: '🎨 水彩風', emoji: '🎨' },
    { id: 'cyberpunk', label: '🌆 未來科技風', emoji: '🌆' },
    { id: 'anime', label: '🌿 日系動畫風', emoji: '🌿' },
    { id: 'popart', label: '🟡 普普藝術風', emoji: '🟡' },
    { id: 'chibi', label: '🐱 Q 版萌系風', emoji: '🐱' },
    { id: 'crayon', label: '🖍️ 蠟筆童畫風', emoji: '🖍️' }
  ],

  /**
   * 取得或初始化 8-64 字元之唯一裝置識別碼
   * @returns {string}
   */
  getDeviceId: function() {
    var stored = localStorage.getItem('ai_drawing_portal_device_id');
    var valid = stored && stored.length >= 8 && stored.length <= 64 && /^[A-Za-z0-9-]+$/.test(stored);
    if (!valid) {
      stored = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : 'dev-' + Math.random().toString(36).substring(2, 10) + '-' + Date.now();
      localStorage.setItem('ai_drawing_portal_device_id', stored);
    }
    return stored;
  },

  /**
   * 檢查是否處於 Mock 測試模式
   * 條件：網址帶有 ?mock 或 CONFIG.BACKEND_URL 為空
   * @returns {boolean}
   */
  isMockMode: function() {
    var urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('mock')) {
      return true;
    }
    return !CONFIG.BACKEND_URL || CONFIG.BACKEND_URL.trim() === '';
  },

  /**
   * 取得指定之 Mock 錯誤碼（若有傳入 ?mock=ERROR_CODE）
   * @returns {string|null}
   */
  getMockErrorCode: function() {
    var urlParams = new URLSearchParams(window.location.search);
    var mockVal = urlParams.get('mock');
    if (mockVal && mockVal !== '1' && mockVal !== 'true') {
      return mockVal.toUpperCase();
    }
    return null;
  },

  /**
   * 封裝帶有 120 秒超時的 Fetch 請求
   * @param {string} url
   * @param {Object} options
   * @returns {Promise<any>}
   */
  fetchWithTimeout: function(url, options) {
    options = options || {};
    var controller = new AbortController();
    var timeoutId = setTimeout(function() {
      controller.abort();
    }, 120000); // 120 秒超時防護

    options.signal = controller.signal;

    return fetch(url, options)
      .then(function(res) {
        clearTimeout(timeoutId);
        return res.text();
      })
      .then(function(text) {
        try {
          return JSON.parse(text);
        } catch (e) {
          // 當後端回應 HTML 錯誤頁或非 JSON 格式時，友善封裝為 PROVIDER_ERROR
          return {
            ok: false,
            code: 'PROVIDER_ERROR',
            message: ApiClient.ERROR_MESSAGES.PROVIDER_ERROR
          };
        }
      })
      .catch(function(err) {
        clearTimeout(timeoutId);
        return {
          ok: false,
          code: 'PROVIDER_ERROR',
          message: ApiClient.ERROR_MESSAGES.PROVIDER_ERROR
        };
      });
  },

  // ==============================================================
  // 學生端 API
  // ==============================================================

  MOCK_MODELS: [
    {
      id: 'gemini-3.1-flash-lite-image',
      provider: 'gemini',
      label: '極速畫家（Gemini Flash Lite）',
      desc: '速度最快、最省額度，適合練習發想',
      supportsPhoto: true
    },
    {
      id: 'gemini-nano-banana-3',
      provider: 'gemini',
      label: '標準畫家（Nano Banana 3）',
      desc: '2026 年 12 月最新版，課堂預設推薦',
      supportsPhoto: true
    },
    {
      id: 'grok-imagine-image',
      provider: 'xai',
      label: '創意畫家（xAI Grok）',
      desc: '風格鮮明、經濟實惠',
      supportsPhoto: true
    }
  ],

  MOCK_UPLOAD_SCHOOLS: ['車城國小', '恆春國小', '牡丹國小'],

  _mockUploadStore: {
    byStudent: {},
    uploadedImages: {},
    records: [
      {
        timestamp: new Date(Date.now() - 180000).toISOString(),
        school: '車城國小',
        studentName: '王小明',
        seq: 1,
        fileName: '車城國小_王小明_1.png',
        deviceIdShort: 'dev-a1b2',
        fileUrl: 'https://drive.google.com/file/d/mock-file-1/view',
        prompt: '一隻在森林裡喝水的小鹿'
      },
      {
        timestamp: new Date(Date.now() - 360000).toISOString(),
        school: '恆春國小',
        studentName: 'Ljaljeng·Pavavaljung',
        seq: 1,
        fileName: '恆春國小_Ljaljeng·Pavavaljung_1.png',
        deviceIdShort: 'dev-c3d4',
        fileUrl: 'https://drive.google.com/file/d/mock-file-2/view',
        prompt: '夕陽下的彩繪燈籠'
      }
    ]
  },

  _normalizeMockUploadName: function(str) {
    if (typeof str !== 'string') return null;
    var s = typeof str.normalize === 'function' ? str.normalize('NFC') : str;
    s = s.replace(/[\s\u3000]+/g, '').replace(/[‧•・･]/g, '·');
    var chars = Array.from(s);
    if (chars.length < 1 || chars.length > 20) return null;
    if (!/^[\p{L}\p{M}\p{N}·-]+$/u.test(s)) return null;
    return s;
  },

  /**
   * 查詢系統服務狀態
   * @param {string} [classCode='']
   * @returns {Promise<{ok: boolean, data?: Object, code?: string, message?: string}>}
   */
  getStatus: function(classCode) {
    var self = this;
    var deviceId = this.getDeviceId();

    if (this.isMockMode()) {
      var mockCode = this.getMockErrorCode();
      var mockUpload = {
        enabled: mockCode !== 'UPLOAD_CLOSED',
        schools: self.MOCK_UPLOAD_SCHOOLS.slice(),
        maxPerStudent: 3
      };

      if (mockCode && mockCode === 'CLOSED') {
        return Promise.resolve({
          ok: true,
          data: {
            open: false,
            openUntil: null,
            needCode: false,
            codeOk: true,
            styles: self.STYLES,
            models: self.MOCK_MODELS,
            defaultModel: 'gemini-nano-banana-3',
            promptHelper: { enabled: true },
            remainingToday: 0,
            deviceRemaining: 0,
            cooldownSec: 20,
            mode: { text: true, photo: true },
            entries: { helper: mockCode !== 'HELPER_CLOSED', quick: mockCode !== 'QUICK_CLOSED' },
            upload: mockUpload
          }
        });
      }

      if (mockCode && mockCode === 'NEEDCODE') {
        return Promise.resolve({
          ok: true,
          data: {
            open: true,
            openUntil: null,
            needCode: true,
            codeOk: false,
            styles: self.STYLES,
            models: self.MOCK_MODELS,
            defaultModel: 'gemini-nano-banana-3',
            promptHelper: { enabled: true },
            remainingToday: 180,
            deviceRemaining: 10,
            cooldownSec: 5,
            mode: { text: true, photo: true },
            entries: { helper: mockCode !== 'HELPER_CLOSED', quick: mockCode !== 'QUICK_CLOSED' },
            upload: mockUpload
          }
        });
      }

      // Mock 成功狀態
      return Promise.resolve({
        ok: true,
        data: {
          open: true,
          openUntil: null,
          needCode: false,
          codeOk: true,
          styles: self.STYLES,
          models: self.MOCK_MODELS,
          defaultModel: 'gemini-nano-banana-3',
          promptHelper: { enabled: true },
          remainingToday: 180,
          deviceRemaining: 10,
          cooldownSec: 5,
          mode: { text: true, photo: true },
          entries: { helper: mockCode !== 'HELPER_CLOSED', quick: mockCode !== 'QUICK_CLOSED' },
          upload: mockUpload
        }
      });
    }

    var qs = '?action=status&deviceId=' + encodeURIComponent(deviceId);
    if (classCode) {
      qs += '&classCode=' + encodeURIComponent(classCode);
    }
    return this.fetchWithTimeout(CONFIG.BACKEND_URL + qs, { method: 'GET' });
  },

  /**
   * 請求生成 AI 圖片
   * @param {Object} params - { mode, style, prompt, image, imageMime, classCode, modelId }
   * @returns {Promise<{ok: boolean, data?: Object, code?: string, message?: string}>}
   */
  generate: function(params) {
    var self = this;
    var deviceId = this.getDeviceId();

    if (this.isMockMode()) {
      var mockCode = this.getMockErrorCode();
      if (mockCode && self.ERROR_MESSAGES[mockCode]) {
        return new Promise(function(resolve) {
          setTimeout(function() {
            resolve({
              ok: false,
              code: mockCode,
              message: self.ERROR_MESSAGES[mockCode]
            });
          }, 300);
        });
      }

      // 模擬生成等待 2 秒
      return new Promise(function(resolve) {
        setTimeout(function() {
          var styleObj = self.STYLES.find(function(s) { return s.id === params.style; });
          var styleLabel = styleObj ? styleObj.label : params.style;
          var fakeBase64 = ImageHelper.generateMockImageBase64(styleLabel, params.prompt);

          resolve({
            ok: true,
            data: {
              image: fakeBase64,
              mime: 'image/png',
              model: params.modelId || 'gemini-nano-banana-3',
              deviceRemaining: 9,
              remainingToday: 179,
              requestId: 'mock-' + Date.now()
            }
          });
        }, 2000);
      });
    }

    var bodyPayload = {
      action: 'generate',
      deviceId: deviceId,
      classCode: params.classCode || '',
      mode: params.mode || 'text',
      style: params.style,
      prompt: params.prompt,
      entry: params.entry === 'quick' ? 'quick' : 'helper'
    };

    if (params.modelId) {
      bodyPayload.modelId = params.modelId;
    }

    if (params.mode === 'photo') {
      bodyPayload.image = params.image; // 純 Base64
      bodyPayload.imageMime = params.imageMime || 'image/jpeg';
    }

    // POST 一律以 text/plain 避免 CORS preflight 限制
    return this.fetchWithTimeout(CONFIG.BACKEND_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(bodyPayload)
    });
  },

  /**
   * 請求 AI 依挑選關鍵字一鍵生成範例提示詞
   * @param {Object} params - { keywords, level, style, classCode }
   * @returns {Promise<{ok: boolean, data?: { prompt: string, model: string }, code?: string, message?: string}>}
   */
  expandPrompt: function(params) {
    var self = this;
    var deviceId = this.getDeviceId();

    if (this.isMockMode()) {
      var mockCode = this.getMockErrorCode();
      if (mockCode && self.ERROR_MESSAGES[mockCode]) {
        return new Promise(function(resolve) {
          setTimeout(function() {
            resolve({
              ok: false,
              code: mockCode,
              message: self.ERROR_MESSAGES[mockCode]
            });
          }, 250);
        });
      }

      return new Promise(function(resolve) {
        setTimeout(function() {
          var built = (typeof KeywordsUtil !== 'undefined')
            ? KeywordsUtil.buildMockPrompt(params.keywords, params.level)
            : (params.keywords || []).join('、');
          resolve({
            ok: true,
            data: {
              prompt: built,
              model: 'gemini-3.5-flash-lite'
            }
          });
        }, 500);
      });
    }

    var payload = {
      action: 'expandPrompt',
      deviceId: deviceId,
      classCode: params.classCode || '',
      keywords: params.keywords || [],
      level: params.level || 'upper',
      style: params.style || '',
      entry: params.entry === 'quick' ? 'quick' : 'helper'
    };

    return this.fetchWithTimeout(CONFIG.BACKEND_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(payload)
    });
  },

  /**
   * 查詢學生已上傳作品數量與剩餘名額
   * @param {Object} params - { classCode, school, studentName }
   * @returns {Promise<{ok: boolean, data?: { used: Array<number>, remaining: number, max: number }, code?: string, message?: string}>}
   */
  uploadInfo: function(params) {
    var self = this;
    var deviceId = this.getDeviceId();
    params = params || {};

    if (this.isMockMode()) {
      var school = params.school || '';
      if (self.MOCK_UPLOAD_SCHOOLS.indexOf(school) === -1) {
        return Promise.resolve({
          ok: false,
          code: 'BAD_SCHOOL',
          message: self.ERROR_MESSAGES.BAD_SCHOOL
        });
      }
      var normName = self._normalizeMockUploadName(params.studentName || '');
      if (!normName) {
        return Promise.resolve({
          ok: false,
          code: 'BAD_NAME',
          message: self.ERROR_MESSAGES.BAD_NAME
        });
      }
      var max = 3;
      var key = school + '\0' + normName;
      var used = (self._mockUploadStore.byStudent[key] || []).slice().sort(function(a, b) { return a - b; });
      return Promise.resolve({
        ok: true,
        data: {
          used: used,
          remaining: Math.max(0, max - used.length),
          max: max
        }
      });
    }

    var payload = {
      action: 'uploadInfo',
      deviceId: deviceId,
      classCode: params.classCode || '',
      school: params.school || '',
      studentName: params.studentName || ''
    };

    return this.fetchWithTimeout(CONFIG.BACKEND_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(payload)
    });
  },

  /**
   * 上傳學生作品原圖給老師
   * @param {Object} params - { classCode, school, studentName, image, mime, prompt }
   * @returns {Promise<{ok: boolean, data?: { fileName: string, seq: number, remaining: number, max: number }, code?: string, message?: string}>}
   */
  submitWork: function(params) {
    var self = this;
    var deviceId = this.getDeviceId();
    params = params || {};

    if (this.isMockMode()) {
      var mockCode = this.getMockErrorCode();
      var uploadErrorCodes = ['UPLOAD_CLOSED', 'UPLOAD_LIMIT', 'BAD_NAME', 'BAD_SCHOOL', 'IMAGE_EXPIRED', 'DUPLICATE_UPLOAD', 'UPLOAD_DEVICE_LIMIT'];
      if (mockCode && uploadErrorCodes.indexOf(mockCode) !== -1) {
        return new Promise(function(resolve) {
          setTimeout(function() {
            var errMsg = (self.ERROR_MESSAGES[mockCode] || '').replace('{n}', '3');
            resolve({ ok: false, code: mockCode, message: errMsg });
          }, 250);
        });
      }

      return new Promise(function(resolve) {
        setTimeout(function() {
          var school = params.school || '';
          if (self.MOCK_UPLOAD_SCHOOLS.indexOf(school) === -1) {
            resolve({ ok: false, code: 'BAD_SCHOOL', message: self.ERROR_MESSAGES.BAD_SCHOOL });
            return;
          }
          var normName = self._normalizeMockUploadName(params.studentName || '');
          if (!normName) {
            resolve({ ok: false, code: 'BAD_NAME', message: self.ERROR_MESSAGES.BAD_NAME });
            return;
          }
          if (!params.image || typeof params.image !== 'string') {
            resolve({ ok: false, code: 'BAD_REQUEST', message: self.ERROR_MESSAGES.BAD_REQUEST });
            return;
          }
          if (self._mockUploadStore.uploadedImages[params.image]) {
            resolve({ ok: false, code: 'DUPLICATE_UPLOAD', message: self.ERROR_MESSAGES.DUPLICATE_UPLOAD });
            return;
          }

          var max = 3;
          var key = school + '\0' + normName;
          var used = (self._mockUploadStore.byStudent[key] || []).slice();
          var nextSeq = null;
          for (var s = 1; s <= max; s++) {
            if (used.indexOf(s) === -1) {
              nextSeq = s;
              break;
            }
          }
          if (nextSeq === null || used.length >= max) {
            resolve({
              ok: false,
              code: 'UPLOAD_LIMIT',
              message: self.ERROR_MESSAGES.UPLOAD_LIMIT.replace('{n}', String(max))
            });
            return;
          }

          var ext = params.mime === 'image/jpeg' ? 'jpg' : (params.mime === 'image/webp' ? 'webp' : 'png');
          var fileName = school + '_' + normName + '_' + nextSeq + '.' + ext;
          used.push(nextSeq);
          used.sort(function(a, b) { return a - b; });
          self._mockUploadStore.byStudent[key] = used;
          self._mockUploadStore.uploadedImages[params.image] = fileName;
          self._mockUploadStore.records.unshift({
            timestamp: new Date().toISOString(),
            school: school,
            studentName: normName,
            seq: nextSeq,
            fileName: fileName,
            deviceIdShort: deviceId.substring(0, 8),
            fileUrl: 'https://drive.google.com/file/d/mock-' + Date.now() + '/view',
            prompt: params.prompt || ''
          });

          resolve({
            ok: true,
            data: {
              fileName: fileName,
              seq: nextSeq,
              remaining: Math.max(0, max - used.length),
              max: max
            }
          });
        }, 400);
      });
    }

    var payload = {
      action: 'submitWork',
      deviceId: deviceId,
      classCode: params.classCode || '',
      school: params.school || '',
      studentName: params.studentName || '',
      image: params.image || '',
      mime: params.mime || 'image/png',
      prompt: params.prompt || ''
    };

    return this.fetchWithTimeout(CONFIG.BACKEND_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(payload)
    });
  },

  // ==============================================================
  // 老師端 API
  // ==============================================================

  /**
   * 呼叫管理端動作（一律夾帶 adminPassword）
   * @param {string} action
   * @param {Object} extraData
   * @returns {Promise<{ok: boolean, data?: any, code?: string, message?: string}>}
   */
  adminRequest: function(action, extraData) {
    var adminPassword = sessionStorage.getItem('ai_drawing_portal_admin_pw') || '';
    var payload = Object.assign({
      action: action,
      adminPassword: adminPassword
    }, extraData || {});

    if (this.isMockMode()) {
      return this._handleMockAdmin(action, payload);
    }

    return this.fetchWithTimeout(CONFIG.BACKEND_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(payload)
    });
  },
  /**
   * 處理老師端的 Mock 假資料回傳
   */
  _handleMockAdmin: function(action, payload) {
    var self = this;
    if (!payload.adminPassword) {
      return Promise.resolve({ ok: false, code: 'ADMIN_AUTH', message: self.ERROR_MESSAGES.ADMIN_AUTH });
    }

    return new Promise(function(resolve) {
      var mockState = JSON.parse(sessionStorage.getItem('ai_mock_admin_state') || JSON.stringify({
          serviceOpen: true,
          openUntil: null,
          classCode: '4821',
          dailyLimitGlobal: 200,
          dailyLimitPerDevice: 10,
          cooldownSec: 20,
          maxConcurrent: 8,
          provider: 'gemini',
          xaiModel: 'grok-imagine-image',
          xaiQuality: 'low',
          allowedModels: ['gemini-3.1-flash-lite-image', 'gemini-nano-banana-3', 'grok-imagine-image'],
          defaultModel: 'gemini-nano-banana-3',
          promptHelperEnabled: true,
          promptHelperModel: 'gemini-3.5-flash-lite',
          modelCatalog: [
            { id: 'gemini-3.1-flash-lite-image', provider: 'gemini', label: '極速畫家（Gemini Flash Lite）', desc: '速度最快、最省額度，適合練習發想', supportsPhoto: true },
            { id: 'gemini-nano-banana-3', provider: 'gemini', label: '標準畫家（Nano Banana 3）', desc: '2026 年 12 月最新版，課堂預設推薦', supportsPhoto: true },
            { id: 'gemini-nano-banana-2.1', provider: 'gemini', label: '前一代標準畫家（Nano Banana 2.1）', desc: '新版畫不出來時的備用選擇', supportsPhoto: true },
            { id: 'gemini-3-pro-image', provider: 'gemini', label: '細緻畫家（Gemini Pro）', desc: '細節與排版表現佳，較耗額度', supportsPhoto: true },
            { id: 'gemini-3.1-flash-image', provider: 'gemini', label: '舊版標準畫家（即將淘汰）', desc: 'Google 已標示淘汰，建議改用 Nano Banana 3', supportsPhoto: true },
            { id: 'grok-imagine-image', provider: 'xai', label: '創意畫家（xAI Grok）', desc: '風格鮮明、經濟實惠', supportsPhoto: true },
            { id: 'grok-imagine-image-2.0', provider: 'xai', label: '寫實畫家（xAI Grok 2.0）', desc: '寫實與照片改編表現佳', supportsPhoto: true },
            { id: 'gpt-image-2.6-flare', provider: 'openai', label: '靈活畫家（GPT Image 2.6 Flare）', desc: 'OpenAI 較快的版本，適合快速嘗試', supportsPhoto: true },
            { id: 'gpt-image-2.6-sunburst', provider: 'openai', label: '精緻畫家（GPT Image 2.6 Sunburst）', desc: 'OpenAI 細節較多的版本，等待時間較長', supportsPhoto: true }
          ],
          allowPhoto: true,
          helperOpen: true,
          quickOpen: true,
          hasGeminiKey: true,
          hasOpenAIKey: false,
          hasXaiKey: true,
          costPerImageUsd: null,
          blockedDevices: [],
          uploadEnabled: true,
          uploadSchools: ['車城國小', '恆春國小', '牡丹國小'],
          uploadMaxPerStudent: 3,
          uploadFolderName: 'AI燈光畫作品',
          uploadDailyPerDevice: 10,
          uploadFolderUrl: 'https://drive.google.com/drive/folders/mock-upload-folder'
        }));

        // 補齊舊 sessionStorage 狀態缺漏的作品收件欄位
        if (mockState.uploadEnabled === undefined) mockState.uploadEnabled = true;
        if (!Array.isArray(mockState.uploadSchools)) mockState.uploadSchools = ['車城國小', '恆春國小', '牡丹國小'];
        if (!mockState.uploadMaxPerStudent) mockState.uploadMaxPerStudent = 3;
        if (!mockState.uploadFolderName) mockState.uploadFolderName = 'AI燈光畫作品';
        if (!mockState.uploadDailyPerDevice) mockState.uploadDailyPerDevice = 10;
        if (mockState.uploadFolderUrl === undefined) mockState.uploadFolderUrl = 'https://drive.google.com/drive/folders/mock-upload-folder';

        switch (action) {
          case 'admin.login':
            resolve({
              ok: true,
              data: {
                config: mockState,
                stats: {
                  success: 42,
                  failure: 3,
                  blocked: 2,
                  costEstimate: mockState.costPerImageUsd !== null ? 1.26 : null
                }
              }
            });
            break;

          case 'admin.setOpen':
            mockState.serviceOpen = Boolean(payload.open);
            if (payload.open && payload.minutes > 0) {
              mockState.openUntil = new Date(Date.now() + payload.minutes * 60000).toISOString();
            } else {
              mockState.openUntil = null;
            }
            sessionStorage.setItem('ai_mock_admin_state', JSON.stringify(mockState));
            resolve({ ok: true, data: mockState });
            break;

          case 'admin.setConfig':
            var prevFolderName = mockState.uploadFolderName;
            for (var k in payload) {
              if (k !== 'action' && k !== 'adminPassword' && mockState[k] !== undefined) {
                mockState[k] = payload[k];
              }
            }
            if (payload.uploadFolderName !== undefined && payload.uploadFolderName !== prevFolderName) {
              mockState.uploadFolderUrl = null;
            }
            sessionStorage.setItem('ai_mock_admin_state', JSON.stringify(mockState));
            resolve({ ok: true, data: mockState });
            break;

          case 'admin.newClassCode':
            mockState.classCode = String(Math.floor(1000 + Math.random() * 9000));
            sessionStorage.setItem('ai_mock_admin_state', JSON.stringify(mockState));
            resolve({ ok: true, data: { classCode: mockState.classCode } });
            break;

          case 'admin.logs':
            resolve({
              ok: true,
              data: {
                logs: [
                  {
                    timestamp: new Date().toISOString(),
                    deviceIdShort: 'dev-a1b2',
                    mode: 'text',
                    style: 'pixar',
                    prompt: '一隻在森林裡喝水的小鹿',
                    resultCode: 'SUCCESS',
                    durationMs: 3120,
                    provider: 'gemini',
                    model: 'gemini-nano-banana-3',
                    errorDetail: ''
                  },
                  {
                    timestamp: new Date(Date.now() - 60000).toISOString(),
                    deviceIdShort: 'dev-c3d4',
                    mode: 'photo',
                    style: 'watercolor',
                    prompt: '變成水彩畫像',
                    resultCode: 'SUCCESS',
                    durationMs: 4210,
                    provider: 'xai',
                    model: 'grok-imagine-image',
                    errorDetail: ''
                  },
                  {
                    timestamp: new Date(Date.now() - 120000).toISOString(),
                    deviceIdShort: 'dev-e5f6',
                    mode: 'text',
                    style: 'anime',
                    prompt: '壞壞的詞句',
                    resultCode: 'BLOCKED_PROMPT',
                    durationMs: 45,
                    provider: 'gemini',
                    model: 'gemini-nano-banana-3',
                    errorDetail: 'Blocked keyword in prompt'
                  }
                ]
              }
            });
            break;

          case 'admin.blockDevice':
            var dev = String(payload.deviceId || '').substring(0, 8);
            if (mockState.blockedDevices.indexOf(dev) === -1) {
              mockState.blockedDevices.push(dev);
            }
            sessionStorage.setItem('ai_mock_admin_state', JSON.stringify(mockState));
            resolve({ ok: true, data: { blockedDevices: mockState.blockedDevices } });
            break;

          case 'admin.unblockDevice':
            var unDev = String(payload.deviceId || '').substring(0, 8);
            mockState.blockedDevices = mockState.blockedDevices.filter(function(d) { return d !== unDev; });
            sessionStorage.setItem('ai_mock_admin_state', JSON.stringify(mockState));
            resolve({ ok: true, data: { blockedDevices: mockState.blockedDevices } });
            break;

          case 'admin.stats':
            resolve({
              ok: true,
              data: {
                success: 42,
                failure: 3,
                blocked: 2,
                costEstimate: mockState.costPerImageUsd !== null ? 1.26 : null
              }
            });
            break;

          case 'admin.uploads':
            var uLimit = Math.min(200, Math.max(1, parseInt(payload.limit || 100, 10) || 100));
            var allRecs = self._mockUploadStore.records || [];
            var counts = {};
            for (var ri = 0; ri < allRecs.length; ri++) {
              var schName = allRecs[ri].school;
              if (schName) counts[schName] = (counts[schName] || 0) + 1;
            }
            resolve({
              ok: true,
              data: {
                items: allRecs.slice(0, uLimit),
                countsBySchool: counts,
                folderUrl: mockState.uploadFolderUrl || null
              }
            });
            break;

          default:
            resolve({ ok: false, code: 'BAD_REQUEST', message: self.ERROR_MESSAGES.BAD_REQUEST });
            break;
        }
      });
  }
};
