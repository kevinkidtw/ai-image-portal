// site/assets/app.js — 學生生圖介面互動邏輯（含年段分級）

document.addEventListener('DOMContentLoaded', function() {
  // 核心狀態
  var state = {
    entries: { helper: true, quick: true }, // 老師開放的入口
    entryChosen: false, // 這次瀏覽已選「生圖小幫手」
    entryActive: false, // 已進入生圖小幫手（年段選擇或工作台）
    entryNoticeText: '',
    levelInited: false,
    level: null, // 'middle' | 'upper' | 'junior'
    mode: 'text', // 'text' | 'photo'
    selectedStyle: 'pixar',
    availableModels: [],
    selectedModel: '',
    isTablet: ImageHelper.isTabletOrMobile(),
    photoBase64: '',
    photoMime: '',
    serverOpen: true,
    loading: false,
    retryPending: false,
    deviceBlocked: false,
    cooldownRemaining: 0,
    cooldownSec: 20,
    cooldownTimer: null,
    busyRetryCount: 0,
    promptFilledByHelper: true,
    juniorStructureOpen: true,
    currentTemplate: null,
    overrides: {},
    statusTimer: null,
    sessionGallery: [], // 僅存於記憶體，重新整理即消失
    currentArtwork: null,
    uploadConfig: { enabled: false, schools: [], maxPerStudent: 3 },
    uploading: false,
    uploadInfoTimer: null
  };

  // 常見色碼與編號對照（規格 5-3）
  var SEG_COLOR_MAP = {
    subject: '#FFD43B',
    action: '#8CE99A',
    setting: '#74C0FC',
    composition: '#FFA8A8',
    lighting: '#FFA94D',
    material: '#E599F7',
    style: '#B197FC',
    constraints: '#ADB5BD'
  };

  var SEG_NUM_MAP = {
    subject: '①',
    action: '②',
    setting: '③',
    composition: '④',
    lighting: '⑤',
    material: '⑥',
    style: '⑦',
    constraints: '⑧'
  };

  // DOM 元素引用
  var mockBanner = document.getElementById('mockBanner');
  var siteTitle = document.getElementById('siteTitle');
  var schoolName = document.getElementById('schoolName');
  var statusLight = document.getElementById('statusLight');
  var remainingBadge = document.getElementById('remainingBadge');
  var levelNavBadge = document.getElementById('levelNavBadge');
  var currentLevelName = document.getElementById('currentLevelName');
  var changeLevelBtn = document.getElementById('changeLevelBtn');
  var levelPickerSection = document.getElementById('levelPickerSection');
  var entryPickerSection = document.getElementById('entryPickerSection');
  var entryHelperCard = document.getElementById('entryHelperCard');
  var entryQuickCard = document.getElementById('entryQuickCard');
  var entryHelperStatus = document.getElementById('entryHelperStatus');
  var entryQuickStatus = document.getElementById('entryQuickStatus');
  var entryNotice = document.getElementById('entryNotice');
  var switchEntryBtn = document.getElementById('switchEntryBtn');
  var classCodeCard = document.getElementById('classCodeCard');
  var classCodeInput = document.getElementById('classCodeInput');
  var classCodeBtn = document.getElementById('classCodeBtn');
  var classCodeNotice = document.getElementById('classCodeNotice');
  var mainWorkspace = document.getElementById('mainWorkspace');
  var modeTextBtn = document.getElementById('modeTextBtn');
  var modePhotoBtn = document.getElementById('modePhotoBtn');
  var photoSection = document.getElementById('photoSection');
  var photoInputHint = document.getElementById('photoInputHint');
  var cameraFileInput = document.getElementById('cameraFileInput');
  var albumFileInput = document.getElementById('albumFileInput');
  var cameraTriggerBtn = document.getElementById('cameraTriggerBtn');
  var albumTriggerBtn = document.getElementById('albumTriggerBtn');
  var uploadBtnGroup = document.getElementById('uploadBtnGroup');
  var photoPreviewBox = document.getElementById('photoPreviewBox');
  var photoPreviewImg = document.getElementById('photoPreviewImg');
  var removePhotoBtn = document.getElementById('removePhotoBtn');
  var stylesGrid = document.getElementById('stylesGrid');
  var styleNote = document.getElementById('styleNote');
  var modelPickerCard = document.getElementById('modelPickerCard');
  var modelsGrid = document.getElementById('modelsGrid');

  // 年段專屬工作區容器
  var middleWorkspace = document.getElementById('middleWorkspace');
  var middleTemplatesGrid = document.getElementById('middleTemplatesGrid');
  var middleSlotsContainer = document.getElementById('middleSlotsContainer');
  var middleSentencePreview = document.getElementById('middleSentencePreview');

  var upperWorkspace = document.getElementById('upperWorkspace');
  var upperTemplatesGrid = document.getElementById('upperTemplatesGrid');
  var upperBlanksContainer = document.getElementById('upperBlanksContainer');
  var upperExtrasContainer = document.getElementById('upperExtrasContainer');

  var juniorWorkspace = document.getElementById('juniorWorkspace');
  var juniorStructureToggle = document.getElementById('juniorStructureToggle');
  var juniorToggleBtn = document.getElementById('juniorToggleBtn');
  var juniorStructureBody = document.getElementById('juniorStructureBody');
  var juniorBlocksRow = document.getElementById('juniorBlocksRow');
  var juniorTemplatesGrid = document.getElementById('juniorTemplatesGrid');
  var juniorSegmentsContainer = document.getElementById('juniorSegmentsContainer');
  var juniorPreviewBox = document.getElementById('juniorPreviewBox');

  var promptAreaWrapper = document.getElementById('promptAreaWrapper');
  var promptTextarea = document.getElementById('promptTextarea');
  var charCounter = document.getElementById('charCounter');
  var rebuildFromBlanksBtn = document.getElementById('rebuildFromBlanksBtn');
  var startBtn = document.getElementById('startBtn');
  var stageEmptyState = document.getElementById('stageEmptyState');
  var loadingBox = document.getElementById('loadingBox');
  var progressBar = document.getElementById('progressBar');
  var loadingTips = document.getElementById('loadingTips');
  var resultCard = document.getElementById('resultCard');
  var artworkImage = document.getElementById('artworkImage');
  var downloadBtn = document.getElementById('downloadBtn');
  var savePhotoHint = document.getElementById('savePhotoHint');
  var restartBtn = document.getElementById('restartBtn');
  var uploadToggleBtn = document.getElementById('uploadToggleBtn');
  var uploadWorkPanel = document.getElementById('uploadWorkPanel');
  var uploadSchoolSelect = document.getElementById('uploadSchoolSelect');
  var uploadNameInput = document.getElementById('uploadNameInput');
  var uploadQuotaHint = document.getElementById('uploadQuotaHint');
  var uploadConfirmBtn = document.getElementById('uploadConfirmBtn');
  var uploadCancelBtn = document.getElementById('uploadCancelBtn');
  var uploadResultMsg = document.getElementById('uploadResultMsg');
  var uploadFooterNotice = document.getElementById('uploadFooterNotice');
  var galleryStrip = document.getElementById('galleryStrip');
  var alertBox = document.getElementById('alertBox');
  var alertText = document.getElementById('alertText');
  var alertIcon = document.getElementById('alertIcon');

  // 初始化站名
  if (siteTitle) siteTitle.textContent = CONFIG.SITE_NAME || 'AI 創意生圖小幫手';
  if (schoolName) schoolName.textContent = CONFIG.SCHOOL_NAME || '國小課堂 AI 探索';

  // 依裝置設定儲存按鈕文字（電腦：下載這張；平板／手機：儲存到照片）
  if (downloadBtn) {
    downloadBtn.textContent = state.isTablet ? '儲存到照片' : '下載這張';
  }
  if (savePhotoHint && state.isTablet) {
    savePhotoHint.textContent = '點「儲存到照片」後，在系統選單點「儲存影像」就會存進相簿';
    savePhotoHint.style.display = 'block';
  }

  // 檢查 Mock 模式標記
  if (ApiClient.isMockMode() && mockBanner) {
    mockBanner.style.display = 'flex';
  }

  // 按鈕可按狀態與文字提示
  function refreshStartButton() {
    if (!startBtn) return;
    var canPress = state.serverOpen &&
                   !state.loading &&
                   state.cooldownRemaining <= 0 &&
                   !state.retryPending &&
                   !state.deviceBlocked;

    startBtn.disabled = !canPress;

    if (state.loading) {
      startBtn.classList.remove('wait');
      startBtn.textContent = 'AI 正在畫…';
    } else if (state.retryPending) {
      startBtn.classList.remove('wait');
      startBtn.textContent = '排隊等待自動重試中…';
    } else if (state.cooldownRemaining > 0) {
      startBtn.classList.add('wait');
      startBtn.textContent = '休息一下，還有 ' + state.cooldownRemaining + ' 秒';
    } else if (!state.serverOpen) {
      startBtn.classList.remove('wait');
      startBtn.textContent = '還沒開放';
    } else if (state.deviceBlocked) {
      startBtn.classList.remove('wait');
      startBtn.textContent = '請找老師協助';
    } else {
      startBtn.classList.remove('wait');
      startBtn.textContent = '開始畫！';
    }
  }

  // 渲染老師核准的模型白名單卡片（≥ 2 個模型時顯示）
  function renderModelsForStudent() {
    if (!modelPickerCard || !modelsGrid) return;
    var models = state.availableModels || [];

    if (models.length === 0) {
      state.selectedModel = '';
      modelPickerCard.style.display = 'none';
      return;
    }

    var stillValid = models.some(function(m) { return m.id === state.selectedModel; });
    if (!stillValid) {
      state.selectedModel = models[0].id;
    }

    if (models.length < 2) {
      modelPickerCard.style.display = 'none';
      return;
    }

    modelPickerCard.style.display = 'block';
    modelsGrid.innerHTML = '';

    models.forEach(function(m) {
      var card = document.createElement('div');
      card.className = 'model-card' + (m.id === state.selectedModel ? ' selected' : '');
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.dataset.modelId = m.id;

      var nameEl = document.createElement('div');
      nameEl.className = 'model-card-name';
      nameEl.textContent = m.label || m.id;
      card.appendChild(nameEl);

      if (m.desc) {
        var descEl = document.createElement('div');
        descEl.className = 'model-card-desc';
        descEl.textContent = m.desc;
        card.appendChild(descEl);
      }

      function pickModel() {
        modelsGrid.querySelectorAll('.model-card').forEach(function(c) {
          c.classList.remove('selected');
        });
        card.classList.add('selected');
        state.selectedModel = m.id;
      }

      card.addEventListener('click', pickModel);
      card.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pickModel();
        }
      });

      modelsGrid.appendChild(card);
    });
  }

  // 取得風格物件
  function getStyleObj(styleId) {
    var found = ApiClient.STYLES.find(function(s) { return s.id === styleId; });
    if (found) return found;
    return { id: styleId, label: styleId };
  }

  // 渲染當前年段允許之風格卡片
  function renderStylesForCurrentLevel() {
    if (!stylesGrid) return;
    stylesGrid.innerHTML = '';
    var allowedIds = (state.level && LEVELS[state.level]) ? LEVELS[state.level].styles : ['free', 'crayon', 'watercolor', 'pixar', 'anime', 'popart', 'chibi', 'cyberpunk'];

    if (allowedIds.indexOf(state.selectedStyle) === -1) {
      state.selectedStyle = (state.level === 'junior') ? 'free' : allowedIds[0];
    }

    allowedIds.forEach(function(id) {
      var s = getStyleObj(id);
      var card = document.createElement('div');
      card.className = 'style-card' + (s.id === state.selectedStyle ? ' selected' : '');
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      var cleanLabel = (s.label || s.id).replace(/\p{Extended_Pictographic}️?/gu, '').trim();
      card.setAttribute('aria-label', cleanLabel);
      card.dataset.styleId = s.id;

      var nameDiv = document.createElement('div');
      nameDiv.className = 'style-name';
      nameDiv.textContent = cleanLabel;

      card.appendChild(nameDiv);

      function selectCard() {
        document.querySelectorAll('.style-card').forEach(function(c) {
          c.classList.remove('selected');
        });
        card.classList.add('selected');
        state.selectedStyle = s.id;
        onStyleChanged();
      }

      card.addEventListener('click', selectCard);
      card.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectCard();
        }
      });

      stylesGrid.appendChild(card);
    });

    onStyleChanged();
  }

  // 風格更換時的連動
  function onStyleChanged() {
    if (state.level === 'junior') {
      if (styleNote) {
        if (state.selectedStyle === 'free') {
          styleNote.textContent = '選了自訂風格，AI 只聽第 ⑦ 段的風格描述。';
          styleNote.style.display = 'block';
        } else {
          styleNote.textContent = '';
          styleNote.style.display = 'none';
        }
      }
      updateJuniorStyleConflict();
    } else {
      if (styleNote) styleNote.style.display = 'none';
    }
  }

  function updateJuniorStyleConflict() {
    var conflictEl = document.getElementById('segConflictStyle');
    if (!conflictEl) return;
    if (state.selectedStyle !== 'free') {
      var styleObj = getStyleObj(state.selectedStyle);
      var cleanLabel = (styleObj.label || state.selectedStyle).replace(/\p{Extended_Pictographic}️?/gu, '').trim();
      conflictEl.textContent = '你已經選了『' + cleanLabel + '』卡片，⑦ 跟卡片同時存在時，兩個都會送給 AI，可能互相打架。';
      conflictEl.style.display = 'block';
    } else {
      conflictEl.textContent = '';
      conflictEl.style.display = 'none';
    }
  }

  // 1. 初始化與定時讀取服務狀態
  function checkStatus() {
    var savedCode = localStorage.getItem('ai_portal_class_code') || '';
    ApiClient.getStatus(savedCode).then(function(res) {
      if (!res.ok) {
        showAlert('warning', res.message || '無法取得伺服器狀態');
        return;
      }
      var data = res.data;

      if (data.cooldownSec !== undefined) {
        state.cooldownSec = data.cooldownSec;
      }

      if (Array.isArray(data.models)) {
        state.availableModels = data.models;
        if (!state.selectedModel || !data.models.some(function(m) { return m.id === state.selectedModel; })) {
          state.selectedModel = data.defaultModel || (data.models[0] ? data.models[0].id : '');
        }
        renderModelsForStudent();
      }

      if (!data.open) {
        state.serverOpen = false;
        statusLight.className = 'status-indicator closed';
        statusLight.textContent = '還沒開放';
      } else {
        state.serverOpen = true;
        statusLight.className = 'status-indicator open';
        var openUntilText = '';
        if (data.openUntil) {
          var d = new Date(data.openUntil);
          var hh = ('0' + d.getHours()).slice(-2);
          var mm = ('0' + d.getMinutes()).slice(-2);
          openUntilText = '（到 ' + hh + ':' + mm + '）';
        }
        statusLight.textContent = '開放中' + openUntilText;
      }

      if (remainingBadge) {
        var devRemaining = (data.deviceRemaining !== undefined) ? data.deviceRemaining : data.remainingToday;
        remainingBadge.textContent = '你今天還可以畫 ' + devRemaining + ' 張';
        if (data.remainingToday !== undefined) {
          remainingBadge.title = '全班今日剩餘：' + data.remainingToday + ' 張';
        }
      }

      if (data.needCode && (!savedCode || data.codeOk === false)) {
        if (classCodeCard) classCodeCard.style.display = 'block';
        if (mainWorkspace) mainWorkspace.style.display = 'none';
        if (levelPickerSection) levelPickerSection.style.display = 'none';
        if (entryPickerSection) entryPickerSection.style.display = 'none';
        if (classCodeNotice) {
          if (savedCode && data.codeOk === false) {
            classCodeNotice.textContent = '通行碼已更換，請重新輸入老師提供的新通行碼！';
            classCodeNotice.style.color = 'var(--danger)';
          } else {
            classCodeNotice.textContent = '老師會在黑板或投影幕上公布今日的 4 位數字通行碼喔！';
            classCodeNotice.style.color = 'var(--text-muted)';
          }
        }
        refreshStartButton();
        return;
      } else {
        if (classCodeCard) classCodeCard.style.display = 'none';
        state.entries = normalizeEntries(data.entries);
        if (!state.entryActive) {
          // 尚未進入工具：通行碼之後先選工具（生圖小幫手／快速生圖室），老師沒開放的入口不能進
          if (state.entryChosen && state.entries.helper) {
            enterHelper();
          } else {
            if (state.entryChosen && !state.entries.helper) {
              state.entryChosen = false;
              rememberEntry('');
              state.entryNoticeText = '老師目前沒有開放「生圖小幫手」，請選擇其他工具。';
            }
            showEntryPicker();
          }
        } else if (!state.level) {
          showLevelPicker();
        } else {
          if (mainWorkspace) mainWorkspace.style.display = 'block';
        }
      }

      if (data.mode && data.mode.photo === false) {
        if (modePhotoBtn) modePhotoBtn.style.display = 'none';
        switchMode('text');
      }

      applyUploadConfig(data.upload);
      renderStylesForCurrentLevel();
      refreshStartButton();
    });
  }

  // =========================================================
  // 學生上傳作品給老師（教案「AI燈光畫」）
  // =========================================================
  function loadSavedUploader() {
    try {
      var raw = localStorage.getItem('ai_portal_uploader');
      if (!raw) return { school: '', studentName: '' };
      var parsed = JSON.parse(raw);
      return {
        school: (parsed && typeof parsed.school === 'string') ? parsed.school : '',
        studentName: (parsed && typeof parsed.studentName === 'string') ? parsed.studentName : ''
      };
    } catch (e) {
      return { school: '', studentName: '' };
    }
  }

  function saveUploaderInfo(school, studentName) {
    try {
      localStorage.setItem('ai_portal_uploader', JSON.stringify({
        school: school || '',
        studentName: studentName || ''
      }));
    } catch (e) {
      // 忽略無痕或儲存空間受限錯誤
    }
  }

  function setUploadResultMessage(type, text) {
    if (!uploadResultMsg) return;
    if (!text) {
      uploadResultMsg.textContent = '';
      uploadResultMsg.style.display = 'none';
      uploadResultMsg.className = 'upload-result-msg';
      return;
    }
    uploadResultMsg.textContent = text;
    uploadResultMsg.className = 'upload-result-msg ' + (type === 'success' ? 'success' : 'error');
    uploadResultMsg.style.display = 'block';
  }

  function syncUploadButtonForCurrentArtwork() {
    if (!uploadToggleBtn) return;
    if (!state.uploadConfig.enabled) {
      uploadToggleBtn.style.display = 'none';
      if (uploadWorkPanel) uploadWorkPanel.style.display = 'none';
      return;
    }
    uploadToggleBtn.style.display = 'inline-flex';
    var art = state.currentArtwork;
    if (art && art.uploaded) {
      uploadToggleBtn.textContent = '已上傳 ✓';
      uploadToggleBtn.disabled = true;
      uploadToggleBtn.classList.add('uploaded');
    } else {
      uploadToggleBtn.textContent = '上傳給老師';
      uploadToggleBtn.disabled = false;
      uploadToggleBtn.classList.remove('uploaded');
    }
  }

  function resetUploadPanelForArtwork(art) {
    state.uploading = false;
    if (uploadConfirmBtn) {
      uploadConfirmBtn.disabled = false;
      uploadConfirmBtn.textContent = '確認上傳';
    }
    if (art && art.uploaded) {
      setUploadResultMessage('success', '已上傳！檔名：' + (art.uploadedFileName || ''));
    } else {
      setUploadResultMessage('', '');
      if (uploadWorkPanel) uploadWorkPanel.style.display = 'none';
    }
    syncUploadButtonForCurrentArtwork();
  }

  function populateUploadSchools(schools) {
    if (!uploadSchoolSelect) return;
    var prevVal = uploadSchoolSelect.value;
    var saved = loadSavedUploader();
    var targetVal = prevVal || saved.school || '';
    var list = Array.isArray(schools) ? schools : [];

    // 若清單與現有選項相同則不重繪，避免打斷使用者選擇
    var existing = [];
    for (var i = 1; i < uploadSchoolSelect.options.length; i++) {
      existing.push(uploadSchoolSelect.options[i].value);
    }
    var same = (existing.length === list.length) && existing.every(function(v, idx) { return v === list[idx]; });
    if (!same) {
      uploadSchoolSelect.innerHTML = '';
      var placeholderOpt = document.createElement('option');
      placeholderOpt.value = '';
      placeholderOpt.textContent = list.length > 0 ? '請選擇學校' : '老師尚未設定學校清單';
      uploadSchoolSelect.appendChild(placeholderOpt);

      list.forEach(function(sch) {
        var opt = document.createElement('option');
        opt.value = sch;
        opt.textContent = sch;
        uploadSchoolSelect.appendChild(opt);
      });
    }

    if (targetVal && list.indexOf(targetVal) !== -1) {
      uploadSchoolSelect.value = targetVal;
    }
    if (uploadNameInput && !uploadNameInput.value && saved.studentName) {
      uploadNameInput.value = saved.studentName;
    }
  }

  function applyUploadConfig(uploadData) {
    var enabled = Boolean(uploadData && uploadData.enabled === true);
    var schools = (uploadData && Array.isArray(uploadData.schools)) ? uploadData.schools : [];
    var maxPerStudent = (uploadData && uploadData.maxPerStudent) ? uploadData.maxPerStudent : 3;

    state.uploadConfig = {
      enabled: enabled,
      schools: schools,
      maxPerStudent: maxPerStudent
    };

    if (uploadFooterNotice) {
      uploadFooterNotice.style.display = enabled ? 'block' : 'none';
    }
    if (enabled) {
      populateUploadSchools(schools);
    }
    syncUploadButtonForCurrentArtwork();
  }

  function fetchUploadInfoIfReady() {
    if (!state.uploadConfig.enabled || !uploadSchoolSelect || !uploadNameInput || !uploadQuotaHint) return;
    var school = uploadSchoolSelect.value || '';
    var studentName = (uploadNameInput.value || '').trim();
    if (!school || !studentName) {
      uploadQuotaHint.style.display = 'none';
      uploadQuotaHint.textContent = '';
      return;
    }
    var classCode = '';
    try { classCode = localStorage.getItem('ai_portal_class_code') || ''; } catch (e) {}

    ApiClient.uploadInfo({
      classCode: classCode,
      school: school,
      studentName: studentName
    }).then(function(res) {
      if (!res.ok) {
        if (res.code === 'BAD_NAME' || res.code === 'BAD_SCHOOL') {
          uploadQuotaHint.textContent = res.message || '';
          uploadQuotaHint.style.display = 'block';
        }
        return;
      }
      var usedLen = (res.data && Array.isArray(res.data.used)) ? res.data.used.length : 0;
      var maxCount = (res.data && res.data.max) ? res.data.max : state.uploadConfig.maxPerStudent;
      var isFull = usedLen >= maxCount;
      uploadQuotaHint.textContent = '你已上傳 ' + usedLen + '/' + maxCount + ' 張' +
        (isFull ? '，已經傳滿了。想換一張的話，請找老師幫忙刪掉一張' : '');
      uploadQuotaHint.style.display = 'block';
      // 已傳滿就先停用確認按鈕；換成其他姓名後再恢復（不影響「已上傳 ✓」狀態）
      if (uploadConfirmBtn) {
        if (isFull && !uploadConfirmBtn.disabled) {
          uploadConfirmBtn.disabled = true;
          uploadConfirmBtn.textContent = '已傳滿';
        } else if (!isFull && uploadConfirmBtn.textContent === '已傳滿') {
          uploadConfirmBtn.disabled = false;
          uploadConfirmBtn.textContent = '確認上傳';
        }
      }
    });
  }

  function scheduleUploadInfoFetch() {
    if (state.uploadInfoTimer) clearTimeout(state.uploadInfoTimer);
    state.uploadInfoTimer = setTimeout(fetchUploadInfoIfReady, 600);
  }

  if (uploadSchoolSelect) {
    uploadSchoolSelect.addEventListener('change', function() {
      saveUploaderInfo(uploadSchoolSelect.value, uploadNameInput ? uploadNameInput.value.trim() : '');
      fetchUploadInfoIfReady();
    });
  }

  if (uploadNameInput) {
    uploadNameInput.addEventListener('input', function() {
      saveUploaderInfo(uploadSchoolSelect ? uploadSchoolSelect.value : '', uploadNameInput.value.trim());
      scheduleUploadInfoFetch();
    });
  }

  if (uploadToggleBtn) {
    uploadToggleBtn.addEventListener('click', function() {
      if (!state.uploadConfig.enabled || !state.currentArtwork || state.currentArtwork.uploaded) return;
      if (!uploadWorkPanel) return;
      var isOpen = uploadWorkPanel.style.display !== 'none';
      if (isOpen) {
        uploadWorkPanel.style.display = 'none';
      } else {
        setUploadResultMessage('', '');
        populateUploadSchools(state.uploadConfig.schools);
        uploadWorkPanel.style.display = 'flex';
        fetchUploadInfoIfReady();
      }
    });
  }

  if (uploadCancelBtn) {
    uploadCancelBtn.addEventListener('click', function() {
      if (uploadWorkPanel) uploadWorkPanel.style.display = 'none';
    });
  }

  if (uploadConfirmBtn) {
    uploadConfirmBtn.addEventListener('click', function() {
      if (state.uploading) return;
      var art = state.currentArtwork;
      if (!art || !art.rawBase64) {
        setUploadResultMessage('error', '找不到要上傳的圖片，請重新畫一張再試試看');
        return;
      }
      if (art.uploaded) return;

      var school = uploadSchoolSelect ? uploadSchoolSelect.value : '';
      var studentName = uploadNameInput ? uploadNameInput.value.trim() : '';
      if (!school) {
        setUploadResultMessage('error', '請從選單選擇你的學校');
        return;
      }
      if (!studentName) {
        setUploadResultMessage('error', '請輸入你的姓名喔');
        return;
      }

      saveUploaderInfo(school, studentName);
      state.uploading = true;
      uploadConfirmBtn.disabled = true;
      uploadConfirmBtn.textContent = '上傳中…';
      setUploadResultMessage('', '');

      var classCode = '';
      try { classCode = localStorage.getItem('ai_portal_class_code') || ''; } catch (e) {}

      // 一律上傳原始生成圖（rawBase64），絕不加浮水印
      ApiClient.submitWork({
        classCode: classCode,
        school: school,
        studentName: studentName,
        image: art.rawBase64,
        mime: art.mime || 'image/png',
        prompt: art.prompt || ''
      }).then(function(res) {
        state.uploading = false;
        if (!res.ok) {
          uploadConfirmBtn.disabled = false;
          uploadConfirmBtn.textContent = '確認上傳';
          setUploadResultMessage('error', res.message || '上傳失敗，請稍後再試');
          return;
        }

        art.uploaded = true;
        art.uploadedFileName = res.data.fileName || '';
        uploadConfirmBtn.disabled = true;
        uploadConfirmBtn.textContent = '已上傳 ✓';

        var remainText = (res.data && res.data.remaining !== undefined) ? res.data.remaining : 0;
        var maxNum = (res.data && res.data.max) ? res.data.max : state.uploadConfig.maxPerStudent;
        var usedNum = Math.max(0, maxNum - remainText);
        if (uploadQuotaHint) {
          uploadQuotaHint.textContent = '你已上傳 ' + usedNum + '/' + maxNum + ' 張';
          uploadQuotaHint.style.display = 'block';
        }
        setUploadResultMessage('success', '已上傳！檔名：' + art.uploadedFileName + '（還可以再傳 ' + remainText + ' 張）');
        syncUploadButtonForCurrentArtwork();
      });
    });
  }

  function startStatusAutoPolling() {
    if (state.statusTimer) clearInterval(state.statusTimer);
    state.statusTimer = setInterval(function() {
      if (document.visibilityState === 'visible') {
        checkStatus();
      }
    }, 15000);
  }

  document.addEventListener('visibilitychange', function() {
    if (document.visibilityState === 'visible') {
      checkStatus();
    }
  });

  // 驗證班級通行碼按鈕
  if (classCodeBtn) {
    classCodeBtn.addEventListener('click', function() {
      var code = (classCodeInput.value || '').trim();
      if (!code) {
        alert('請輸入老師提供的 4 位數字通行碼！');
        return;
      }
      localStorage.setItem('ai_portal_class_code', code);
      checkStatus();
    });
  }

  // 切換畫圖模式（文字／照片）
  function switchMode(newMode) {
    state.mode = newMode;
    if (newMode === 'text') {
      modeTextBtn.classList.add('active');
      modePhotoBtn.classList.remove('active');
      photoSection.style.display = 'none';
    } else {
      modeTextBtn.classList.remove('active');
      modePhotoBtn.classList.add('active');
      photoSection.style.display = 'block';
    }
  }

  if (modeTextBtn) modeTextBtn.addEventListener('click', function() { switchMode('text'); });
  if (modePhotoBtn) modePhotoBtn.addEventListener('click', function() { switchMode('photo'); });

  // 照片上傳與拍照處理
  function handlePhotoFileSelected(file) {
    if (!file) return;
    ImageHelper.compressImage(file, 1024, 0.85)
      .then(function(result) {
        state.photoBase64 = result.base64;
        state.photoMime = result.mime;
        photoPreviewImg.src = result.dataUrl;
        photoPreviewBox.style.display = 'inline-block';
        if (uploadBtnGroup) uploadBtnGroup.style.display = 'none';
      })
      .catch(function(err) {
        showAlert('danger', err.message || '照片壓縮失敗，請換一張再試');
      });
  }

  if (cameraTriggerBtn && cameraFileInput) {
    cameraTriggerBtn.addEventListener('click', function() { cameraFileInput.click(); });
    cameraFileInput.addEventListener('change', function(e) {
      handlePhotoFileSelected(e.target.files && e.target.files[0]);
    });
  }

  if (albumTriggerBtn && albumFileInput) {
    albumTriggerBtn.addEventListener('click', function() { albumFileInput.click(); });
    albumFileInput.addEventListener('change', function(e) {
      handlePhotoFileSelected(e.target.files && e.target.files[0]);
    });
  }

  if (removePhotoBtn) {
    removePhotoBtn.addEventListener('click', function() {
      state.photoBase64 = '';
      state.photoMime = '';
      if (cameraFileInput) cameraFileInput.value = '';
      if (albumFileInput) albumFileInput.value = '';
      photoPreviewBox.style.display = 'none';
      if (uploadBtnGroup) uploadBtnGroup.style.display = 'flex';
    });
  }

  // 字數計數器更新
  function updateCharCount() {
    var maxLen = (state.level && LEVELS[state.level]) ? LEVELS[state.level].maxLength : 600;
    var len = (promptTextarea.value || '').length;
    charCounter.textContent = len + ' / ' + maxLen;
    if (len > maxLen) {
      charCounter.style.color = 'var(--danger)';
    } else {
      charCounter.style.color = 'var(--text-muted)';
    }
  }

  if (promptTextarea) {
    promptTextarea.addEventListener('input', function() {
      if (state.level === 'upper') {
        state.promptFilledByHelper = false;
        if (rebuildFromBlanksBtn) rebuildFromBlanksBtn.style.display = 'inline-block';
      }
      updateCharCount();
    });
  }

  if (rebuildFromBlanksBtn) {
    rebuildFromBlanksBtn.addEventListener('click', function() {
      if (state.level === 'upper' && state.currentTemplate) {
        promptTextarea.value = LevelsUtil.assemble('upper', state.currentTemplate, state.overrides);
        state.promptFilledByHelper = true;
        rebuildFromBlanksBtn.style.display = 'none';
        updateCharCount();
      }
    });
  }

  // =========================================================
  // 工具選擇（通行碼之後：生圖小幫手／快速生圖室）
  // =========================================================
  function normalizeEntries(entries) {
    // 舊版後端沒有 entries 欄位時視為兩個都開放
    return {
      helper: !(entries && entries.helper === false),
      quick: !(entries && entries.quick === false)
    };
  }

  function rememberEntry(entry) {
    try {
      if (entry) {
        sessionStorage.setItem('ai_portal_entry', entry);
      } else {
        sessionStorage.removeItem('ai_portal_entry');
      }
    } catch (e) {}
  }

  function readEntryChoice() {
    // 老師分享的年段連結（?level=）直接進生圖小幫手
    var urlLevel = new URLSearchParams(window.location.search).get('level');
    if (urlLevel && LEVELS[urlLevel]) return true;
    try {
      return sessionStorage.getItem('ai_portal_entry') === 'helper';
    } catch (e) {
      return false;
    }
  }

  function renderEntryCard(card, statusEl, isOpen) {
    if (!card) return;
    card.disabled = !isOpen;
    card.setAttribute('aria-disabled', isOpen ? 'false' : 'true');
    if (statusEl) statusEl.textContent = isOpen ? '開放中' : '老師還沒開放';
  }

  function showEntryPicker() {
    state.entryActive = false;
    if (mainWorkspace) mainWorkspace.style.display = 'none';
    if (levelPickerSection) levelPickerSection.style.display = 'none';
    if (levelNavBadge) levelNavBadge.style.display = 'none';
    if (switchEntryBtn) switchEntryBtn.style.display = 'none';
    if (entryPickerSection) entryPickerSection.style.display = 'block';

    renderEntryCard(entryHelperCard, entryHelperStatus, state.entries.helper);
    renderEntryCard(entryQuickCard, entryQuickStatus, state.entries.quick);

    var notice = state.entryNoticeText;
    if (!notice && !state.entries.helper && !state.entries.quick) {
      notice = '老師還沒開放任何工具，請等老師說開始。';
    }
    if (entryNotice) {
      entryNotice.textContent = notice || '';
      entryNotice.style.display = notice ? 'block' : 'none';
    }
  }

  function enterHelper() {
    state.entryActive = true;
    state.entryNoticeText = '';
    if (entryPickerSection) entryPickerSection.style.display = 'none';
    if (switchEntryBtn) switchEntryBtn.style.display = 'inline-block';
    if (!state.levelInited) {
      state.levelInited = true;
      initLevel();
    } else if (!state.level) {
      showLevelPicker();
    } else {
      if (levelNavBadge) levelNavBadge.style.display = 'inline-flex';
      if (mainWorkspace) mainWorkspace.style.display = 'block';
    }
  }

  function pickEntry(entry) {
    if (entry === 'helper') {
      if (!state.entries.helper) return;
      state.entryChosen = true;
      rememberEntry('helper');
      enterHelper();
    } else if (entry === 'quick') {
      if (!state.entries.quick) return;
      rememberEntry('quick');
      window.location.href = 'quick.html';
    }
  }

  if (entryHelperCard) {
    entryHelperCard.addEventListener('click', function() { pickEntry('helper'); });
  }
  if (entryQuickCard) {
    entryQuickCard.addEventListener('click', function() { pickEntry('quick'); });
  }

  if (switchEntryBtn) {
    switchEntryBtn.addEventListener('click', function() {
      state.entryChosen = false;
      state.entryNoticeText = '';
      rememberEntry('');
      var u = new URL(window.location.href);
      u.searchParams.delete('level');
      window.history.replaceState({}, '', u.toString());
      showEntryPicker();
      checkStatus();
    });
  }

  // =========================================================
  // 年段切換機制（規格 1-1）
  // =========================================================
  function showLevelPicker() {
    state.level = null;
    if (mainWorkspace) mainWorkspace.style.display = 'none';
    if (levelPickerSection) levelPickerSection.style.display = 'block';
    if (levelNavBadge) levelNavBadge.style.display = 'none';
  }

  function changeLevel() {
    localStorage.removeItem('ai_portal_level');
    var u = new URL(window.location.href);
    u.searchParams.delete('level');
    window.history.replaceState({}, '', u.toString());
    showLevelPicker();
  }

  if (changeLevelBtn) {
    changeLevelBtn.addEventListener('click', changeLevel);
  }

  // 綁定年段選擇卡片點擊
  document.querySelectorAll('.level-card').forEach(function(card) {
    function pick() {
      var lvl = card.dataset.level;
      if (lvl && LEVELS[lvl]) {
        applyLevel(lvl);
      }
    }
    card.addEventListener('click', pick);
    card.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        pick();
      }
    });
  });

  function applyLevel(levelId) {
    var L = LEVELS[levelId];
    if (!L) return;

    state.level = levelId;
    localStorage.setItem('ai_portal_level', levelId);

    var u = new URL(window.location.href);
    u.searchParams.set('level', levelId);
    window.history.replaceState({}, '', u.toString());

    if (currentLevelName) currentLevelName.textContent = L.name;
    if (levelNavBadge) levelNavBadge.style.display = 'inline-flex';
    if (levelPickerSection) levelPickerSection.style.display = 'none';
    if (mainWorkspace) mainWorkspace.style.display = 'block';

    if (promptTextarea) {
      promptTextarea.setAttribute('maxlength', String(L.maxLength));
    }

    // 依年段顯示對應的工作區
    if (middleWorkspace) middleWorkspace.style.display = (levelId === 'middle') ? 'block' : 'none';
    if (upperWorkspace) upperWorkspace.style.display = (levelId === 'upper') ? 'block' : 'none';
    if (juniorWorkspace) juniorWorkspace.style.display = (levelId === 'junior') ? 'block' : 'none';

    // 中年級不顯示大文字框
    if (promptAreaWrapper) {
      promptAreaWrapper.style.display = (levelId === 'middle') ? 'none' : 'block';
    }

    if (photoInputHint) photoInputHint.style.display = 'none';

    renderStylesForCurrentLevel();

    if (levelId === 'middle') {
      initMiddleUI();
    } else if (levelId === 'upper') {
      initUpperUI();
    } else if (levelId === 'junior') {
      initJuniorUI();
    }

    refreshStartButton();
  }

  function initLevel() {
    var params = new URLSearchParams(window.location.search);
    var urlLevel = params.get('level');
    var storedLevel = localStorage.getItem('ai_portal_level');

    if (urlLevel && LEVELS[urlLevel]) {
      applyLevel(urlLevel);
    } else if (storedLevel && LEVELS[storedLevel]) {
      applyLevel(storedLevel);
    } else {
      showLevelPicker();
    }
  }

  // =========================================================
  // 中年級介面（規格 3）
  // =========================================================
  function initMiddleUI() {
    var L = LEVELS.middle;
    state.overrides = {};

    // 1. 故事卡渲染
    if (middleTemplatesGrid) {
      middleTemplatesGrid.innerHTML = '';
      L.templates.forEach(function(tpl, idx) {
        var card = document.createElement('div');
        card.className = 'template-card' + (idx === 0 ? ' selected' : '');
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');
        card.dataset.templateId = tpl.id;

        var tTitle = document.createElement('div');
        tTitle.className = 'template-title';
        tTitle.textContent = tpl.title;
        card.appendChild(tTitle);

        function selectStory() {
          document.querySelectorAll('#middleTemplatesGrid .template-card').forEach(function(c) {
            c.classList.remove('selected');
          });
          card.classList.add('selected');
          applyMiddleStory(tpl);
        }

        card.addEventListener('click', selectStory);
        card.addEventListener('keydown', function(e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectStory();
          }
        });

        middleTemplatesGrid.appendChild(card);
      });
    }

    // 2. 四排詞卡渲染
    if (middleSlotsContainer) {
      middleSlotsContainer.innerHTML = '';
      L.slots.forEach(function(slot) {
        var row = document.createElement('div');
        row.className = 'slot-row';
        row.dataset.slotKey = slot.key;

        var label = document.createElement('div');
        label.className = 'slot-row-label';
        label.textContent = slot.label;
        row.appendChild(label);

        var chipsWrap = document.createElement('div');
        chipsWrap.className = 'slot-chips-wrap';

        // 預設選項詞卡
        slot.options.forEach(function(opt) {
          var chip = document.createElement('span');
          chip.className = 'word-chip';
          chip.textContent = opt;
          chip.dataset.slotKey = slot.key;
          chip.dataset.value = opt;

          chip.addEventListener('click', function() {
            chipsWrap.querySelectorAll('.word-chip').forEach(function(c) {
              c.classList.remove('selected');
            });
            chip.classList.add('selected');
            var customInput = chipsWrap.querySelector('.word-custom-input');
            if (customInput) customInput.value = '';
            state.overrides[slot.key] = opt;
            updateMiddleSentence();
          });

          chipsWrap.appendChild(chip);
        });

        // 每排最後一張「自己寫」輸入框
        var customInput = document.createElement('input');
        customInput.type = 'text';
        customInput.className = 'word-custom-input';
        customInput.maxLength = 10;
        customInput.placeholder = '自己寫';
        customInput.setAttribute('aria-label', slot.label + ' 自訂輸入');

        customInput.addEventListener('input', function() {
          var val = customInput.value.trim();
          chipsWrap.querySelectorAll('.word-chip').forEach(function(c) {
            c.classList.remove('selected');
          });
          state.overrides[slot.key] = val;
          updateMiddleSentence();
        });

        customInput.addEventListener('focus', function() {
          chipsWrap.querySelectorAll('.word-chip').forEach(function(c) {
            c.classList.remove('selected');
          });
          if (customInput.value.trim()) {
            state.overrides[slot.key] = customInput.value.trim();
            updateMiddleSentence();
          }
        });

        chipsWrap.appendChild(customInput);
        row.appendChild(chipsWrap);
        middleSlotsContainer.appendChild(row);
      });
    }

    applyMiddleStory(L.templates[0]);
  }

  function applyMiddleStory(tpl) {
    state.currentTemplate = tpl;
    state.overrides = {};
    for (var k in tpl.values) {
      state.overrides[k] = tpl.values[k];
    }

    // 更新風格
    if (tpl.style) {
      state.selectedStyle = tpl.style;
      renderStylesForCurrentLevel();
    }

    // 更新詞卡選中狀態
    if (middleSlotsContainer) {
      middleSlotsContainer.querySelectorAll('.slot-row').forEach(function(row) {
        var key = row.dataset.slotKey;
        var targetVal = state.overrides[key];
        var foundChip = false;

        row.querySelectorAll('.word-chip').forEach(function(chip) {
          if (chip.dataset.value === targetVal) {
            chip.classList.add('selected');
            foundChip = true;
          } else {
            chip.classList.remove('selected');
          }
        });

        var customInput = row.querySelector('.word-custom-input');
        if (customInput) {
          if (!foundChip && targetVal) {
            customInput.value = targetVal;
          } else {
            customInput.value = '';
          }
        }
      });
    }

    updateMiddleSentence();
  }

  function updateMiddleSentence() {
    if (!state.currentTemplate) return;
    var sentence = LevelsUtil.assemble('middle', state.currentTemplate, state.overrides);
    if (middleSentencePreview) {
      middleSentencePreview.textContent = sentence;
    }
    if (promptTextarea) {
      promptTextarea.value = sentence;
      updateCharCount();
    }
  }

  // =========================================================
  // 高年級介面（規格 4）
  // =========================================================
  function initUpperUI() {
    var L = LEVELS.upper;
    state.overrides = { extras: [] };
    state.promptFilledByHelper = true;

    // 1. 範本卡網格渲染
    if (upperTemplatesGrid) {
      upperTemplatesGrid.innerHTML = '';
      L.templates.forEach(function(tpl, idx) {
        var card = document.createElement('div');
        card.className = 'template-card' + (idx === 0 ? ' selected' : '');
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');

        var title = document.createElement('div');
        title.className = 'template-title';
        title.textContent = tpl.title;
        card.appendChild(title);

        if (tpl.tip) {
          var tip = document.createElement('div');
          tip.className = 'template-tip';
          tip.textContent = tpl.tip;
          card.appendChild(tip);
        }

        function selectTemplate() {
          document.querySelectorAll('#upperTemplatesGrid .template-card').forEach(function(c) {
            c.classList.remove('selected');
          });
          card.classList.add('selected');
          applyUpperTemplate(tpl);
        }

        card.addEventListener('click', selectTemplate);
        card.addEventListener('keydown', function(e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectTemplate();
          }
        });

        upperTemplatesGrid.appendChild(card);
      });
    }

    // 2. 加一點細節詞卡渲染
    if (upperExtrasContainer) {
      upperExtrasContainer.innerHTML = '';
      L.extras.forEach(function(extra) {
        var chip = document.createElement('span');
        chip.className = 'extra-chip';
        chip.textContent = extra;

        chip.addEventListener('click', function() {
          var arr = state.overrides.extras || [];
          var pos = arr.indexOf(extra);
          if (pos === -1) {
            arr.push(extra);
            chip.classList.add('selected');
          } else {
            arr.splice(pos, 1);
            chip.classList.remove('selected');
          }
          state.overrides.extras = arr;
          if (state.promptFilledByHelper) {
            promptTextarea.value = LevelsUtil.assemble('upper', state.currentTemplate, state.overrides);
            updateCharCount();
          }
        });

        upperExtrasContainer.appendChild(chip);
      });
    }

    applyUpperTemplate(L.templates[0]);
  }

  function applyUpperTemplate(tpl) {
    state.currentTemplate = tpl;
    state.overrides = { extras: [] };
    state.promptFilledByHelper = true;

    if (rebuildFromBlanksBtn) rebuildFromBlanksBtn.style.display = 'none';

    if (tpl.style) {
      state.selectedStyle = tpl.style;
      renderStylesForCurrentLevel();
    }
    switchMode(tpl.mode || 'text');

    // 清除細節詞卡選中狀態
    if (upperExtrasContainer) {
      upperExtrasContainer.querySelectorAll('.extra-chip').forEach(function(c) {
        c.classList.remove('selected');
      });
    }

    // 渲染填空欄位
    if (upperBlanksContainer) {
      upperBlanksContainer.innerHTML = '';
      tpl.blanks.forEach(function(b) {
        var item = document.createElement('div');
        item.className = 'upper-blank-item';

        var bLabel = document.createElement('span');
        bLabel.className = 'upper-blank-label';
        bLabel.textContent = b.label;
        item.appendChild(bLabel);

        var input = document.createElement('input');
        input.type = 'text';
        input.className = 'blank-input';
        input.value = b.value;
        input.setAttribute('aria-label', b.label);

        state.overrides[b.key] = b.value;

        input.addEventListener('input', function() {
          state.overrides[b.key] = input.value;
          if (state.promptFilledByHelper) {
            promptTextarea.value = LevelsUtil.assemble('upper', state.currentTemplate, state.overrides);
            updateCharCount();
          }
        });

        item.appendChild(input);
        upperBlanksContainer.appendChild(item);
      });
    }

    promptTextarea.value = LevelsUtil.assemble('upper', tpl, state.overrides);
    updateCharCount();
  }

  // =========================================================
  // 國中介面（規格 5）★ 本次重點
  // =========================================================
  function initJuniorUI() {
    var L = LEVELS.junior;
    state.overrides = {};

    // 1. 架構說明小方塊渲染
    if (juniorBlocksRow) {
      juniorBlocksRow.innerHTML = '';
      L.segments.forEach(function(seg) {
        var block = document.createElement('div');
        block.className = 'junior-block-item';
        block.textContent = SEG_NUM_MAP[seg.key] + ' ' + seg.label;
        block.style.backgroundColor = SEG_COLOR_MAP[seg.key] || '#FFD43B';
        juniorBlocksRow.appendChild(block);
      });
    }

    // 架構說明收合切換
    if (juniorStructureToggle && juniorToggleBtn) {
      function toggleGuide() {
        state.juniorStructureOpen = !state.juniorStructureOpen;
        if (juniorStructureBody) {
          juniorStructureBody.style.display = state.juniorStructureOpen ? 'block' : 'none';
        }
        juniorToggleBtn.textContent = state.juniorStructureOpen ? '收合說明' : '展開說明';
      }
      juniorToggleBtn.onclick = toggleGuide;
    }

    // 2. 國中範本卡渲染
    if (juniorTemplatesGrid) {
      juniorTemplatesGrid.innerHTML = '';
      L.templates.forEach(function(tpl, idx) {
        var card = document.createElement('div');
        card.className = 'template-card' + (idx === 0 ? ' selected' : '');
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');

        var title = document.createElement('div');
        title.className = 'template-title';
        title.textContent = tpl.title;
        card.appendChild(title);

        if (tpl.credit) {
          var cred = document.createElement('div');
          cred.className = 'template-credit';
          cred.textContent = tpl.credit;
          card.appendChild(cred);
        }

        function selectJuniorTpl() {
          document.querySelectorAll('#juniorTemplatesGrid .template-card').forEach(function(c) {
            c.classList.remove('selected');
          });
          card.classList.add('selected');
          applyJuniorTemplate(tpl);
        }

        card.addEventListener('click', selectJuniorTpl);
        card.addEventListener('keydown', function(e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectJuniorTpl();
          }
        });

        juniorTemplatesGrid.appendChild(card);
      });
    }

    applyJuniorTemplate(L.templates[0]);
  }

  function applyJuniorTemplate(tpl) {
    state.currentTemplate = tpl;
    state.overrides = {};

    switchMode(tpl.mode || 'text');

    if (tpl.mode === 'photo' && tpl.inputHint) {
      if (photoInputHint) {
        photoInputHint.textContent = tpl.inputHint;
        photoInputHint.style.display = 'block';
      }
    } else {
      if (photoInputHint) photoInputHint.style.display = 'none';
    }

    // 風格預設設為 free
    state.selectedStyle = tpl.style || 'free';
    renderStylesForCurrentLevel();

    renderJuniorSegments();
    updateJuniorPreview();
  }

  function renderJuniorSegments() {
    if (!juniorSegmentsContainer || !state.currentTemplate) return;
    juniorSegmentsContainer.innerHTML = '';
    var L = LEVELS.junior;

    L.segments.forEach(function(seg) {
      var segKey = seg.key;
      var partData = state.currentTemplate.parts[segKey] || { text: '', note: '' };

      var card = document.createElement('div');
      card.className = 'segment-card seg-' + segKey;
      card.id = 'segmentCard_' + segKey;
      card.dataset.segKey = segKey;

      // 頂部列：段號與名稱、先不要這段勾選框
      var headerRow = document.createElement('div');
      headerRow.className = 'segment-header-row';

      var titleDiv = document.createElement('div');
      titleDiv.className = 'segment-title';

      var colorDot = document.createElement('span');
      colorDot.className = 'segment-color-indicator';
      colorDot.style.backgroundColor = SEG_COLOR_MAP[segKey] || '#FFD43B';
      titleDiv.appendChild(colorDot);

      var titleText = document.createElement('span');
      titleText.textContent = SEG_NUM_MAP[segKey] + ' ' + seg.label;
      titleDiv.appendChild(titleText);
      headerRow.appendChild(titleDiv);

      var skipLabel = document.createElement('label');
      skipLabel.className = 'segment-skip-label';
      var skipCb = document.createElement('input');
      skipCb.type = 'checkbox';
      skipCb.className = 'segment-skip-cb';
      var skipText = document.createElement('span');
      skipText.textContent = '先不要這段';
      skipLabel.appendChild(skipCb);
      skipLabel.appendChild(skipText);
      headerRow.appendChild(skipLabel);
      card.appendChild(headerRow);

      // 問題
      var qDiv = document.createElement('div');
      qDiv.className = 'segment-question';
      qDiv.textContent = seg.question;
      card.appendChild(qDiv);

      // 可編輯文字框
      var textarea = document.createElement('textarea');
      textarea.className = 'segment-textarea';
      textarea.value = partData.text || '';
      textarea.setAttribute('aria-label', seg.label + ' 描述內容');
      card.appendChild(textarea);

      // 這句的效果（note）
      var noteDiv = document.createElement('div');
      noteDiv.className = 'segment-note';
      noteDiv.textContent = '這句的效果：' + (partData.note || '');
      card.appendChild(noteDiv);

      // 這段在做什麼（通用作用，預設收合）
      var effectToggle = document.createElement('div');
      effectToggle.className = 'segment-effect-toggle';
      effectToggle.textContent = '這段在做什麼（通用作用）▾';
      card.appendChild(effectToggle);

      var effectText = document.createElement('div');
      effectText.className = 'segment-effect-text';
      effectText.textContent = seg.effect;
      effectText.style.display = 'none';
      card.appendChild(effectText);

      effectToggle.addEventListener('click', function() {
        var isHidden = effectText.style.display === 'none';
        effectText.style.display = isHidden ? 'block' : 'none';
        effectToggle.textContent = isHidden ? '收起作用說明 ▴' : '這段在做什麼（通用作用）▾';
      });

      // 少了這段會怎樣（勾選不要時顯示）
      var missingDiv = document.createElement('div');
      missingDiv.className = 'segment-missing-text';
      missingDiv.textContent = '少了這段會怎樣：' + seg.ifMissing;
      missingDiv.style.display = 'none';
      card.appendChild(missingDiv);

      // 第 ⑦ 段風格打架提醒容器
      if (segKey === 'style') {
        var conflictDiv = document.createElement('div');
        conflictDiv.className = 'segment-conflict-note';
        conflictDiv.id = 'segConflictStyle';
        conflictDiv.style.display = 'none';
        card.appendChild(conflictDiv);
      }

      // 輸入事件
      textarea.addEventListener('input', function() {
        if (!skipCb.checked) {
          state.overrides[segKey] = textarea.value;
          updateJuniorPreview();
        }
      });

      // 勾選框事件
      skipCb.addEventListener('change', function() {
        if (skipCb.checked) {
          card.classList.add('segment-disabled');
          textarea.disabled = true;
          state.overrides[segKey] = null;
          missingDiv.style.display = 'block';
        } else {
          card.classList.remove('segment-disabled');
          textarea.disabled = false;
          state.overrides[segKey] = textarea.value;
          missingDiv.style.display = 'none';
        }
        updateJuniorPreview();
      });

      // 滑鼠連動
      card.addEventListener('mouseenter', function() {
        highlightJuniorSpan(segKey, true);
      });
      card.addEventListener('mouseleave', function() {
        highlightJuniorSpan(segKey, false);
      });

      juniorSegmentsContainer.appendChild(card);
    });

    updateJuniorStyleConflict();
  }

  function highlightJuniorSpan(segKey, isHighlighted) {
    if (!juniorPreviewBox) return;
    var span = juniorPreviewBox.querySelector('.preview-segment-span[data-seg-key="' + segKey + '"]');
    if (span) {
      if (isHighlighted) {
        span.classList.add('highlighted');
      } else {
        span.classList.remove('highlighted');
      }
    }
  }

  function highlightJuniorCard(segKey, isHighlighted) {
    if (!juniorSegmentsContainer) return;
    var card = document.getElementById('segmentCard_' + segKey);
    if (card) {
      if (isHighlighted) {
        card.classList.add('highlighted');
      } else {
        card.classList.remove('highlighted');
      }
    }
  }

  function updateJuniorPreview() {
    if (!juniorPreviewBox || !state.currentTemplate) return;
    juniorPreviewBox.innerHTML = '';
    var L = LEVELS.junior;

    L.segments.forEach(function(seg) {
      var segKey = seg.key;
      var has = Object.prototype.hasOwnProperty.call(state.overrides, segKey);
      var text = has ? state.overrides[segKey] : (state.currentTemplate.parts[segKey] && state.currentTemplate.parts[segKey].text);

      if (text) {
        var span = document.createElement('span');
        span.className = 'preview-segment-span hl-' + segKey;
        span.dataset.segKey = segKey;
        span.textContent = String(text).trim();

        span.addEventListener('mouseenter', function() {
          highlightJuniorCard(segKey, true);
        });
        span.addEventListener('mouseleave', function() {
          highlightJuniorCard(segKey, false);
        });
        span.addEventListener('click', function() {
          var card = document.getElementById('segmentCard_' + segKey);
          if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });

        juniorPreviewBox.appendChild(span);
        juniorPreviewBox.appendChild(document.createTextNode(' '));
      }
    });

    var assembled = LevelsUtil.assemble('junior', state.currentTemplate, state.overrides);
    if (promptTextarea) {
      promptTextarea.value = assembled;
      updateCharCount();
    }
  }

  // =========================================================
  // 生圖流程（規格 3-4）
  // =========================================================
  var tipsCycle = [
    'AI 正在想像你的畫面…',
    'AI 正在仔細勾勒輪廓線條…',
    'AI 正在為作品調配明亮色彩…',
    '正在進行細節潤飾與光影修飾…',
    '作品快要完成了，請稍候片刻…'
  ];
  var tipsInterval = null;

  function startLoadingAnimation() {
    state.loading = true;
    refreshStartButton();
    if (stageEmptyState) stageEmptyState.style.display = 'none';
    if (resultCard) resultCard.style.display = 'none';
    loadingBox.style.display = 'block';
    progressBar.style.width = '10%';
    var tipIdx = 0;
    loadingTips.textContent = tipsCycle[0];

    var progress = 10;
    tipsInterval = setInterval(function() {
      tipIdx = (tipIdx + 1) % tipsCycle.length;
      loadingTips.textContent = tipsCycle[tipIdx];
      if (progress < 88) {
        progress += Math.floor(Math.random() * 15) + 5;
        progressBar.style.width = progress + '%';
      }
    }, 1800);
  }

  function stopLoadingAnimation() {
    if (tipsInterval) clearInterval(tipsInterval);
    progressBar.style.width = '100%';
    setTimeout(function() {
      loadingBox.style.display = 'none';
      state.loading = false;
      refreshStartButton();
    }, 300);
  }

  function formatArtworkLabel(art) {
    if (!art) return '';
    var labelPrompt = art.prompt || '';
    if (labelPrompt.length > 16) {
      labelPrompt = labelPrompt.substring(0, 16) + '…';
    }
    var styleName = '';
    var styleObj = getStyleObj(art.style);
    if (styleObj && styleObj.label) {
      styleName = styleObj.label.replace(/\p{Extended_Pictographic}️?/gu, '').trim();
    }
    var modelLabel = '';
    if (art.model && state.availableModels.length > 1) {
      var foundModel = state.availableModels.find(function(m) { return m.id === art.model; });
      modelLabel = (foundModel && foundModel.label) ? foundModel.label : art.model;
    }
    return '《' + labelPrompt + '》・' + (styleName ? styleName + '・' : '') + (modelLabel ? modelLabel + '・' : '') + 'AI 生成';
  }

  if (startBtn) {
    startBtn.addEventListener('click', function() {
      hideAlert();

      var prompt = '';
      if (state.level === 'middle') {
        prompt = LevelsUtil.assemble('middle', state.currentTemplate, state.overrides);
      } else {
        prompt = (promptTextarea.value || '').trim();
      }

      if (!prompt) {
        showAlert('warning', '請在上方輸入想讓 AI 畫出的描述喔！');
        if (state.level !== 'middle' && promptTextarea) promptTextarea.focus();
        return;
      }

      var maxLimit = (state.level && LEVELS[state.level]) ? LEVELS[state.level].maxLength : 600;
      if (prompt.length > maxLimit) {
        showAlert('danger', '描述長度超過 ' + maxLimit + ' 字囉，請精簡一下！');
        return;
      }

      if (/[<>]/.test(prompt)) {
        showAlert('danger', '描述中請勿包含 < 或 > 等符號喔！');
        return;
      }

      if (state.mode === 'photo' && !state.photoBase64) {
        showAlert('warning', '照片模式需要先拍照或上傳一張照片喔！');
        return;
      }

      var code = localStorage.getItem('ai_portal_class_code') || '';
      startLoadingAnimation();

      var reqPayload = {
        mode: state.mode,
        style: state.selectedStyle,
        prompt: prompt,
        classCode: code,
        entry: 'helper'
      };
      if (state.selectedModel) {
        reqPayload.modelId = state.selectedModel;
      }
      if (state.mode === 'photo') {
        reqPayload.image = state.photoBase64;
        reqPayload.imageMime = state.photoMime || 'image/jpeg';
      }

      sendGenerateRequest(reqPayload);
    });
  }

  function sendGenerateRequest(reqPayload) {
    ApiClient.generate(reqPayload).then(function(res) {
      stopLoadingAnimation();

      if (!res.ok) {
        if (!state.currentArtwork && stageEmptyState) {
          stageEmptyState.style.display = 'flex';
        }
        handleGenerateError(res.code, res.message, reqPayload);
        return;
      }

      // 成功生成
      state.busyRetryCount = 0;
      var imgData = res.data;
      var fullImgSrc = 'data:' + (imgData.mime || 'image/png') + ';base64,' + imgData.image;

      state.currentArtwork = {
        src: fullImgSrc,
        rawBase64: imgData.image,
        mime: imgData.mime || 'image/png',
        style: reqPayload.style || state.selectedStyle,
        model: imgData.model || reqPayload.modelId || state.selectedModel,
        prompt: reqPayload.prompt,
        uploaded: false,
        uploadedFileName: ''
      };

      // 顯示大圖與成果卡片，並重置新圖片的上傳狀態
      artworkImage.src = fullImgSrc;
      var artworkLabel = document.getElementById('artworkLabel');
      if (artworkLabel) {
        artworkLabel.textContent = formatArtworkLabel(state.currentArtwork);
      }
      resetUploadPanelForArtwork(state.currentArtwork);
      if (stageEmptyState) stageEmptyState.style.display = 'none';
      resultCard.style.display = 'block';
      if (window.innerWidth < 980) {
        resultCard.scrollIntoView({ behavior: 'smooth' });
      }

      // 更新今日與裝置額度
      if (remainingBadge && imgData.remainingToday !== undefined) {
        var devRem = (imgData.deviceRemaining !== undefined) ? imgData.deviceRemaining : imgData.remainingToday;
        remainingBadge.textContent = '你今天還可以畫 ' + devRem + ' 張';
        remainingBadge.title = '全班今日剩餘：' + imgData.remainingToday + ' 張';
      }

      addToSessionGallery(state.currentArtwork);

      // 冷卻倒數
      startCooldown(state.cooldownSec);
    });
  }

  // 錯誤處理
  function handleGenerateError(code, customMessage, retryPayload) {
    var friendlyMsg = customMessage || ApiClient.ERROR_MESSAGES[code] || 'AI 暫時忙不過來，稍後再試！';

    switch (code) {
      case 'BUSY':
        if (state.busyRetryCount < 3) {
          state.busyRetryCount++;
          state.retryPending = true;
          refreshStartButton();
          var waitSec = 5;
          showAlert('warning', '目前排隊人數較多，' + waitSec + ' 秒後自動重試（第 ' + state.busyRetryCount + ' / 3 次）…');
          var retryInterval = setInterval(function() {
            waitSec--;
            if (waitSec <= 0) {
              clearInterval(retryInterval);
              state.retryPending = false;
              startLoadingAnimation();
              sendGenerateRequest(retryPayload);
            } else {
              showAlert('warning', '目前排隊人數較多，' + waitSec + ' 秒後自動重試（第 ' + state.busyRetryCount + ' / 3 次）…');
            }
          }, 1000);
        } else {
          state.busyRetryCount = 0;
          state.retryPending = false;
          refreshStartButton();
          showAlert('danger', '目前排隊人數過多，請稍等片刻後再按一次畫圖按鈕。');
        }
        break;

      case 'COOLDOWN':
        var matchSec = friendlyMsg.match(/(\d+)\s*秒/);
        var sec = matchSec ? parseInt(matchSec[1], 10) : state.cooldownSec;
        startCooldown(sec);
        showAlert('warning', friendlyMsg);
        break;

      case 'BAD_CODE':
        showAlert('danger', friendlyMsg);
        if (classCodeCard) classCodeCard.style.display = 'block';
        if (mainWorkspace) mainWorkspace.style.display = 'none';
        break;

      case 'DEVICE_BLOCKED':
        state.deviceBlocked = true;
        refreshStartButton();
        showAlert('danger', friendlyMsg);
        break;

      case 'CLOSED':
        state.serverOpen = false;
        refreshStartButton();
        showAlert('danger', friendlyMsg);
        break;

      case 'ENTRY_CLOSED':
        refreshStartButton();
        showAlert('danger', friendlyMsg);
        break;

      case 'DAILY_LIMIT':
      case 'DEVICE_LIMIT':
      case 'BLOCKED_PROMPT':
      case 'SAFETY_BLOCKED':
      case 'BAD_REQUEST':
      case 'PROVIDER_ERROR':
      default:
        showAlert('danger', friendlyMsg);
        break;
    }
  }

  // 冷卻倒數
  function startCooldown(seconds) {
    if (state.cooldownTimer) clearInterval(state.cooldownTimer);
    state.cooldownRemaining = seconds;
    refreshStartButton();

    if (seconds <= 0) return;

    state.cooldownTimer = setInterval(function() {
      state.cooldownRemaining--;
      if (state.cooldownRemaining <= 0) {
        clearInterval(state.cooldownTimer);
        state.cooldownTimer = null;
        state.cooldownRemaining = 0;
      }
      refreshStartButton();
    }, 1000);
  }

  // 電腦下載 / 平板儲存到照片
  if (downloadBtn) {
    downloadBtn.addEventListener('click', function() {
      if (!state.currentArtwork || downloadBtn.disabled) return;
      var filename = '我的AI畫作_' + Date.now() + '.png';
      // 加浮水印與轉檔需要幾秒，先鎖住按鈕並顯示「準備中…」，避免學生以為沒反應而連按
      var idleText = state.isTablet ? '儲存到照片' : '下載這張';
      downloadBtn.disabled = true;
      downloadBtn.textContent = '準備中…';
      function restoreSaveBtn() {
        downloadBtn.disabled = false;
        downloadBtn.textContent = idleText;
      }
      if (state.isTablet) {
        ImageHelper.saveToPhotosWithWatermark(state.currentArtwork.src, state.currentArtwork.mime, filename)
          .then(function(result) {
            restoreSaveBtn();
            if (result && result.method === 'share') {
              showAlert('warning', '完成！如果你點了「儲存影像」，作品已經存進照片相簿囉（右下角標有 AI 生成字樣）');
            } else if (result && result.method === 'fallback-download') {
              showAlert('warning', '作品已下載，也可長按上方作品圖片選「加入照片」儲存喔！');
            }
          })
          .catch(function(err) {
            restoreSaveBtn();
            showAlert('danger', (err && err.message) ? err.message : '儲存圖片時發生錯誤，請長按圖片儲存');
          });
      } else {
        ImageHelper.downloadWithWatermark(state.currentArtwork.src, state.currentArtwork.mime, filename)
          .then(function() {
            restoreSaveBtn();
            showAlert('warning', '作品已下載完成！右下角標有「AI 生成」字樣。');
          })
          .catch(function(err) {
            restoreSaveBtn();
            showAlert('danger', (err && err.message) ? err.message : '下載圖片時發生錯誤');
          });
      }
    });
  }

  // 再畫一張
  if (restartBtn) {
    restartBtn.addEventListener('click', function() {
      resultCard.style.display = 'none';
      if (stageEmptyState) stageEmptyState.style.display = 'flex';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  // 本節課的作品縮圖列
  function addToSessionGallery(artwork) {
    state.sessionGallery.unshift(artwork);
    renderGallery();
  }

  function renderGallery() {
    if (!galleryStrip) return;
    galleryStrip.innerHTML = '';
    var artworkLabel = document.getElementById('artworkLabel');
    state.sessionGallery.forEach(function(art, idx) {
      var img = document.createElement('img');
      img.src = art.src;
      img.alt = '作品 ' + (idx + 1);
      img.className = 'gallery-thumb' + (idx === 0 ? ' active' : '');
      img.addEventListener('click', function() {
        document.querySelectorAll('.gallery-thumb').forEach(function(t) { t.classList.remove('active'); });
        img.classList.add('active');
        state.currentArtwork = art;
        artworkImage.src = art.src;
        if (artworkLabel) {
          artworkLabel.textContent = formatArtworkLabel(art);
        }
        resetUploadPanelForArtwork(art);
        if (stageEmptyState) stageEmptyState.style.display = 'none';
        resultCard.style.display = 'block';
        if (window.innerWidth < 980) {
          resultCard.scrollIntoView({ behavior: 'smooth' });
        }
      });
      galleryStrip.appendChild(img);
    });
  }

  // 友善警告橫幅控制
  function showAlert(type, message) {
    if (!alertBox || !alertText) return;
    alertBox.className = 'alert-box ' + (type === 'danger' ? 'danger' : 'warning');
    if (alertIcon) alertIcon.textContent = '';
    alertText.textContent = message;
    alertBox.style.display = 'flex';
    // 浮動提示固定在畫面上方，不再捲動版面；一般提示 6 秒、錯誤 10 秒後自動收起，點一下也可關閉
    if (alertTimer) clearTimeout(alertTimer);
    alertTimer = setTimeout(hideAlert, type === 'danger' ? 10000 : 6000);
  }

  var alertTimer = null;
  if (alertBox) {
    alertBox.addEventListener('click', function() { hideAlert(); });
  }

  function hideAlert() {
    if (alertTimer) { clearTimeout(alertTimer); alertTimer = null; }
    if (alertBox) alertBox.style.display = 'none';
  }

  // 啟動程序：等狀態回來（通行碼 → 選工具）後才初始化年段
  state.entryChosen = readEntryChoice();
  checkStatus();
  startStatusAutoPolling();

  // 檢查 URL 參數以輔助測試模式
  var urlParams = new URLSearchParams(window.location.search);
  var requestedMode = urlParams.get('mode');
  if (requestedMode === 'photo') {
    switchMode('photo');
    if (ApiClient.isMockMode() && !state.photoBase64) {
      var sampleB64 = ImageHelper.generateMockImageBase64('照片模式範例', '書桌上的彩色小玩偶', 400);
      state.photoBase64 = sampleB64;
      state.photoMime = 'image/png';
      photoPreviewImg.src = 'data:image/png;base64,' + sampleB64;
      photoPreviewBox.style.display = 'inline-block';
      if (uploadBtnGroup) uploadBtnGroup.style.display = 'none';
    }
  }

  var mockCode = ApiClient.getMockErrorCode();
  if (mockCode) {
    if (mockCode === 'CLOSED') {
      showAlert('danger', ApiClient.ERROR_MESSAGES.CLOSED);
      statusLight.className = 'status-indicator closed';
      statusLight.textContent = '還沒開放';
      state.serverOpen = false;
      refreshStartButton();
    } else if (mockCode === 'DAILY_LIMIT') {
      showAlert('danger', ApiClient.ERROR_MESSAGES.DAILY_LIMIT);
      if (remainingBadge) remainingBadge.textContent = '你今天還可以畫 0 張';
      state.serverOpen = false;
      refreshStartButton();
    } else if (mockCode === 'DEVICE_LIMIT') {
      showAlert('danger', ApiClient.ERROR_MESSAGES.DEVICE_LIMIT);
      if (remainingBadge) {
        remainingBadge.textContent = '你今天還可以畫 0 張';
        remainingBadge.title = '全班今日剩餘：180 張';
      }
      state.serverOpen = false;
      refreshStartButton();
    } else if (mockCode === 'COOLDOWN') {
      handleGenerateError('COOLDOWN', ApiClient.ERROR_MESSAGES.COOLDOWN.replace('{n}', '20'));
    } else if (mockCode === 'BUSY') {
      handleGenerateError('BUSY', ApiClient.ERROR_MESSAGES.BUSY, {});
    } else if (mockCode === 'BAD_CODE') {
      handleGenerateError('BAD_CODE', ApiClient.ERROR_MESSAGES.BAD_CODE);
    } else if (mockCode === 'DEVICE_BLOCKED') {
      handleGenerateError('DEVICE_BLOCKED', ApiClient.ERROR_MESSAGES.DEVICE_BLOCKED);
    } else if (mockCode === 'BLOCKED_PROMPT') {
      if (promptTextarea) promptTextarea.value = '一把發光的手槍';
      updateCharCount();
      handleGenerateError('BLOCKED_PROMPT', ApiClient.ERROR_MESSAGES.BLOCKED_PROMPT);
    } else if (mockCode === 'SAFETY_BLOCKED') {
      if (promptTextarea) promptTextarea.value = '奇幻冒險角色';
      updateCharCount();
      handleGenerateError('SAFETY_BLOCKED', ApiClient.ERROR_MESSAGES.SAFETY_BLOCKED);
    } else if (ApiClient.ERROR_MESSAGES[mockCode]) {
      handleGenerateError(mockCode, ApiClient.ERROR_MESSAGES[mockCode]);
    }
  }
});
