const fs = require('fs');
const path = require('path');

/**
 * Parse a .txt metadata file containing optional TITLE: and DESCRIPTION: sections.
 * Falls back to line 1 = title, remaining lines = description.
 */
function parseComboMetadataTxt(txtPath) {
  if (!txtPath || !fs.existsSync(txtPath)) {
    return { title: '', description: '' };
  }
  const raw = fs.readFileSync(txtPath, 'utf8').replace(/\r\n/g, '\n').replace(/^\uFEFF/, '');
  const lines = raw.split('\n');

  let mode = null;
  const titleLines = [];
  const descLines = [];
  let foundHeader = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^TITLE\s*:/i.test(trimmed)) {
      foundHeader = true;
      mode = 'title';
      const rest = trimmed.replace(/^TITLE\s*:\s*/i, '').trim();
      if (rest) titleLines.push(rest);
      continue;
    }
    if (/^DESCRIPTION\s*:/i.test(trimmed)) {
      foundHeader = true;
      mode = 'desc';
      const rest = trimmed.replace(/^DESCRIPTION\s*:\s*/i, '').trim();
      if (rest) descLines.push(rest);
      continue;
    }
    if (mode === 'title') {
      titleLines.push(line);
    } else if (mode === 'desc') {
      descLines.push(line);
    }
  }

  if (foundHeader) {
    return {
      title: titleLines.join('\n').trim(),
      description: descLines.join('\n').trim()
    };
  }

  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  return {
    title: nonEmpty[0] || '',
    description: nonEmpty.slice(1).join('\n').trim()
  };
}

function parseComboDateFromFolder(folderName) {
  const name = String(folderName || '');
  let m = name.match(/(\d{2})[-./](\d{2})[-./](\d{4})/);
  if (m) {
    const [, dd, mm, yyyy] = m;
    return { isoDate: `${yyyy}-${mm}-${dd}`, displayDate: `${dd}-${mm}-${yyyy}` };
  }
  m = name.match(/(\d{4})[-./](\d{2})[-./](\d{2})/);
  if (m) {
    const [, yyyy, mm, dd] = m;
    return { isoDate: `${yyyy}-${mm}-${dd}`, displayDate: `${dd}-${mm}-${yyyy}` };
  }
  return { isoDate: '', displayDate: '' };
}

function normalizeStem(fileName) {
  return path.basename(fileName, path.extname(fileName))
    .replace(/_(16x9|9x16|60fps|30fps|v\d+|full|body)$/gi, '')
    .replace(/_(16x9|9x16|60fps|30fps|v\d+|full|body)$/gi, '')
    .toLowerCase();
}

function findMatchingTxt(videoPath, txtFiles) {
  if (!txtFiles || txtFiles.length === 0) return null;
  const videoStem = path.basename(videoPath, path.extname(videoPath)).toLowerCase();
  const videoNorm = normalizeStem(videoPath);

  const exact = txtFiles.find((t) => path.basename(t, '.txt').toLowerCase() === videoStem);
  if (exact) return exact;

  const normMatch = txtFiles.find((t) => normalizeStem(t) === videoNorm);
  if (normMatch) return normMatch;

  let best = null;
  let bestScore = 0;
  for (const t of txtFiles) {
    const tNorm = normalizeStem(t);
    let prefixLen = 0;
    const minLen = Math.min(videoNorm.length, tNorm.length);
    while (prefixLen < minLen && videoNorm[prefixLen] === tNorm[prefixLen]) {
      prefixLen++;
    }
    if (prefixLen > bestScore) {
      bestScore = prefixLen;
      best = t;
    }
  }
  if (best && bestScore >= 6) return best;

  if (txtFiles.length === 1) return txtFiles[0];
  return null;
}

function buildVideoEntry(videoPath, txtFiles, imgFiles, idx, totalVideos) {
  const pairedTxt = findMatchingTxt(videoPath, txtFiles) || (totalVideos === txtFiles.length ? txtFiles[idx] : null);
  const meta = parseComboMetadataTxt(pairedTxt);
  const fallbackTitle = path.basename(videoPath, path.extname(videoPath));
  const defaultThumb = imgFiles.find((p) => /thumb/i.test(path.basename(p))) || imgFiles[0] || null;
  return {
    videoPath,
    fileName: path.basename(videoPath),
    txtPath: pairedTxt,
    txtName: pairedTxt ? path.basename(pairedTxt) : '',
    title: meta.title || fallbackTitle,
    description: meta.description || '',
    thumbnailPath: defaultThumb
  };
}

function scanFormatFolder(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    return [];
  }
  const entries = fs.readdirSync(dirPath, { withFileTypes: true }).filter((e) => e.isFile());
  const videoFiles = entries
    .filter((e) => /\.(mp4|mov)$/i.test(e.name))
    .map((e) => path.join(dirPath, e.name))
    .sort((a, b) => a.localeCompare(b));
  const txtFiles = entries
    .filter((e) => /\.txt$/i.test(e.name))
    .map((e) => path.join(dirPath, e.name))
    .sort((a, b) => a.localeCompare(b));
  const imgFiles = entries
    .filter((e) => /\.(png|jpe?g|webp)$/i.test(e.name))
    .map((e) => path.join(dirPath, e.name))
    .sort((a, b) => a.localeCompare(b));

  return videoFiles.map((vp, idx) => buildVideoEntry(vp, txtFiles, imgFiles, idx, videoFiles.length));
}

