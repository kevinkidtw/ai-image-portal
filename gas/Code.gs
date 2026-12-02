// gas/Code.gs — Web App 入口路由與 generate 流程
// 嚴格落實 PLAN.md 第 4-2 節限額與鎖定機制

/**
 * 處理 HTTP GET 請求
 * 主要提供學生端 status 狀態查詢
 */
function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = params.action || 'status';

    if (action === 'status') {
      var config = Store.getConfig();
      var dateKey = Logic.dateKeyTaipei(new Date(), function(d) {
        return Utilities.formatDate(d, 'Asia/Taipei', 'yyyyMMdd');
      });

      var deviceId = params.deviceId ? String(params.deviceId).trim() : '';
      if (deviceId) {
        if (deviceId.length < 8 || deviceId.length > 64 || !/^[A-Za-z0-9-]+$/.test(deviceId)) {
          return createJsonResponse({
            ok: false,
            code: 'BAD_REQUEST',
            message: Logic.ERROR_MESSAGES.BAD_REQUEST
          });
        }
      }
      var classCode = params.classCode || '';
      var state = Store.getState(deviceId, dateKey);


      var isOpen = config.serviceOpen;
      if (isOpen && config.openUntil) {
        var untilTime = new Date(config.openUntil).getTime();
        if (Date.now() >= untilTime) {
          isOpen = false;
        }
      }

      var needCode = Boolean(config.classCode && config.classCode.trim() !== '');
      var codeOk = true;
      if (needCode) {
        codeOk = (classCode.trim() === config.classCode.trim());
      }

      var styles = [];
      for (var i = 0; i < Logic.STYLES.length; i++) {
        var s = Logic.STYLES[i];
        if (s.id === 'free') continue;
        styles.push({ id: s.id, label: s.label, emoji: s.emoji });
      }

      var remainingToday = Math.max(0, config.dailyLimitGlobal - state.dailyGlobalCount);
      var deviceRemaining = Math.max(0, config.dailyLimitPerDevice - state.deviceDailyCount);
      var models = Logic.getAvailableModels(config);
      var defaultModel = (config.defaultModel && models.some(function(m) { return m.id === config.defaultModel; }))
        ? config.defaultModel
        : (models.length > 0 ? models[0].id : '');
      var hasPromptHelperKey = Boolean(config.geminiApiKey && config.geminiApiKey.trim() !== '');

      return createJsonResponse({
        ok: true,
        data: {
          open: isOpen,
          openUntil: config.openUntil,
          needCode: needCode,
          codeOk: codeOk,
          styles: styles,
          models: models,
          defaultModel: defaultModel,
          promptHelper: {
            enabled: Boolean(config.promptHelperEnabled && hasPromptHelperKey)
          },
          remainingToday: remainingToday,
          deviceRemaining: deviceRemaining,
          cooldownSec: config.cooldownSec,
          mode: {
            text: true,
            photo: config.allowPhoto
          },
          entries: {
            helper: Logic.isEntryOpen(config, 'helper'),
            quick: Logic.isEntryOpen(config, 'quick')
          },
          upload: {
            enabled: Boolean(config.uploadEnabled),
            schools: Array.isArray(config.uploadSchools) ? config.uploadSchools : [],
            maxPerStudent: config.uploadMaxPerStudent
          }
        }
      });
    }

    return createJsonResponse({
      ok: false,
      code: 'BAD_REQUEST',
      message: Logic.ERROR_MESSAGES.BAD_REQUEST
    });
  } catch (err) {
    console.error('doGet error: ' + err.stack);
    return createJsonResponse({
      ok: false,
      code: 'PROVIDER_ERROR',
      message: Logic.ERROR_MESSAGES.PROVIDER_ERROR
    });
  }
}

/**
 * 處理 HTTP POST 請求
 * 支援 generate 生圖動作與 admin.* 老師端管理動作
 */
