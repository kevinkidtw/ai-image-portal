// site/assets/quick.js — 獨立關鍵字快速生圖頁（三步驟專注精靈）

document.addEventListener('DOMContentLoaded', function() {
  var state = {
    entered: false, // 已進入快速生圖室（之後老師關閉也不踢出）
    step: 1, // 1 | 2 | 3
    mode: 'text', // 'text' | 'photo'
    selectedStyle: 'pixar',
    availableModels: [],
    selectedModel: '',
    promptHelperEnabled: true,
    selectedKeywords: [],
    expandingPrompt: false,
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
    statusTimer: null,
    sessionGallery: [],
    currentArtwork: null,
    isTablet: ImageHelper.isTabletOrMobile(),
    uploadConfig: { enabled: false, schools: [], maxPerStudent: 3 },
    uploading: false,
    uploadInfoTimer: null
  };

  // DOM 引用
  var mockBanner = document.getElementById('mockBanner');
  var siteTitle = document.getElementById('siteTitle');
  var schoolName = document.getElementById('schoolName');
  var statusLight = document.getElementById('statusLight');
  var remainingBadge = document.getElementById('remainingBadge');
  var alertBox = document.getElementById('alertBox');
  var alertText = document.getElementById('alertText');
  var alertIcon = document.getElementById('alertIcon');
  var classCodeCard = document.getElementById('classCodeCard');
  var quickClosedCard = document.getElementById('quickClosedCard');
  var classCodeInput = document.getElementById('classCodeInput');
  var classCodeBtn = document.getElementById('classCodeBtn');
  var classCodeNotice = document.getElementById('classCodeNotice');

  var quickWorkspace = document.getElementById('quickWorkspace');
  var stepNavBtns = [
    document.getElementById('stepNavBtn1'),
    document.getElementById('stepNavBtn2'),
    document.getElementById('stepNavBtn3')
  ];
  var stepPanels = [
    document.getElementById('stepPanel1'),
    document.getElementById('stepPanel2'),
    document.getElementById('stepPanel3')
  ];
  var stepPrevBtn = document.getElementById('stepPrevBtn');
  var stepNextBtn = document.getElementById('stepNextBtn');
  var stepIndicatorText = document.getElementById('stepIndicatorText');

  // 步驟 1
  var quickModeTextBtn = document.getElementById('quickModeTextBtn');
  var quickModePhotoBtn = document.getElementById('quickModePhotoBtn');
  var quickPhotoSection = document.getElementById('quickPhotoSection');
  var quickCameraInput = document.getElementById('quickCameraInput');
  var quickAlbumInput = document.getElementById('quickAlbumInput');
  var quickCameraBtn = document.getElementById('quickCameraBtn');
  var quickAlbumBtn = document.getElementById('quickAlbumBtn');
  var quickUploadBtnGroup = document.getElementById('quickUploadBtnGroup');
  var quickPhotoPreviewBox = document.getElementById('quickPhotoPreviewBox');
  var quickPhotoPreviewImg = document.getElementById('quickPhotoPreviewImg');
  var quickRemovePhotoBtn = document.getElementById('quickRemovePhotoBtn');
  var quickModelSection = document.getElementById('quickModelSection');
  var quickModelsGrid = document.getElementById('quickModelsGrid');
  var quickStylesGrid = document.getElementById('quickStylesGrid');

  // 步驟 2
  var quickSelectionSummary = document.getElementById('quickSelectionSummary');
  var quickBackToStep1Btn = document.getElementById('quickBackToStep1Btn');
  var quickKeywordBox = document.getElementById('quickKeywordBox');
  var quickKeywordCategories = document.getElementById('quickKeywordCategories');
  var quickSelectedSummary = document.getElementById('quickSelectedSummary');
  var quickClearKeywordsBtn = document.getElementById('quickClearKeywordsBtn');
  var quickExpandPromptBtn = document.getElementById('quickExpandPromptBtn');
  var quickExpandStatus = document.getElementById('quickExpandStatus');
  var quickPromptTextarea = document.getElementById('quickPromptTextarea');
  var quickCharCounter = document.getElementById('quickCharCounter');

  // 步驟 3
  var quickStageEmpty = document.getElementById('quickStageEmpty');
  var quickLoadingBox = document.getElementById('quickLoadingBox');
  var quickProgressBar = document.getElementById('quickProgressBar');
  var quickLoadingTips = document.getElementById('quickLoadingTips');
  var quickResultBox = document.getElementById('quickResultBox');
  var quickArtworkImage = document.getElementById('quickArtworkImage');
  var quickArtworkLabel = document.getElementById('quickArtworkLabel');
  var quickDownloadBtn = document.getElementById('quickDownloadBtn');
  var quickRestartBtn = document.getElementById('quickRestartBtn');
  var quickSavePhotoHint = document.getElementById('quickSavePhotoHint');
  var quickUploadToggleBtn = document.getElementById('quickUploadToggleBtn');
  var quickUploadWorkPanel = document.getElementById('quickUploadWorkPanel');
  var quickUploadSchoolSelect = document.getElementById('quickUploadSchoolSelect');
  var quickUploadNameInput = document.getElementById('quickUploadNameInput');
  var quickUploadQuotaHint = document.getElementById('quickUploadQuotaHint');
  var quickUploadConfirmBtn = document.getElementById('quickUploadConfirmBtn');
  var quickUploadCancelBtn = document.getElementById('quickUploadCancelBtn');
  var quickUploadResultMsg = document.getElementById('quickUploadResultMsg');
  var quickUploadFooterNotice = document.getElementById('quickUploadFooterNotice');
  var quickGalleryStrip = document.getElementById('quickGalleryStrip');

  if (siteTitle) siteTitle.textContent = (CONFIG.SITE_NAME ? CONFIG.SITE_NAME + ' — 快速生圖' : 'AI 快速生圖室');
  if (schoolName && CONFIG.SCHOOL_NAME) {
    schoolName.textContent = CONFIG.SCHOOL_NAME + ' · 選關鍵字，讓 AI 協助寫提示詞並畫出作品';
  }
  if (ApiClient.isMockMode() && mockBanner) {
    mockBanner.style.display = 'flex';
  }

  if (quickDownloadBtn) {
    quickDownloadBtn.textContent = state.isTablet ? '儲存到照片' : '下載這張';
  }
  if (quickSavePhotoHint && state.isTablet) {
    quickSavePhotoHint.textContent = '點「儲存到照片」後，在系統選單點「儲存影像」就會存進相簿';
    quickSavePhotoHint.style.display = 'block';
  }

  function cleanLabelText(raw) {
    return String(raw || '').replace(/\p{Extended_Pictographic}️?/gu, '').trim();
  }

  function getStyleObj(styleId) {
    var found = ApiClient.STYLES.find(function(s) { return s.id === styleId; });
    return found || { id: styleId, label: styleId };
  }

  function getSelectedModelLabel() {
    var found = state.availableModels.find(function(m) { return m.id === state.selectedModel; });
    return found ? (found.label || found.id) : (state.selectedModel || '預設畫家');
  }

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

  function updateSummaryBar() {
    if (!quickSelectionSummary) return;
    var modeName = state.mode === 'photo' ? '照片變風格' : '文字畫圖';
    var styleName = cleanLabelText(getStyleObj(state.selectedStyle).label);
    var modelName = getSelectedModelLabel();
    quickSelectionSummary.textContent = '已選條件：' + modeName + ' ・ ' + modelName + ' ・ ' + styleName;
  }

  function refreshActionButtons() {
    if (stepPrevBtn) {
      stepPrevBtn.disabled = (state.step === 1);
      stepPrevBtn.style.visibility = (state.step === 1) ? 'hidden' : 'visible';
    }
    if (stepIndicatorText) {
      stepIndicatorText.textContent = '第 ' + state.step + ' 步，共 3 步';
    }
    if (!stepNextBtn) return;

    stepNextBtn.classList.remove('wait');
    if (state.step === 1) {
      stepNextBtn.disabled = false;
      stepNextBtn.textContent = '下一步：寫提示詞';
      return;
    }

    if (state.step === 2) {
      var canPress = state.serverOpen &&
                     !state.loading &&
                     state.cooldownRemaining <= 0 &&
                     !state.retryPending &&
                     !state.deviceBlocked;
      stepNextBtn.disabled = !canPress;

      if (state.loading) {
        stepNextBtn.textContent = 'AI 正在畫…';
      } else if (state.retryPending) {
        stepNextBtn.textContent = '排隊自動重試中…';
      } else if (state.cooldownRemaining > 0) {
        stepNextBtn.classList.add('wait');
        stepNextBtn.textContent = '休息一下，還有 ' + state.cooldownRemaining + ' 秒';
      } else if (!state.serverOpen) {
        stepNextBtn.textContent = '還沒開放';
      } else if (state.deviceBlocked) {
        stepNextBtn.textContent = '請找老師協助';
      } else {
        stepNextBtn.textContent = '開始畫！';
      }
      return;
    }

    stepNextBtn.disabled = state.loading;
    stepNextBtn.textContent = '再畫一張';
  }

  function goToStep(stepNum) {
    if (stepNum < 1 || stepNum > 3) return;
    state.step = stepNum;
    for (var i = 0; i < 3; i++) {
      var active = (i + 1 === stepNum);
      if (stepNavBtns[i]) {
        if (active) stepNavBtns[i].classList.add('active');
        else stepNavBtns[i].classList.remove('active');
      }
      if (stepPanels[i]) {
        stepPanels[i].style.display = active ? 'flex' : 'none';
      }
    }
    if (stepNum === 2) {
      updateSummaryBar();
    }
    refreshActionButtons();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  stepNavBtns.forEach(function(btn) {
    if (!btn) return;
    btn.addEventListener('click', function() {
      var target = parseInt(btn.dataset.step, 10);
      goToStep(target);
    });
  });

  if (quickBackToStep1Btn) {
    quickBackToStep1Btn.addEventListener('click', function() { goToStep(1); });
  }

  if (stepPrevBtn) {
    stepPrevBtn.addEventListener('click', function() {
      if (state.step > 1) goToStep(state.step - 1);
    });
  }

  // 模式切換
  function switchMode(newMode) {
    state.mode = newMode;
    if (quickModeTextBtn && quickModePhotoBtn && quickPhotoSection) {
      if (newMode === 'text') {
        quickModeTextBtn.classList.add('active');
        quickModePhotoBtn.classList.remove('active');
        quickPhotoSection.style.display = 'none';
      } else {
        quickModeTextBtn.classList.remove('active');
        quickModePhotoBtn.classList.add('active');
        quickPhotoSection.style.display = 'block';
      }
    }
    updateSummaryBar();
  }

  if (quickModeTextBtn) quickModeTextBtn.addEventListener('click', function() { switchMode('text'); });
  if (quickModePhotoBtn) quickModePhotoBtn.addEventListener('click', function() { switchMode('photo'); });

  function handlePhotoSelected(file) {
    if (!file) return;
    ImageHelper.compressImage(file, 1024, 0.85).then(function(result) {
      state.photoBase64 = result.base64;
      state.photoMime = result.mime;
      quickPhotoPreviewImg.src = result.dataUrl;
      quickPhotoPreviewBox.style.display = 'inline-block';
      if (quickUploadBtnGroup) quickUploadBtnGroup.style.display = 'none';
    }).catch(function(err) {
      showAlert('danger', err.message || '照片壓縮失敗，請換一張再試');
    });
  }

  if (quickCameraBtn && quickCameraInput) {
    quickCameraBtn.addEventListener('click', function() { quickCameraInput.click(); });
    quickCameraInput.addEventListener('change', function(e) {
      handlePhotoSelected(e.target.files && e.target.files[0]);
    });
  }

  if (quickAlbumBtn && quickAlbumInput) {
    quickAlbumBtn.addEventListener('click', function() { quickAlbumInput.click(); });
    quickAlbumInput.addEventListener('change', function(e) {
      handlePhotoSelected(e.target.files && e.target.files[0]);
    });
  }

  if (quickRemovePhotoBtn) {
    quickRemovePhotoBtn.addEventListener('click', function() {
      state.photoBase64 = '';
      state.photoMime = '';
      if (quickCameraInput) quickCameraInput.value = '';
      if (quickAlbumInput) quickAlbumInput.value = '';
      quickPhotoPreviewBox.style.display = 'none';
      if (quickUploadBtnGroup) quickUploadBtnGroup.style.display = 'flex';
    });
  }

  // 渲染模型選擇
  function renderModels() {
    if (!quickModelSection || !quickModelsGrid) return;
    var models = state.availableModels || [];
    if (models.length === 0) {
      state.selectedModel = '';
      quickModelSection.style.display = 'none';
      return;
    }

    if (!models.some(function(m) { return m.id === state.selectedModel; })) {
      state.selectedModel = models[0].id;
    }

    if (models.length < 2) {
      quickModelSection.style.display = 'none';
      return;
    }

    quickModelSection.style.display = 'block';
    quickModelsGrid.innerHTML = '';

    models.forEach(function(m) {
      var card = document.createElement('div');
      card.className = 'model-card' + (m.id === state.selectedModel ? ' selected' : '');
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');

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
        quickModelsGrid.querySelectorAll('.model-card').forEach(function(c) { c.classList.remove('selected'); });
        card.classList.add('selected');
        state.selectedModel = m.id;
        updateSummaryBar();
      }

      card.addEventListener('click', pickModel);
      card.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pickModel();
        }
      });

      quickModelsGrid.appendChild(card);
    });
  }

  // 渲染畫風選擇
  function renderStyles() {
    if (!quickStylesGrid) return;
    quickStylesGrid.innerHTML = '';
    ApiClient.STYLES.forEach(function(s) {
      var card = document.createElement('div');
      card.className = 'style-card' + (s.id === state.selectedStyle ? ' selected' : '');
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');

      var nameEl = document.createElement('div');
      nameEl.className = 'style-name';
      nameEl.textContent = cleanLabelText(s.label || s.id);
      card.appendChild(nameEl);

      function pickStyle() {
        quickStylesGrid.querySelectorAll('.style-card').forEach(function(c) { c.classList.remove('selected'); });
        card.classList.add('selected');
        state.selectedStyle = s.id;
        updateSummaryBar();
      }

      card.addEventListener('click', pickStyle);
      card.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pickStyle();
        }
      });

      quickStylesGrid.appendChild(card);
    });
  }

  // 關鍵字與 AI 一鍵生成範例提示詞
  function updateKeywordsSummary() {
    if (quickSelectedSummary) {
      if (state.selectedKeywords.length === 0) {
        quickSelectedSummary.textContent = '尚未挑選關鍵字（最多 10 個）';
      } else {
        quickSelectedSummary.textContent = '已選（' + state.selectedKeywords.length + '/10）：' + state.selectedKeywords.join('、');
      }
    }
    if (quickExpandPromptBtn) {
      quickExpandPromptBtn.disabled = state.expandingPrompt || state.selectedKeywords.length === 0;
    }
  }

  function setExpandStatus(msg, isError) {
    if (!quickExpandStatus) return;
    if (!msg) {
      quickExpandStatus.textContent = '';
      quickExpandStatus.style.display = 'none';
      quickExpandStatus.className = 'keyword-status-text';
      return;
    }
    quickExpandStatus.textContent = msg;
    quickExpandStatus.className = 'keyword-status-text' + (isError ? ' error' : '');
    quickExpandStatus.style.display = 'block';
  }

  function renderKeywords() {
    if (!quickKeywordCategories || typeof KEYWORDS_DATA === 'undefined') return;
    quickKeywordCategories.innerHTML = '';

    KEYWORDS_DATA.forEach(function(cat) {
      var row = document.createElement('div');
      row.className = 'keyword-category-row';

      var label = document.createElement('div');
      label.className = 'keyword-category-label';
      label.textContent = cat.label;
      row.appendChild(label);

      var wrap = document.createElement('div');
      wrap.className = 'keyword-chips-wrap';

      cat.items.forEach(function(word) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'keyword-chip' + (state.selectedKeywords.indexOf(word) !== -1 ? ' selected' : '');
        chip.textContent = word;

        chip.addEventListener('click', function() {
          setExpandStatus('', false);
          var idx = state.selectedKeywords.indexOf(word);
          if (idx !== -1) {
            state.selectedKeywords.splice(idx, 1);
            chip.classList.remove('selected');
          } else {
            if (state.selectedKeywords.length >= 10) {
              setExpandStatus('最多只能選 10 個關鍵字喔，先取消一個再選！', true);
              return;
            }
            state.selectedKeywords.push(word);
            chip.classList.add('selected');
          }
          updateKeywordsSummary();
        });

        wrap.appendChild(chip);
      });

      row.appendChild(wrap);
      quickKeywordCategories.appendChild(row);
    });

    updateKeywordsSummary();
  }

  if (quickClearKeywordsBtn) {
    quickClearKeywordsBtn.addEventListener('click', function() {
      state.selectedKeywords = [];
      setExpandStatus('', false);
      renderKeywords();
    });
  }

  if (quickExpandPromptBtn) {
    quickExpandPromptBtn.addEventListener('click', function() {
      if (state.expandingPrompt || state.selectedKeywords.length === 0) return;
      state.expandingPrompt = true;
      quickExpandPromptBtn.disabled = true;
      quickExpandPromptBtn.textContent = 'AI 正在組寫提示詞…';
      setExpandStatus('正在請 AI 把你挑選的關鍵字組合成完整範例提示詞…', false);

      var code = localStorage.getItem('ai_portal_class_code') || '';
      ApiClient.expandPrompt({
        keywords: state.selectedKeywords.slice(),
        level: 'upper',
        style: state.selectedStyle,
        classCode: code,
        entry: 'quick'
      }).then(function(res) {
        state.expandingPrompt = false;
        quickExpandPromptBtn.textContent = 'AI 一鍵生成範例提示詞';
        updateKeywordsSummary();

        if (!res.ok) {
          setExpandStatus(res.message || '暫時無法生成範例提示詞，請稍後再試', true);
          return;
        }

        var generated = (res.data && res.data.prompt) ? String(res.data.prompt).trim() : '';
        if (!generated) {
          setExpandStatus('AI 沒有回傳內容，請再試一次', true);
          return;
        }

        if (quickPromptTextarea) {
          quickPromptTextarea.value = generated;
          updateCharCount();
        }
        setExpandStatus('已填入下方描述框！你可以直接按下「開始畫！」，或繼續微調文字。', false);
      });
    });
  }

  function updateCharCount() {
    if (!quickPromptTextarea || !quickCharCounter) return;
    var len = (quickPromptTextarea.value || '').length;
    quickCharCounter.textContent = len + ' / 600';
    quickCharCounter.style.color = len > 600 ? 'var(--danger)' : 'var(--ink-2)';
  }

  if (quickPromptTextarea) {
    quickPromptTextarea.addEventListener('input', updateCharCount);
  }

  // 狀態查詢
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
        renderModels();
      }

      state.promptHelperEnabled = !data.promptHelper || data.promptHelper.enabled !== false;
      if (quickKeywordBox) {
        quickKeywordBox.style.display = state.promptHelperEnabled ? 'block' : 'none';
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
        var devRem = (data.deviceRemaining !== undefined) ? data.deviceRemaining : data.remainingToday;
        remainingBadge.textContent = '你今天還可以畫 ' + devRem + ' 張';
        if (data.remainingToday !== undefined) {
          remainingBadge.title = '全班今日剩餘：' + data.remainingToday + ' 張';
        }
      }

      if (data.needCode && (!savedCode || data.codeOk === false)) {
        if (classCodeCard) classCodeCard.style.display = 'block';
        if (quickWorkspace) quickWorkspace.style.display = 'none';
        if (quickClosedCard) quickClosedCard.style.display = 'none';
        if (classCodeNotice) {
          if (savedCode && data.codeOk === false) {
            classCodeNotice.textContent = '通行碼已更換，請重新輸入老師提供的新通行碼！';
            classCodeNotice.style.color = 'var(--danger)';
          } else {
            classCodeNotice.textContent = '老師會在黑板或投影幕上公布今日的 4 位數字通行碼喔！';
            classCodeNotice.style.color = 'var(--ink-2)';
          }
        }
        refreshActionButtons();
        return;
      }

      if (classCodeCard) classCodeCard.style.display = 'none';

      // 老師沒開放快速生圖室時不能進入（已在使用中的學生不踢出，生圖時後端會擋）
      if (!state.entered && data.entries && data.entries.quick === false) {
        if (quickWorkspace) quickWorkspace.style.display = 'none';
        if (quickClosedCard) quickClosedCard.style.display = 'block';
        refreshActionButtons();
        return;
      }
      state.entered = true;
      if (quickClosedCard) quickClosedCard.style.display = 'none';
      if (quickWorkspace) quickWorkspace.style.display = 'flex';

      if (data.mode && data.mode.photo === false) {
        if (quickModePhotoBtn) quickModePhotoBtn.style.display = 'none';
        switchMode('text');
      }

      applyUploadConfig(data.upload);
      updateSummaryBar();
      refreshActionButtons();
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
    if (!quickUploadResultMsg) return;
    if (!text) {
      quickUploadResultMsg.textContent = '';
      quickUploadResultMsg.style.display = 'none';
      quickUploadResultMsg.className = 'upload-result-msg';
      return;
    }
    quickUploadResultMsg.textContent = text;
    quickUploadResultMsg.className = 'upload-result-msg ' + (type === 'success' ? 'success' : 'error');
    quickUploadResultMsg.style.display = 'block';
  }

  function syncUploadButtonForCurrentArtwork() {
    if (!quickUploadToggleBtn) return;
    if (!state.uploadConfig.enabled) {
      quickUploadToggleBtn.style.display = 'none';
      if (quickUploadWorkPanel) quickUploadWorkPanel.style.display = 'none';
      return;
    }
    quickUploadToggleBtn.style.display = 'inline-flex';
    var art = state.currentArtwork;
    if (art && art.uploaded) {
      quickUploadToggleBtn.textContent = '已上傳 ✓';
      quickUploadToggleBtn.disabled = true;
      quickUploadToggleBtn.classList.add('uploaded');
    } else {
      quickUploadToggleBtn.textContent = '上傳給老師';
      quickUploadToggleBtn.disabled = false;
      quickUploadToggleBtn.classList.remove('uploaded');
    }
  }

  function resetUploadPanelForArtwork(art) {
    state.uploading = false;
    if (quickUploadConfirmBtn) {
      quickUploadConfirmBtn.disabled = false;
      quickUploadConfirmBtn.textContent = '確認上傳';
    }
    if (art && art.uploaded) {
      setUploadResultMessage('success', '已上傳！檔名：' + (art.uploadedFileName || ''));
    } else {
      setUploadResultMessage('', '');
      if (quickUploadWorkPanel) quickUploadWorkPanel.style.display = 'none';
    }
    syncUploadButtonForCurrentArtwork();
  }

  function populateUploadSchools(schools) {
    if (!quickUploadSchoolSelect) return;
    var prevVal = quickUploadSchoolSelect.value;
    var saved = loadSavedUploader();
    var targetVal = prevVal || saved.school || '';
    var list = Array.isArray(schools) ? schools : [];

    var existing = [];
    for (var i = 1; i < quickUploadSchoolSelect.options.length; i++) {
      existing.push(quickUploadSchoolSelect.options[i].value);
    }
    var same = (existing.length === list.length) && existing.every(function(v, idx) { return v === list[idx]; });
    if (!same) {
      quickUploadSchoolSelect.innerHTML = '';
      var placeholderOpt = document.createElement('option');
      placeholderOpt.value = '';
      placeholderOpt.textContent = list.length > 0 ? '請選擇學校' : '老師尚未設定學校清單';
      quickUploadSchoolSelect.appendChild(placeholderOpt);

      list.forEach(function(sch) {
        var opt = document.createElement('option');
        opt.value = sch;
        opt.textContent = sch;
        quickUploadSchoolSelect.appendChild(opt);
      });
    }

    if (targetVal && list.indexOf(targetVal) !== -1) {
      quickUploadSchoolSelect.value = targetVal;
    }
    if (quickUploadNameInput && !quickUploadNameInput.value && saved.studentName) {
      quickUploadNameInput.value = saved.studentName;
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

    if (quickUploadFooterNotice) {
      quickUploadFooterNotice.style.display = enabled ? 'block' : 'none';
    }
    if (enabled) {
      populateUploadSchools(schools);
    }
    syncUploadButtonForCurrentArtwork();
  }

  function fetchUploadInfoIfReady() {
    if (!state.uploadConfig.enabled || !quickUploadSchoolSelect || !quickUploadNameInput || !quickUploadQuotaHint) return;
    var school = quickUploadSchoolSelect.value || '';
    var studentName = (quickUploadNameInput.value || '').trim();
    if (!school || !studentName) {
      quickUploadQuotaHint.style.display = 'none';
      quickUploadQuotaHint.textContent = '';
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
          quickUploadQuotaHint.textContent = res.message || '';
          quickUploadQuotaHint.style.display = 'block';
        }
        return;
      }
      var usedLen = (res.data && Array.isArray(res.data.used)) ? res.data.used.length : 0;
      var maxCount = (res.data && res.data.max) ? res.data.max : state.uploadConfig.maxPerStudent;
      var isFull = usedLen >= maxCount;
      quickUploadQuotaHint.textContent = '你已上傳 ' + usedLen + '/' + maxCount + ' 張' +
        (isFull ? '，已經傳滿了。想換一張的話，請找老師幫忙刪掉一張' : '');
      quickUploadQuotaHint.style.display = 'block';
      // 已傳滿就先停用確認按鈕；換成其他姓名後再恢復（不影響「已上傳 ✓」狀態）
      if (quickUploadConfirmBtn) {
        if (isFull && !quickUploadConfirmBtn.disabled) {
          quickUploadConfirmBtn.disabled = true;
          quickUploadConfirmBtn.textContent = '已傳滿';
        } else if (!isFull && quickUploadConfirmBtn.textContent === '已傳滿') {
          quickUploadConfirmBtn.disabled = false;
          quickUploadConfirmBtn.textContent = '確認上傳';
        }
      }
    });
  }

  function scheduleUploadInfoFetch() {
    if (state.uploadInfoTimer) clearTimeout(state.uploadInfoTimer);
    state.uploadInfoTimer = setTimeout(fetchUploadInfoIfReady, 600);
  }

  if (quickUploadSchoolSelect) {
    quickUploadSchoolSelect.addEventListener('change', function() {
      saveUploaderInfo(quickUploadSchoolSelect.value, quickUploadNameInput ? quickUploadNameInput.value.trim() : '');
      fetchUploadInfoIfReady();
    });
  }

  if (quickUploadNameInput) {
    quickUploadNameInput.addEventListener('input', function() {
      saveUploaderInfo(quickUploadSchoolSelect ? quickUploadSchoolSelect.value : '', quickUploadNameInput.value.trim());
      scheduleUploadInfoFetch();
    });
  }

  if (quickUploadToggleBtn) {
    quickUploadToggleBtn.addEventListener('click', function() {
      if (!state.uploadConfig.enabled || !state.currentArtwork || state.currentArtwork.uploaded) return;
      if (!quickUploadWorkPanel) return;
      var isOpen = quickUploadWorkPanel.style.display !== 'none';
      if (isOpen) {
        quickUploadWorkPanel.style.display = 'none';
      } else {
        setUploadResultMessage('', '');
        populateUploadSchools(state.uploadConfig.schools);
        quickUploadWorkPanel.style.display = 'flex';
        fetchUploadInfoIfReady();
      }
    });
  }

  if (quickUploadCancelBtn) {
    quickUploadCancelBtn.addEventListener('click', function() {
      if (quickUploadWorkPanel) quickUploadWorkPanel.style.display = 'none';
    });
  }

  if (quickUploadConfirmBtn) {
    quickUploadConfirmBtn.addEventListener('click', function() {
      if (state.uploading) return;
      var art = state.currentArtwork;
      if (!art || !art.rawBase64) {
        setUploadResultMessage('error', '找不到要上傳的圖片，請重新畫一張再試試看');
        return;
      }
      if (art.uploaded) return;

      var school = quickUploadSchoolSelect ? quickUploadSchoolSelect.value : '';
      var studentName = quickUploadNameInput ? quickUploadNameInput.value.trim() : '';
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
      quickUploadConfirmBtn.disabled = true;
      quickUploadConfirmBtn.textContent = '上傳中…';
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
          quickUploadConfirmBtn.disabled = false;
          quickUploadConfirmBtn.textContent = '確認上傳';
          setUploadResultMessage('error', res.message || '上傳失敗，請稍後再試');
          return;
        }

        art.uploaded = true;
        art.uploadedFileName = res.data.fileName || '';
        quickUploadConfirmBtn.disabled = true;
        quickUploadConfirmBtn.textContent = '已上傳 ✓';

        var remainText = (res.data && res.data.remaining !== undefined) ? res.data.remaining : 0;
        var maxNum = (res.data && res.data.max) ? res.data.max : state.uploadConfig.maxPerStudent;
        var usedNum = Math.max(0, maxNum - remainText);
        if (quickUploadQuotaHint) {
          quickUploadQuotaHint.textContent = '你已上傳 ' + usedNum + '/' + maxNum + ' 張';
          quickUploadQuotaHint.style.display = 'block';
        }
        setUploadResultMessage('success', '已上傳！檔名：' + art.uploadedFileName + '（還可以再傳 ' + remainText + ' 張）');
        syncUploadButtonForCurrentArtwork();
      });
    });
  }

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

  // 載入動畫與生圖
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
    goToStep(3);
    if (quickStageEmpty) quickStageEmpty.style.display = 'none';
    if (quickResultBox) quickResultBox.style.display = 'none';
    if (quickLoadingBox) quickLoadingBox.style.display = 'block';
    if (quickProgressBar) quickProgressBar.style.width = '12%';

    var tipIdx = 0;
    if (quickLoadingTips) quickLoadingTips.textContent = tipsCycle[0];

    var progress = 12;
    tipsInterval = setInterval(function() {
      tipIdx = (tipIdx + 1) % tipsCycle.length;
      if (quickLoadingTips) quickLoadingTips.textContent = tipsCycle[tipIdx];
      if (progress < 88) {
        progress += Math.floor(Math.random() * 14) + 5;
        if (quickProgressBar) quickProgressBar.style.width = progress + '%';
      }
    }, 1800);
    refreshActionButtons();
  }

  function stopLoadingAnimation() {
    if (tipsInterval) clearInterval(tipsInterval);
    if (quickProgressBar) quickProgressBar.style.width = '100%';
    setTimeout(function() {
      if (quickLoadingBox) quickLoadingBox.style.display = 'none';
      state.loading = false;
      refreshActionButtons();
    }, 250);
  }

  function formatArtworkLabel(art) {
    if (!art) return '';
    var p = art.prompt || '';
    if (p.length > 18) p = p.substring(0, 18) + '…';
    var styleName = cleanLabelText(getStyleObj(art.style).label);
    var modelName = '';
    if (art.model && state.availableModels.length > 1) {
      var found = state.availableModels.find(function(m) { return m.id === art.model; });
      modelName = found ? (found.label || found.id) : art.model;
    }
    return '《' + p + '》・' + (styleName ? styleName + '・' : '') + (modelName ? modelName + '・' : '') + 'AI 生成';
  }

  function renderGallery() {
    if (!quickGalleryStrip) return;
    quickGalleryStrip.innerHTML = '';
    state.sessionGallery.forEach(function(art, idx) {
      var img = document.createElement('img');
      img.src = art.src;
      img.alt = '作品 ' + (idx + 1);
      img.className = 'gallery-thumb' + (idx === 0 ? ' active' : '');
      img.addEventListener('click', function() {
        quickGalleryStrip.querySelectorAll('.gallery-thumb').forEach(function(t) { t.classList.remove('active'); });
        img.classList.add('active');
        state.currentArtwork = art;
        quickArtworkImage.src = art.src;
        if (quickArtworkLabel) quickArtworkLabel.textContent = formatArtworkLabel(art);
        resetUploadPanelForArtwork(art);
        if (quickStageEmpty) quickStageEmpty.style.display = 'none';
        if (quickResultBox) quickResultBox.style.display = 'block';
      });
      quickGalleryStrip.appendChild(img);
    });
  }

  function startCooldown(seconds) {
    if (state.cooldownTimer) clearInterval(state.cooldownTimer);
    state.cooldownRemaining = seconds;
    refreshActionButtons();
    if (seconds <= 0) return;
    state.cooldownTimer = setInterval(function() {
      state.cooldownRemaining--;
      if (state.cooldownRemaining <= 0) {
        clearInterval(state.cooldownTimer);
        state.cooldownTimer = null;
        state.cooldownRemaining = 0;
      }
      refreshActionButtons();
    }, 1000);
  }

  function handleGenerateError(code, customMessage, retryPayload) {
    var msg = customMessage || ApiClient.ERROR_MESSAGES[code] || 'AI 暫時忙不過來，稍後再試！';
    switch (code) {
      case 'BUSY':
        if (state.busyRetryCount < 3) {
          state.busyRetryCount++;
          state.retryPending = true;
          refreshActionButtons();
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
          goToStep(2);
          showAlert('danger', '目前排隊人數過多，請稍等片刻後再按一次開始畫！');
        }
        break;
      case 'COOLDOWN':
        var m = msg.match(/(\d+)\s*秒/);
        startCooldown(m ? parseInt(m[1], 10) : state.cooldownSec);
        goToStep(2);
        showAlert('warning', msg);
        break;
      case 'BAD_CODE':
        showAlert('danger', msg);
        if (classCodeCard) classCodeCard.style.display = 'block';
        if (quickWorkspace) quickWorkspace.style.display = 'none';
        break;
      case 'DEVICE_BLOCKED':
        state.deviceBlocked = true;
        goToStep(2);
        showAlert('danger', msg);
        break;
      case 'CLOSED':
        state.serverOpen = false;
        goToStep(2);
        showAlert('danger', msg);
        break;
      default:
        goToStep(2);
        showAlert('danger', msg);
        break;
    }
  }

  function sendGenerateRequest(reqPayload) {
    ApiClient.generate(reqPayload).then(function(res) {
      stopLoadingAnimation();

      if (!res.ok) {
        if (!state.currentArtwork && quickStageEmpty) {
          quickStageEmpty.style.display = 'flex';
        }
        handleGenerateError(res.code, res.message, reqPayload);
        return;
      }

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

      quickArtworkImage.src = fullImgSrc;
      if (quickArtworkLabel) {
        quickArtworkLabel.textContent = formatArtworkLabel(state.currentArtwork);
      }
      resetUploadPanelForArtwork(state.currentArtwork);
      if (quickStageEmpty) quickStageEmpty.style.display = 'none';
      if (quickResultBox) quickResultBox.style.display = 'block';

      if (remainingBadge && imgData.remainingToday !== undefined) {
        var devRem = (imgData.deviceRemaining !== undefined) ? imgData.deviceRemaining : imgData.remainingToday;
        remainingBadge.textContent = '你今天還可以畫 ' + devRem + ' 張';
        remainingBadge.title = '全班今日剩餘：' + imgData.remainingToday + ' 張';
      }

      state.sessionGallery.unshift(state.currentArtwork);
      renderGallery();
      startCooldown(state.cooldownSec);
    });
  }

  function submitGenerate() {
    hideAlert();
    var prompt = (quickPromptTextarea ? quickPromptTextarea.value : '').trim();
    if (!prompt) {
      showAlert('warning', '請先挑選關鍵字生成範例，或輸入想畫的描述喔！');
      if (quickPromptTextarea) quickPromptTextarea.focus();
      return;
    }
    if (prompt.length > 600) {
      showAlert('danger', '描述長度超過 600 字囉，請精簡一下！');
      return;
    }
    if (/[<>]/.test(prompt)) {
      showAlert('danger', '描述中請勿包含 < 或 > 等符號喔！');
      return;
    }
    if (state.mode === 'photo' && !state.photoBase64) {
      showAlert('warning', '照片模式需要先拍照或上傳一張照片喔！');
      goToStep(1);
      return;
    }

    var code = localStorage.getItem('ai_portal_class_code') || '';
    var reqPayload = {
      mode: state.mode,
      style: state.selectedStyle,
      prompt: prompt,
      classCode: code,
      entry: 'quick'
    };
    if (state.selectedModel) {
      reqPayload.modelId = state.selectedModel;
    }
    if (state.mode === 'photo') {
      reqPayload.image = state.photoBase64;
      reqPayload.imageMime = state.photoMime || 'image/jpeg';
    }

    startLoadingAnimation();
    sendGenerateRequest(reqPayload);
  }

  if (stepNextBtn) {
    stepNextBtn.addEventListener('click', function() {
      if (state.step === 1) {
        goToStep(2);
      } else if (state.step === 2) {
        submitGenerate();
      } else {
        goToStep(2);
      }
    });
  }

  if (quickRestartBtn) {
    quickRestartBtn.addEventListener('click', function() {
      goToStep(2);
    });
  }

  if (quickDownloadBtn) {
    quickDownloadBtn.addEventListener('click', function() {
      if (!state.currentArtwork || quickDownloadBtn.disabled) return;
      var filename = '我的AI畫作_' + Date.now() + '.png';
      // 加浮水印與轉檔需要幾秒，先鎖住按鈕並顯示「準備中…」，避免學生以為沒反應而連按
      var idleText = state.isTablet ? '儲存到照片' : '下載這張';
      quickDownloadBtn.disabled = true;
      quickDownloadBtn.textContent = '準備中…';
      function restoreSaveBtn() {
        quickDownloadBtn.disabled = false;
        quickDownloadBtn.textContent = idleText;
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

  // 啟動
  renderStyles();
  renderKeywords();
  goToStep(1);
  checkStatus();

  if (state.statusTimer) clearInterval(state.statusTimer);
  state.statusTimer = setInterval(function() {
    if (document.visibilityState === 'visible') {
      checkStatus();
    }
  }, 15000);

  document.addEventListener('visibilitychange', function() {
    if (document.visibilityState === 'visible') {
      checkStatus();
    }
  });
});