function scanSingleComboDir(folderPath) {
  const dir16 = path.join(folderPath, '16x9');
  const dir9 = path.join(folderPath, '9x16');
  const has16 = fs.existsSync(dir16) && fs.statSync(dir16).isDirectory();
  const has9 = fs.existsSync(dir9) && fs.statSync(dir9).isDirectory();

  let videos16x9 = has16 ? scanFormatFolder(dir16) : [];
  let videos9x16 = has9 ? scanFormatFolder(dir9) : [];

  // Also scan loose video + .txt files directly in folderPath if subfolders weren't present
  if (!has16 && !has9) {
    const entries = fs.readdirSync(folderPath, { withFileTypes: true }).filter((e) => e.isFile());
    const videoFiles = entries
      .filter((e) => /\.(mp4|mov)$/i.test(e.name))
      .map((e) => path.join(folderPath, e.name))
      .sort((a, b) => a.localeCompare(b));
    const txtFiles = entries
      .filter((e) => /\.txt$/i.test(e.name))
      .map((e) => path.join(folderPath, e.name))
      .sort((a, b) => a.localeCompare(b));
    const imgFiles = entries
      .filter((e) => /\.(png|jpe?g|webp)$/i.test(e.name))
      .map((e) => path.join(folderPath, e.name))
      .sort((a, b) => a.localeCompare(b));

    videoFiles.forEach((vp, idx) => {
      const entry = buildVideoEntry(vp, txtFiles, imgFiles, idx, videoFiles.length);
      if (/(9x16|short|reel|tiktok|doc)/i.test(path.basename(vp))) {
        videos9x16.push(entry);
      } else {
        videos16x9.push(entry);
      }
    });
  }

  if (videos16x9.length === 0 && videos9x16.length === 0) return null;
  const folderName = path.basename(folderPath);
  const parsedDate = parseComboDateFromFolder(folderName);
  return {
    id: folderName,
    folderName,
    folderPath,
    isoDate: parsedDate.isoDate,
    displayDate: parsedDate.displayDate,
    videos16x9,
    videos9x16
  };
}

/**
 * Scan either a specific combo folder (containing 16x9/9x16 or loose mp4+txt)
 * OR a parent root containing multiple combo folders.
 */
function scanComboFolder(rootDir) {
  const resolved = path.resolve(String(rootDir || '').trim());
  if (!resolved || !fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error('Thư mục không tồn tại hoặc không hợp lệ.');
  }

  const direct = scanSingleComboDir(resolved);
  const subdirs = fs.readdirSync(resolved, { withFileTypes: true }).filter((d) => d.isDirectory());
  const nested = [];

  for (const d of subdirs) {
    if (d.name === '16x9' || d.name === '9x16') continue;
    const childPath = path.join(resolved, d.name);
    const parsed = scanSingleComboDir(childPath);
    if (parsed) nested.push(parsed);
  }

  const combos = [];
  if (direct) combos.push(direct);
  combos.push(...nested);

  combos.sort((a, b) => (b.isoDate || '').localeCompare(a.isoDate || '') || b.folderName.localeCompare(a.folderName));
  return combos;
}

/**
 * Apply platform + aspect-ratio caption rules:
 * - YouTube 16:9: Title + Description
 * - Fanpage 16:9, Fanpage Reels 9:16, TikTok 9:16, YouTube Shorts 9:16: Title only (no description)
 */
function resolveCaptionForTarget({
  target = 'fanpage',
  format = '16:9',
  scannedTitle = '',
  scannedDescription = '',
  captionMode = 'scanned',
  manualTitle = '',
  manualDescription = ''
} = {}) {
  const isManual = captionMode === 'manual';
  const baseTitle = isManual
    ? (String(manualTitle || '').trim() || String(scannedTitle || '').trim())
    : String(scannedTitle || '').trim();
  const baseDesc = isManual
    ? String(manualDescription || '').trim()
    : String(scannedDescription || '').trim();

  if (target === 'youtube' && format === '16:9') {
    return {
      title: baseTitle,
      description: baseDesc || baseTitle
    };
  }

  // Fanpage (16:9 & Reels 9:16), TikTok (9:16), and YouTube Shorts (9:16): Title only!
  return {
    title: baseTitle,
    description: ''
  };
}

function toIsoAt(dateStr, hhmm) {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const [hh, mm] = String(hhmm || '19:00').split(':').map((n) => parseInt(n, 10));
  return new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0).toISOString();
}