function doPost(e) {
  var startTime = Date.now();
  var body = {};

  try {
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
  } catch (parseErr) {
    return createJsonResponse({
      ok: false,
      code: 'BAD_REQUEST',
      message: Logic.ERROR_MESSAGES.BAD_REQUEST
    });
  }

  var action = body.action || 'generate';

  // 老師端管理動作路由
  if (action.indexOf('admin.') === 0) {
    try {
      var adminConfig = Store.getConfig();
      var adminDateKey = Logic.dateKeyTaipei(new Date(), function(d) {
        return Utilities.formatDate(d, 'Asia/Taipei', 'yyyyMMdd');
      });
      var adminResult = Admin.handleAction(action, body, adminConfig, adminDateKey);
      return createJsonResponse(adminResult);
    } catch (adminErr) {
      console.error('Admin action error: ' + adminErr.stack);
      return createJsonResponse({
        ok: false,
        code: 'PROVIDER_ERROR',
        message: Logic.ERROR_MESSAGES.PROVIDER_ERROR
      });
    }
  }

  // 學生端生圖流程 (action === 'generate')
  if (action === 'generate') {
    return handleGenerate(body, startTime);
  }

  // 學生端關鍵字一鍵生成範例提示詞 (action === 'expandPrompt')
  if (action === 'expandPrompt') {
    return handleExpandPrompt(body, startTime);
  }

  // 學生端查詢作品上傳狀態 (action === 'uploadInfo')
  if (action === 'uploadInfo') {
    return handleUploadInfo(body);
  }

  // 學生端上傳作品給老師 (action === 'submitWork')
  if (action === 'submitWork') {
    return handleSubmitWork(body);
  }

  return createJsonResponse({
    ok: false,
    code: 'BAD_REQUEST',
    message: Logic.ERROR_MESSAGES.BAD_REQUEST
  });
}

/**
 * 嚴格依照 PLAN.md 第 4-2 節實作之 generate 流程
 * @param {Object} body
 * @param {number} startTime
 */
