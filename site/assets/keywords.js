// site/assets/keywords.js — 課堂關鍵字詞卡與 Mock 範例提示詞產生器
// 純資料加上純函式，不引用 window、document、localStorage（可由 Node 測試載入）

var KEYWORDS_DATA = [
  {
    key: 'subject',
    label: '主角',
    items: ['橘色小貓', '小恐龍', '機器人', '柴犬', '小狐狸', '海龜', '獨角獸', '太空人企鵝']
  },
  {
    key: 'setting',
    label: '場景',
    items: ['星空圖書館', '珊瑚礁海底', '森林樹屋', '夜市小吃攤', '未來車站', '高山雲海', '陽光教室', '糖果城堡']
  },
  {
    key: 'action',
    label: '動作',
    items: ['開心奔跑', '專心看書', '放風箏', '演奏音樂', '一起野餐', '觀察昆蟲', '搭熱氣球', '畫水彩畫']
  },
  {
    key: 'lighting',
    label: '光線與氣氛',
    items: ['溫暖夕陽', '柔和晨光', '閃亮星光', '夢幻彩虹光', '窗邊自然光', '熱鬧節慶燈光']
  },
  {
    key: 'material',
    label: '材質與視角',
    items: ['毛絨布偶感', '木頭微縮模型', '紙雕立體感', '微微俯視角度', '近距離特寫', '廣角全景構圖']
  }
];

var KeywordsUtil = {
  /**
   * Mock 模式用的離線範例提示詞組合（正式環境由後端輕量文字 AI 生成）
   * @param {Array<string>} keywords
   * @param {string} [levelId='upper']
   * @returns {string}
   */
  buildMockPrompt: function(keywords, levelId) {
    var list = Array.isArray(keywords)
      ? keywords.map(function(k) { return String(k || '').trim(); }).filter(Boolean)
      : [];
    if (list.length === 0) {
      return '';
    }

    var joined = list.join('、');
    if (levelId === 'middle') {
      return '畫面裡有' + joined + '，色彩明亮又可愛，充滿想像力。';
    }
    if (levelId === 'junior') {
      return '以' + joined + '為核心主題創作一個故事畫面。主角生動自然地互動，周圍搭配豐富的環境細節與清楚的前後景層次，光線柔和溫暖且質感細緻，構圖平衡好閱讀，畫面中不要出現文字或浮水印。';
    }
    return '一幅充滿故事感的兒童創意插畫：畫面結合了' + joined + '，細節生動豐富、光線柔和溫暖，色彩和諧明亮，畫面中不要出現文字。';
  }
};