function buildComboScheduleItems(combo, options = {}) {
  if (!combo) throw new Error('Chưa chọn thư mục Combo hợp lệ.');
  const dateStr = String(options.date || combo.isoDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error('Ngày lên lịch không hợp lệ (cần YYYY-MM-DD).');
  }

  const slots = {
    longTime: (options.slots && options.slots.longTime) || '19:00',
    short1Time: (options.slots && options.slots.short1Time) || '11:30',
    short2Time: (options.slots && options.slots.short2Time) || '18:00'
  };
  const captionMode = options.captionMode === 'manual' ? 'manual' : 'scanned';
  const manualTitle = options.manualTitle || '';
  const manualDescription = options.manualDescription || '';
  const platforms = {
    fanpage: !options.platforms || options.platforms.fanpage !== false,
    youtube: !options.platforms || options.platforms.youtube !== false,
    tiktok: !options.platforms || options.platforms.tiktok !== false
  };
  const metaPageId = String(options.metaPageId || '').trim();
  const tiktokAccountIds = Array.isArray(options.tiktokAccountIds) ? options.tiktokAccountIds : [];

  const v16List = Array.isArray(combo.videos16x9) ? combo.videos16x9 : [];
  const v9List = Array.isArray(combo.videos9x16) ? combo.videos9x16 : [];
  const shortTimes = [slots.short1Time, slots.short2Time];
  const items = [];

  if (platforms.fanpage) {
    for (const v16 of v16List) {
      const cap = resolveCaptionForTarget({
        target: 'fanpage',
        format: '16:9',
        scannedTitle: v16.title,
        scannedDescription: v16.description,
        captionMode,
        manualTitle,
        manualDescription
      });
      items.push({
        channel: 'meta_video',
        title: `Fanpage 16:9 • ${cap.title}`,
        accountId: metaPageId,
        scheduledAt: toIsoAt(dateStr, slots.longTime),
        data: {
          pageId: metaPageId,
          videoPath: v16.videoPath,
          title: cap.title,
          description: cap.title,
          isReel: false
        }
      });
    }
    v9List.forEach((v9, idx) => {
      const cap = resolveCaptionForTarget({
        target: 'fanpage',
        format: '9:16',
        scannedTitle: v9.title,
        scannedDescription: v9.description,
        captionMode,
        manualTitle,
        manualDescription
      });
      items.push({
        channel: 'meta_video',
        title: `Fanpage Reels 9:16 #${idx + 1} • ${cap.title}`,
        accountId: metaPageId,
        scheduledAt: toIsoAt(dateStr, shortTimes[idx] || slots.short2Time),
        data: {
          pageId: metaPageId,
          videoPath: v9.videoPath,
          title: cap.title,
          description: cap.title,
          isReel: true
        }
      });
    });
  }

  if (platforms.youtube) {
    for (const v16 of v16List) {
      const cap = resolveCaptionForTarget({
        target: 'youtube',
        format: '16:9',
        scannedTitle: v16.title,
        scannedDescription: v16.description,
        captionMode,
        manualTitle,
        manualDescription
      });
      items.push({
        channel: 'youtube_video',
        title: `YouTube 16:9 • ${cap.title}`,
        accountId: 'youtube',
        scheduledAt: toIsoAt(dateStr, slots.longTime),
        data: {
          filePath: v16.videoPath,
          title: String(cap.title).slice(0, 100),
          description: cap.description,
          privacyStatus: 'public'
        }
      });
    }
    v9List.forEach((v9, idx) => {
      const cap = resolveCaptionForTarget({
        target: 'youtube',
        format: '9:16',
        scannedTitle: v9.title,
        scannedDescription: v9.description,
        captionMode,
        manualTitle,
        manualDescription
      });
      const shortTitle = String(cap.title).includes('#Shorts')
        ? String(cap.title).slice(0, 100)
        : `${String(cap.title).slice(0, 90)} #Shorts`.trim();
      items.push({
        channel: 'youtube_video',
        title: `YouTube Shorts 9:16 #${idx + 1} • ${cap.title}`,
        accountId: 'youtube',
        scheduledAt: toIsoAt(dateStr, shortTimes[idx] || slots.short2Time),
        data: {
          filePath: v9.videoPath,
          title: shortTitle,
          description: cap.title,
          privacyStatus: 'public'
        }
      });
    });
  }

  if (platforms.tiktok && tiktokAccountIds.length > 0) {
    v9List.forEach((v9, idx) => {
      const cap = resolveCaptionForTarget({
        target: 'tiktok',
        format: '9:16',
        scannedTitle: v9.title,
        scannedDescription: v9.description,
        captionMode,
        manualTitle,
        manualDescription
      });
      items.push({
        channel: 'tiktok_video',
        title: `TikTok 9:16 (${tiktokAccountIds.length} nick) • ${cap.title}`,
        accountId: tiktokAccountIds[0],
        scheduledAt: toIsoAt(dateStr, shortTimes[idx] || slots.short2Time),
        data: {
          accountIds: tiktokAccountIds,
          videoPath: v9.videoPath,
          caption: cap.title,
          hashtags: ''
        }
      });
    });
  }

  return items;
}

module.exports = {
  parseComboMetadataTxt,
  parseComboDateFromFolder,
  findMatchingTxt,
  scanFormatFolder,
  scanComboFolder,
  resolveCaptionForTarget,
  buildComboScheduleItems
};