function handleGenerate(body, startTime) {
  var lock = LockService.getScriptLock();
  var requestTimestamp = null;
  var preHeld = false;
  var resultCode = 'UNKNOWN';
  var errorDetail = '';
  var dateKey = '';
  var config = null;
  var previousLastRequestTime = 0;
  var selectedModel = null;
  var usedProvider = '';
  var usedModel = '';

  try {
    // 步驟 1: 驗證欄位（長度、mode、style 白名單、圖片大小 ≤ 4 MB base64）
    var valRes = Logic.validateRequest(body);
    if (!valRes.valid) {
      resultCode = 'BAD_REQUEST';
      errorDetail = valRes.error || 'BAD_REQUEST';
      return createJsonResponse({
        ok: false,
        code: 'BAD_REQUEST',
        message: Logic.ERROR_MESSAGES.BAD_REQUEST
      });
    }

    // 步驟 2: 本地關鍵字過濾 → BLOCKED_PROMPT（這一步不扣額度）
    if (Logic.checkBlocked(body.prompt)) {
      resultCode = 'BLOCKED_PROMPT';
      errorDetail = 'Blocked keyword in prompt';
      return createJsonResponse({
        ok: false,
        code: 'BLOCKED_PROMPT',
        message: Logic.ERROR_MESSAGES.BLOCKED_PROMPT
      });
    }

    // 步驟 3: ── 取得 LockService.getScriptLock()，tryLock(10000)，拿不到回 BUSY ──
    // [鎖取得點 1]
    var acquiredFirstLock = lock.tryLock(10000);
    if (!acquiredFirstLock) {
      resultCode = 'BUSY';
      errorDetail = 'Lock acquisition timed out';
      return createJsonResponse({
        ok: false,
        code: 'BUSY',
        message: Logic.ERROR_MESSAGES.BUSY
      });
    }

    try {
      // 步驟 4: 讀取設定與計數 → 驗證模型白名單 → 呼叫 Logic.decideQuota(state, config, now) 純函式
      config = Store.getConfig();
      dateKey = Logic.dateKeyTaipei(new Date(), function(d) {
        return Utilities.formatDate(d, 'Asia/Taipei', 'yyyyMMdd');
      });

      // 學生入口開關：老師可分別開放「生圖小幫手」與「快速生圖室」
      if (!Logic.isEntryOpen(config, body.entry)) {
        resultCode = 'ENTRY_CLOSED';
        errorDetail = 'Entry closed: ' + String(body.entry || 'helper').substring(0, 16);
        return createJsonResponse({
          ok: false,
          code: 'ENTRY_CLOSED',
          message: Logic.ERROR_MESSAGES.ENTRY_CLOSED
        });
      }

      var modelRes = Logic.resolveSelectedModel(body.modelId, config);
      if (!modelRes.valid) {
        resultCode = 'BAD_REQUEST';
        errorDetail = modelRes.error || 'Model not allowed';
        return createJsonResponse({
          ok: false,
          code: 'BAD_REQUEST',
          message: Logic.ERROR_MESSAGES.BAD_REQUEST
        });
      }
      selectedModel = modelRes.model;
      usedProvider = selectedModel.provider;
      usedModel = selectedModel.id;

      var state = Store.getState(body.deviceId, dateKey);
      state.inputClassCode = body.classCode || '';
      previousLastRequestTime = state.lastDeviceRequestTime || 0;
      var now = Date.now();
      var quotaRes = Logic.decideQuota(state, config, now);

      if (!quotaRes.allowed) {
        resultCode = quotaRes.code;
        errorDetail = quotaRes.message || quotaRes.code;
        return createJsonResponse({
          ok: false,
          code: quotaRes.code,
          message: quotaRes.message
        });
      }


      // 步驟 5: 允許 → 「先預扣」：全班計數 +1、裝置計數 +1、寫入冷卻時間、in-flight +1
      requestTimestamp = quotaRes.requestTimestamp;
      Store.saveQuotaPreHold(quotaRes.nextState, dateKey);
      preHeld = true;
    } finally {
      // 步驟 6: ── 釋放鎖 ── ★呼叫 AI 期間絕對不能持有鎖
      // [鎖釋放點 1]
      lock.releaseLock();
    }

    // 步驟 7: 呼叫 AI（UrlFetchApp，muteHttpExceptions: true）
    var fullPrompt = Logic.buildPrompt(body.style, body.prompt, body.mode);
    var parseRes = null;

    if (usedProvider === 'openai') {
      var blobBuilder = function(b64, mime, filename) {
        var decoded = Utilities.base64Decode(b64);
        return Utilities.newBlob(decoded, mime, filename);
      };
      var openAiReq = Providers.buildOpenAIRequest(config.openaiApiKey, usedModel, {
        prompt: fullPrompt,
        mode: body.mode,
        image: body.image,
        imageMime: body.imageMime,
        quality: config.openaiQuality
      }, blobBuilder);

      var openAiHttpResp = Providers.fetchWithProvider(openAiReq, function(url, opt) {
        return UrlFetchApp.fetch(url, opt);
      });
      parseRes = Providers.parseOpenAIResponse(openAiHttpResp.getContentText());
    } else if (usedProvider === 'xai') {
      var xaiReq = Providers.buildXAIRequest(config.xaiApiKey, usedModel, {
        prompt: fullPrompt,
        mode: body.mode,
        image: body.image,
        imageMime: body.imageMime,
        quality: config.xaiQuality
      });

      var xaiHttpResp = Providers.fetchWithProvider(xaiReq, function(url, opt) {
        return UrlFetchApp.fetch(url, opt);
      });
      parseRes = Providers.parseXAIResponse(xaiHttpResp.getContentText());
    } else {
      // 預設 Gemini
      var geminiReq = Providers.buildGeminiRequest(config.geminiApiKey, usedModel, {
        prompt: fullPrompt,
        mode: body.mode,
        image: body.image,
        imageMime: body.imageMime
      });

      var geminiHttpResp = Providers.fetchWithProvider(geminiReq, function(url, opt) {
        return UrlFetchApp.fetch(url, opt);
      });
      parseRes = Providers.parseGeminiResponse(geminiHttpResp.getContentText());
    }

    // 步驟 8: 判斷生成結果
    if (parseRes && parseRes.ok && parseRes.image) {
      resultCode = 'SUCCESS';

      // 記錄生成圖片指紋至 ScriptCache（TTL 6 小時 = 21600 秒，供後續作品上傳驗證用；此動作不需持有鎖）
      try {
        var genImgHex = computeSha256Hex(parseRes.image);
        CacheService.getScriptCache().put('genimg_' + genImgHex, '1', 21600);
      } catch (fpErr) {
        console.warn('record generated image fingerprint failed: ' + fpErr.message);
      }

      var latestState = Store.getState(body.deviceId, dateKey);
      var devRemain = Math.max(0, config.dailyLimitPerDevice - latestState.deviceDailyCount);
      var globRemain = Math.max(0, config.dailyLimitGlobal - latestState.dailyGlobalCount);

      return createJsonResponse({
        ok: true,
        data: {
          image: parseRes.image,
          mime: parseRes.mime || 'image/png',
          model: usedModel,
          deviceRemaining: devRemain,
          remainingToday: globRemain,
          requestId: String(requestTimestamp || Date.now())
        }
      });
    }

    // 供應商錯誤或安全阻擋處理
    if (parseRes && parseRes.code === 'SAFETY_BLOCKED') {
      resultCode = 'SAFETY_BLOCKED';
      errorDetail = parseRes.reason || parseRes.error || 'Safety blocked';
      // 安全阻擋 → 不退還（避免學生一直試不當內容）
      return createJsonResponse({
        ok: false,
        code: 'SAFETY_BLOCKED',
        message: Logic.ERROR_MESSAGES.SAFETY_BLOCKED
      });
    }

    // 供應商錯誤／逾時 → 再拿鎖「退還」剛才預扣的額度
    resultCode = 'PROVIDER_ERROR';
    errorDetail = (parseRes && (parseRes.error || parseRes.reason)) ? (parseRes.error || parseRes.reason) : 'Provider error';
    if (preHeld) {
      // [鎖取得點 2]
      if (lock.tryLock(10000)) {
        try {
          var currStateForRefund = Store.getState(body.deviceId, dateKey);
          Store.refundQuota(currStateForRefund, dateKey, previousLastRequestTime);
        } finally {
          // [鎖釋放點 2]
          lock.releaseLock();
        }
      }
    }

    return createJsonResponse({
      ok: false,
      code: 'PROVIDER_ERROR',
      message: Logic.ERROR_MESSAGES.PROVIDER_ERROR
    });

  } catch (unexpectedErr) {
    console.error('generate exception: ' + unexpectedErr.stack);
    resultCode = 'PROVIDER_ERROR';
    errorDetail = unexpectedErr.message || String(unexpectedErr);

    // 例外情況下退還預扣額度
    if (preHeld && dateKey) {
      // [鎖取得點 3]
      if (lock.tryLock(10000)) {
        try {
          var currStateErr = Store.getState(body.deviceId, dateKey);
          Store.refundQuota(currStateErr, dateKey, previousLastRequestTime);
        } finally {
          // [鎖釋放點 3]
          lock.releaseLock();
        }
      }
    }

    return createJsonResponse({
      ok: false,
      code: 'PROVIDER_ERROR',
      message: Logic.ERROR_MESSAGES.PROVIDER_ERROR
    });

  } finally {
    // 步驟 9: finally：拿鎖把 in-flight -1（releaseInFlight）；寫一筆紀錄到試算表
    if (requestTimestamp) {
      // [鎖取得點 4]
      if (lock.tryLock(10000)) {
        try {
          var currStateFinally = Store.getState(body.deviceId, dateKey);
          Store.releaseInFlight(currStateFinally, requestTimestamp);
        } finally {
          // [鎖釋放點 4]
          lock.releaseLock();
        }
      }
    }

    // 被提早擋下的請求（BAD_REQUEST、BLOCKED_PROMPT、BUSY）還沒讀過設定，這裡補讀，確保老師看得到
    if (!config) {
      try { config = Store.getConfig(); } catch (cfgErr) { config = null; }
    }
    if (config && config.logSheetId) {
      Store.logRequest({
        timestamp: new Date().toISOString(),
        deviceId: body.deviceId,
        mode: body.mode,
        style: body.style,
        prompt: body.prompt,
        resultCode: resultCode,
        durationMs: Date.now() - startTime,
        provider: usedProvider || config.provider,
        errorDetail: errorDetail,
        model: usedModel
      }, config.logSheetId);
    }
  }
}

