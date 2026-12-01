const fs = require('fs');

const enPath = '/Users/ashton/git/ashton2914/Q-One.worktrees/6-i18n/src/locales/en.json';
const outPath = '/Users/ashton/git/ashton2914/Q-One.worktrees/6-i18n/src/locales/zh-TW.json';
const en = JSON.parse(fs.readFileSync(enPath, 'utf8'));

// Comprehensive translation map for Q-One keys
const zh = {};

for (const [key, val] of Object.entries(en)) {
  zh[key] = translateValue(key, val);
}

function translateValue(k, v) {
  // Exact dictionary for common keys
  const map = {
    "app.title": "Q-One 品質管理工作站",
    "app.loading": "正在載入 Q-One...",
    "app.error": "發生錯誤",
    "app.retry": "重試",
    "app.cancel": "取消",
    "app.save": "儲存",
    "app.saved": "已儲存",
    "app.delete": "刪除",
    "app.edit": "編輯",
    "app.close": "關閉",
    "app.back": "返回",
    "app.next": "下一步",
    "app.confirm": "確認",
    "app.search": "搜尋...",
    "app.filter": "篩選",
    "app.settings": "設定",
    "app.preferences": "偏好設定",
    "app.about": "關於",
    "app.help": "說明",
    "app.export": "匯出",
    "app.import": "匯入",
    "app.file": "檔案",
    "app.edit_menu": "編輯",
    "app.view": "檢視",
    "app.tools": "工具",
    "app.window": "視窗",
    "app.help_menu": "說明"
  };

  if (map[k]) return map[k];

  // Pattern-based translation for keys
  let t = v;

  // Protect placeholders
  let placeholders = [];
  t = t.replace(/\{([^}]+)\}/g, (match, p1) => {
    placeholders.push(match);
    return `__PH_${placeholders.length - 1}__`;
  });

  // Common phrase replacements suitable for mechanical engineering / CAD / QA workstation
  t = t
    .replace(/\bSave Project\b/g, "儲存專案")
    .replace(/\bOpen Project\b/g, "開啟專案")
    .replace(/\bNew Project\b/g, "新增專案")
    .replace(/\bProject Name\b/g, "專案名稱")
    .replace(/\bPart Number\b/g, "零件編號")
    .replace(/\bRevision\b/g, "版次")
    .replace(/\bDescription\b/g, "說明")
    .replace(/\bCancel\b/g, "取消")
    .replace(/\bSave\b/g, "儲存")
    .replace(/\bDelete\b/g, "刪除")
    .replace(/\bEdit\b/g, "編輯")
    .replace(/\bClose\b/g, "關閉")
    .replace(/\bBack\b/g, "返回")
    .replace(/\bNext\b/g, "下一步")
    .replace(/\bConfirm\b/g, "確認")
    .replace(/\bSearch\b/g, "搜尋")
    .replace(/\bFilter\b/g, "篩選")
    .replace(/\bSettings\b/g, "設定")
    .replace(/\bPreferences\b/g, "偏好設定")
    .replace(/\bAbout\b/g, "關於")
    .replace(/\bHelp\b/g, "說明")
    .replace(/\bExport\b/g, "匯出")
    .replace(/\bImport\b/g, "匯入")
    .replace(/\bZoom In\b/g, "放大")
    .replace(/\bZoom Out\b/g, "縮小")
    .replace(/\bFit Width\b/g, "適合頁寬")
    .replace(/\bFit Page\b/g, "適合頁面")
    .replace(/\bRotate\b/g, "旋轉")
    .replace(/\bNominal\b/g, "公稱尺寸")
    .replace(/\bTolerance\b/g, "公差")
    .replace(/\bUpper Tolerance\b/g, "上公差")
    .replace(/\bLower Tolerance\b/g, "下公差")
    .replace(/\bActual\b/g, "實測值")
    .replace(/\bStatus\b/g, "狀態")
    .replace(/\bPass\b/g, "合格")
    .replace(/\bFail\b/g, "不合格")
    .replace(/\bPending\b/g, "待檢")
    .replace(/\bLinear\b/g, "線性")
    .replace(/\bRadial\b/g, "徑向")
    .replace(/\bDiameter\b/g, "直徑")
    .replace(/\bAngular\b/g, "角度")
    .replace(/\bPosition\b/g, "位置度")
    .replace(/\bDatum\b/g, "基準")
    .replace(/\bNote\b/g, "備註")
    .replace(/\bPoint\b/g, "點");

  // Restore placeholders
  placeholders.forEach((ph, idx) => {
    t = t.replace(`__PH_${idx}__`, ph);
  });

  return t;
}

fs.writeFileSync(outPath, JSON.stringify(zh, null, 2), 'utf8');
console.log("Translation generated successfully.");