/**
 * 處理學生關鍵字一鍵生成範例提示詞請求 (action === 'expandPrompt')
 * 使用老師預先設定的輕量文字模型，不扣除生圖次數
 * @param {Object} body
 * @param {number} startTime
 */
function handleExpandPrompt(body, startTime) {
  var lock = LockService.getScriptLock();
  var resultCode = 'UNKNOWN';
  var errorDetail = '';
  var dateKey = '';
  var config = null;
  var usedModel = '';
  var keywordsText = '';

  try {
    // 步驟 1: 驗證欄位
    var valRes = Logic.validateExpandPromptRequest(body);
    if (!valRes.valid) {
      resultCode = 'BAD_REQUEST';
      errorDetail = valRes.error || 'BAD_REQUEST';
      return createJsonResponse({
        ok: false,
        code: 'BAD_REQUEST',
        message: Logic.ERROR_MESSAGES.BAD_REQUEST
      });
    }

    keywordsText = valRes.keywords.join('、');

    // 步驟 2: 本地關鍵字安全過濾
    for (var k = 0; k < valRes.keywords.length; k++) {
      if (Logic.checkBlocked(valRes.keywords[k])) {
        resultCode = 'BLOCKED_PROMPT';
        errorDetail = 'Blocked keyword in expandPrompt';
        return createJsonResponse({
          ok: false,
          code: 'BLOCKED_PROMPT',
          message: Logic.ERROR_MESSAGES.BLOCKED_PROMPT
        });
      }
    }

    // 步驟 3: 取得鎖檢查開放狀態、通行碼、開關與提示詞小幫手獨立限額
    var acquired = lock.tryLock(10000);
    if (!acquired) {
      resultCode = 'BUSY';
      errorDetail = 'Lock acquisition timed out';
      return createJsonResponse({
        ok: false,
        code: 'BUSY',
        message: Logic.ERROR_MESSAGES.BUSY
      });
    }

    try {
      config = Store.getConfig();
      dateKey = Logic.dateKeyTaipei(new Date(), function(d) {
        return Utilities.formatDate(d, 'Asia/Taipei', 'yyyyMMdd');
      });

      if (config.serviceOpen !== true || !config.promptHelperEnabled) {
        resultCode = 'CLOSED';
        errorDetail = 'Service or promptHelper closed';
        return createJsonResponse({
          ok: false,
          code: 'CLOSED',
          message: Logic.ERROR_MESSAGES.CLOSED
        });
      }

      if (config.openUntil) {
        var untilTs = new Date(config.openUntil).getTime();
        if (!isNaN(untilTs) && Date.now() >= untilTs) {
          resultCode = 'CLOSED';
          errorDetail = 'OPEN_UNTIL expired';
          return createJsonResponse({
            ok: false,
            code: 'CLOSED',
            message: Logic.ERROR_MESSAGES.CLOSED
          });
        }
      }

      if (!Logic.isEntryOpen(config, body.entry)) {
        resultCode = 'ENTRY_CLOSED';
        errorDetail = 'Entry closed: ' + String(body.entry || 'helper').substring(0, 16);
        return createJsonResponse({
          ok: false,
          code: 'ENTRY_CLOSED',
          message: Logic.ERROR_MESSAGES.ENTRY_CLOSED
        });
      }

      var devShort = String(body.deviceId || '').substring(0, 8);
      if (devShort && (config.blockedDevices || []).indexOf(devShort) !== -1) {
        resultCode = 'DEVICE_BLOCKED';
        errorDetail = 'Device blocked';
        return createJsonResponse({
          ok: false,
          code: 'DEVICE_BLOCKED',
          message: Logic.ERROR_MESSAGES.DEVICE_BLOCKED
        });
      }

      var configuredCode = (config.classCode !== undefined && config.classCode !== null ? config.classCode : '').toString().trim();
      if (configuredCode !== '') {
        var inputCode = (body.classCode !== undefined && body.classCode !== null ? body.classCode : '').toString().trim();
        if (inputCode !== configuredCode) {
          resultCode = 'BAD_CODE';
          errorDetail = 'Invalid classCode';
          return createJsonResponse({
            ok: false,
            code: 'BAD_CODE',
            message: Logic.ERROR_MESSAGES.BAD_CODE
          });
        }
      }

      if (!config.geminiApiKey || config.geminiApiKey.trim() === '') {
        resultCode = 'PROVIDER_ERROR';
        errorDetail = 'Missing GEMINI_API_KEY for promptHelper';
        return createJsonResponse({
          ok: false,
          code: 'PROVIDER_ERROR',
          message: Logic.ERROR_MESSAGES.PROVIDER_ERROR
        });
      }

      var now = Date.now();
      var helperState = Store.getPromptHelperState(body.deviceId, dateKey);
      var cooldownSec = typeof config.promptHelperCooldownSec === 'number' ? config.promptHelperCooldownSec : 5;
      if (helperState.lastRequestTime && cooldownSec > 0) {
        var elapsedSec = (now - helperState.lastRequestTime) / 1000;
        if (elapsedSec < cooldownSec) {
          var remSec = Math.ceil(cooldownSec - elapsedSec);
          resultCode = 'COOLDOWN';
          errorDetail = 'Prompt helper cooldown';
          return createJsonResponse({
            ok: false,
            code: 'COOLDOWN',
            message: Logic.ERROR_MESSAGES.COOLDOWN.replace('{n}', remSec)
          });
        }
      }

      var dailyMax = typeof config.promptHelperDailyPerDevice === 'number' ? config.promptHelperDailyPerDevice : 30;
      if (helperState.deviceDailyCount >= dailyMax) {
        resultCode = 'DEVICE_LIMIT';
        errorDetail = 'Prompt helper device limit reached';
        return createJsonResponse({
          ok: false,
          code: 'DEVICE_LIMIT',
          message: Logic.ERROR_MESSAGES.DEVICE_LIMIT.replace('{n}', dailyMax)
        });
      }

      usedModel = config.promptHelperModel || 'gemini-3.5-flash-lite';
      Store.savePromptHelperUsage(body.deviceId, dateKey, helperState.deviceDailyCount + 1, now);
    } finally {
      // ★呼叫 AI 期間絕對不能持有鎖
      lock.releaseLock();
    }

    // 步驟 4: 呼叫文字模型生成範例提示詞
    var styleLabel = '';
    if (body.style) {
      for (var sIdx = 0; sIdx < Logic.STYLES.length; sIdx++) {
        if (Logic.STYLES[sIdx].id === body.style) {
          styleLabel = Logic.STYLES[sIdx].label;
          break;
        }
      }
    }

    var instruction = Logic.buildExpandPromptInstruction(valRes.keywords, valRes.level, styleLabel);
    var textReq = Providers.buildGeminiTextRequest(config.geminiApiKey, usedModel, {
      prompt: instruction
    });
    var textHttpResp = Providers.fetchWithProvider(textReq, function(url, opt) {
      return UrlFetchApp.fetch(url, opt);
    });
    var parseRes = Providers.parseGeminiTextResponse(textHttpResp.getContentText());

    // 步驟 5: 清理與安全覆核結果
    if (parseRes && parseRes.ok && parseRes.text) {
      var cleanText = String(parseRes.text).replace(/[<>]/g, '').trim();
      var maxLenMap = { middle: 120, upper: 300, junior: 600 };
      var maxLen = maxLenMap[valRes.level] || 300;
      if (cleanText.length > maxLen) {
        cleanText = cleanText.substring(0, maxLen).trim();
      }

      if (!cleanText || Logic.checkBlocked(cleanText)) {
        resultCode = 'SAFETY_BLOCKED';
        errorDetail = 'Generated prompt blocked by safety check';
        return createJsonResponse({
          ok: false,
          code: 'SAFETY_BLOCKED',
          message: Logic.ERROR_MESSAGES.SAFETY_BLOCKED
        });
      }

      resultCode = 'SUCCESS';
      return createJsonResponse({
        ok: true,
        data: {
          prompt: cleanText,
          model: usedModel
        }
      });
    }

    if (parseRes && parseRes.code === 'SAFETY_BLOCKED') {
      resultCode = 'SAFETY_BLOCKED';
      errorDetail = parseRes.reason || parseRes.error || 'Safety blocked';
      return createJsonResponse({
        ok: false,
        code: 'SAFETY_BLOCKED',
        message: Logic.ERROR_MESSAGES.SAFETY_BLOCKED
      });
    }

    resultCode = 'PROVIDER_ERROR';
    errorDetail = (parseRes && (parseRes.error || parseRes.reason)) ? (parseRes.error || parseRes.reason) : 'Provider error';
    return createJsonResponse({
      ok: false,
      code: 'PROVIDER_ERROR',
      message: Logic.ERROR_MESSAGES.PROVIDER_ERROR
    });

  } catch (err) {
    console.error('expandPrompt exception: ' + err.stack);
    resultCode = 'PROVIDER_ERROR';
    errorDetail = err.message || String(err);
    return createJsonResponse({
      ok: false,
      code: 'PROVIDER_ERROR',
      message: Logic.ERROR_MESSAGES.PROVIDER_ERROR
    });
  } finally {
    if (!config) {
      try { config = Store.getConfig(); } catch (cfgErr) { config = null; }
    }
    if (config && config.logSheetId) {
      Store.logRequest({
        timestamp: new Date().toISOString(),
        deviceId: body.deviceId,
        mode: 'prompt_helper',
        style: body.style || '',
        prompt: keywordsText || '',
        resultCode: resultCode,
        durationMs: Date.now() - startTime,
        provider: 'gemini',
        errorDetail: errorDetail,
        model: usedModel || config.promptHelperModel || 'gemini-3.5-flash-lite'
      }, config.logSheetId);
    }
  }
}


/**
 * 計算字串的 SHA-256 十六進位摘要（小寫 64 字元）
 * @param {string} str
 * @returns {string}
 */
function computeSha256Hex(str) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(str), Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < digest.length; i++) {
    var b = digest[i];
    if (b < 0) b += 256;
    var bh = b.toString(16);
    if (bh.length === 1) bh = '0' + bh;
    hex += bh;
  }
  return hex;
}

/**
 * 作品上傳共通檢查（uploadInfo 與 submitWork 共用）
 * 檢查順序：UPLOAD_ENABLED → 通行碼 → 被封鎖裝置 → deviceId 格式 → 學校 → 姓名
 * @param {Object} body
 * @param {Object} config
 * @returns {{ok: boolean, code?: string, message?: string, school?: string, studentName?: string, deviceId?: string}}
 */
function validateUploadCommon(body, config) {
  if (!body || typeof body !== 'object') {
    return { ok: false, code: 'BAD_REQUEST', message: Logic.ERROR_MESSAGES.BAD_REQUEST };
  }

  // 1. 檢查是否開放上傳
  if (config.uploadEnabled !== true) {
    return { ok: false, code: 'UPLOAD_CLOSED', message: Logic.ERROR_MESSAGES.UPLOAD_CLOSED };
  }

  // 2. 通行碼檢查（沿用 generate 邏輯）
  var configuredClassCode = (config.classCode !== undefined && config.classCode !== null ? config.classCode : '').toString().trim();
  if (configuredClassCode !== '') {
    var inputCode = (body.classCode !== undefined && body.classCode !== null ? body.classCode : '').toString().trim();
    if (inputCode !== configuredClassCode) {
      return { ok: false, code: 'BAD_CODE', message: Logic.ERROR_MESSAGES.BAD_CODE };
    }
  }

  // 3. 檢查被封鎖裝置（以及 deviceId 基本格式）
  var devId = (body.deviceId !== undefined && body.deviceId !== null) ? String(body.deviceId) : '';
  var devShort = devId.substring(0, 8);
  if (devShort && (config.blockedDevices || []).indexOf(devShort) !== -1) {
    return { ok: false, code: 'DEVICE_BLOCKED', message: Logic.ERROR_MESSAGES.DEVICE_BLOCKED };
  }
  if (!devId || !/^[A-Za-z0-9-]{8,64}$/.test(devId)) {
    return { ok: false, code: 'BAD_REQUEST', message: Logic.ERROR_MESSAGES.BAD_REQUEST };
  }

  // 4. 學校驗證
  if (!Logic.validateUploadSchool(body.school, config.uploadSchools)) {
    return { ok: false, code: 'BAD_SCHOOL', message: Logic.ERROR_MESSAGES.BAD_SCHOOL };
  }

  // 5. 姓名正規化與驗證
  var normalizedName = Logic.normalizeUploadName(body.studentName);
  if (!normalizedName) {
    return { ok: false, code: 'BAD_NAME', message: Logic.ERROR_MESSAGES.BAD_NAME };
  }

  return {
    ok: true,
    school: body.school,
    studentName: normalizedName,
    deviceId: devId
  };
}

/**
 * 學生端查詢自己已上傳幾張作品 (action === 'uploadInfo')
 * 不會主動建立新資料夾
 * @param {Object} body
 */
function handleUploadInfo(body) {
  try {
    var config = Store.getConfig();
    var check = validateUploadCommon(body, config);
    if (!check.ok) {
      return createJsonResponse({
        ok: false,
        code: check.code,
        message: check.message
      });
    }

    var existingNames = [];
    if (config.uploadFolderId && typeof DriveApp !== 'undefined') {
      try {
        var rootFolder = DriveApp.getFolderById(config.uploadFolderId);
        if (rootFolder && (typeof rootFolder.isTrashed !== 'function' || !rootFolder.isTrashed())) {
          var schoolFolder = Store.findSchoolFolder(rootFolder, check.school);
          if (schoolFolder) {
            existingNames = Store.listActiveFileNamesInFolder(
              schoolFolder,
              check.school + '_' + check.studentName + '_'
            );
          }
        }
      } catch (driveErr) {
        console.warn('uploadInfo drive lookup failed: ' + driveErr.message);
      }
    }

    var seqInfo = Logic.nextUploadSeq(existingNames, check.school, check.studentName, config.uploadMaxPerStudent);
    var remaining = Math.max(0, config.uploadMaxPerStudent - seqInfo.used.length);

    return createJsonResponse({
      ok: true,
      data: {
        used: seqInfo.used,
        remaining: remaining,
        max: config.uploadMaxPerStudent
      }
    });
  } catch (err) {
    console.error('uploadInfo exception: ' + err.stack);
    return createJsonResponse({
      ok: false,
      code: 'PROVIDER_ERROR',
      message: Logic.ERROR_MESSAGES.PROVIDER_ERROR
    });
  }
}

/**
 * 學生端上傳作品給老師 (action === 'submitWork')
 * 儲存原始生成圖（無浮水印）至老師的 Google 雲端硬碟收件資料夾
 * @param {Object} body
 */
function handleSubmitWork(body) {
  var lock = LockService.getScriptLock();
  try {
    var config = Store.getConfig();
    var check = validateUploadCommon(body, config);
    if (!check.ok) {
      return createJsonResponse({
        ok: false,
        code: check.code,
        message: check.message
      });
    }

    // 選填 prompt 驗證（≤ 600 字）
    var promptText = '';
    if (body.prompt !== undefined && body.prompt !== null) {
      if (typeof body.prompt !== 'string' || body.prompt.length > 600) {
        return createJsonResponse({
          ok: false,
          code: 'BAD_REQUEST',
          message: Logic.ERROR_MESSAGES.BAD_REQUEST
        });
      }
      promptText = body.prompt;
    }

    // 圖片格式、魔術字元與大小驗證
    var imgVal = Logic.validateUploadImage(body.image, body.mime);
    if (!imgVal.valid) {
      return createJsonResponse({
        ok: false,
        code: imgVal.code || 'BAD_REQUEST',
        message: Logic.ERROR_MESSAGES.BAD_REQUEST
      });
    }

    var imgHex = computeSha256Hex(body.image);
    var cache = CacheService.getScriptCache();

    // 必須是本系統於 6 小時內生成的圖片
    if (!cache.get('genimg_' + imgHex)) {
      return createJsonResponse({
        ok: false,
        code: 'IMAGE_EXPIRED',
        message: Logic.ERROR_MESSAGES.IMAGE_EXPIRED
      });
    }

    // 防止同一張圖重複上傳
    if (cache.get('upimg_' + imgHex)) {
      return createJsonResponse({
        ok: false,
        code: 'DUPLICATE_UPLOAD',
        message: Logic.ERROR_MESSAGES.DUPLICATE_UPLOAD
      });
    }

    var dateKey = Logic.dateKeyTaipei(new Date(), function(d) {
      return Utilities.formatDate(d, 'Asia/Taipei', 'yyyyMMdd');
    });

    // 每台裝置每日上傳次數檢查
    var devUploadCount = Store.getUploadDeviceDailyCount(check.deviceId, dateKey);
    if (devUploadCount >= config.uploadDailyPerDevice) {
      return createJsonResponse({
        ok: false,
        code: 'UPLOAD_DEVICE_LIMIT',
        message: Logic.ERROR_MESSAGES.UPLOAD_DEVICE_LIMIT
      });
    }

    // 取得 ScriptLock，確保序號分配、建檔與上限檢查具原子性
    if (!lock.tryLock(10000)) {
      return createJsonResponse({
        ok: false,
        code: 'BUSY',
        message: Logic.ERROR_MESSAGES.BUSY
      });
    }

    var fileName = '';
    var assignedSeq = null;
    var remaining = 0;
    var createdFileUrl = '';

    try {
      // 鎖內再次確認防並發重複上傳與裝置上限
      if (cache.get('upimg_' + imgHex)) {
        return createJsonResponse({
          ok: false,
          code: 'DUPLICATE_UPLOAD',
          message: Logic.ERROR_MESSAGES.DUPLICATE_UPLOAD
        });
      }

      var latestDevCount = Store.getUploadDeviceDailyCount(check.deviceId, dateKey);
      if (latestDevCount >= config.uploadDailyPerDevice) {
        return createJsonResponse({
          ok: false,
          code: 'UPLOAD_DEVICE_LIMIT',
          message: Logic.ERROR_MESSAGES.UPLOAD_DEVICE_LIMIT
        });
      }

      var latestConfig = Store.getConfig();
      var rootFolder = Store.getOrCreateUploadRoot(latestConfig);
      var schoolFolder = Store.getOrCreateSchoolFolder(rootFolder, check.school);
      var existingNames = Store.listActiveFileNamesInFolder(
        schoolFolder,
        check.school + '_' + check.studentName + '_'
      );

      var seqInfo = Logic.nextUploadSeq(
        existingNames,
        check.school,
        check.studentName,
        latestConfig.uploadMaxPerStudent
      );

      if (seqInfo.seq === null) {
        return createJsonResponse({
          ok: false,
          code: 'UPLOAD_LIMIT',
          message: Logic.ERROR_MESSAGES.UPLOAD_LIMIT.replace('{n}', String(latestConfig.uploadMaxPerStudent))
        });
      }

      var ext = Logic.mimeToExt(body.mime);
      assignedSeq = seqInfo.seq;
      fileName = Logic.buildUploadFileName(check.school, check.studentName, assignedSeq, ext);

      var blob = Utilities.newBlob(Utilities.base64Decode(body.image), body.mime, fileName);
      var createdFile = schoolFolder.createFile(blob);
      createdFileUrl = createdFile ? createdFile.getUrl() : '';

      // 在鎖內立即記錄防重複快取（TTL 21600 秒），避免連點造成同一張圖上傳兩次
      try {
        cache.put('upimg_' + imgHex, fileName, 21600);
      } catch (upCacheErr) {
        console.warn('save upimg cache failed: ' + upCacheErr.message);
      }

      Store.saveUploadDeviceDailyCount(check.deviceId, dateKey, latestDevCount + 1);
      remaining = Math.max(0, latestConfig.uploadMaxPerStudent - (seqInfo.used.length + 1));
      config = latestConfig;
    } finally {
      lock.releaseLock();
    }

    // 釋放鎖後寫入上傳紀錄表
    if (config && config.logSheetId) {
      Store.logUpload({
        timestamp: new Date().toISOString(),
        school: check.school,
        studentName: check.studentName,
        seq: assignedSeq,
        fileName: fileName,
        deviceId: check.deviceId,
        fileUrl: createdFileUrl,
        prompt: promptText
      }, config.logSheetId);
    }

    return createJsonResponse({
      ok: true,
      data: {
        fileName: fileName,
        seq: assignedSeq,
        remaining: remaining,
        max: config.uploadMaxPerStudent
      }
    });
  } catch (err) {
    // 上傳失敗多半是雲端硬碟權限或資料夾問題，不是 AI 忙碌；詳細原因留在 Apps Script「執行項目」記錄
    console.error('submitWork exception: ' + err.stack);
    return createJsonResponse({
      ok: false,
      code: 'UPLOAD_FAILED',
      message: Logic.ERROR_MESSAGES.UPLOAD_FAILED
    });
  }
}


/**
 * 輔助產生 JSON 格式之 TextOutput 回應
 * @param {Object} obj
 */
function createJsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
