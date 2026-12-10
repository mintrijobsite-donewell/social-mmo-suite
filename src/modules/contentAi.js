const https = require('https');

function postJson(url, bodyObj) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(bodyObj);
    const parsed = new URL(url);
    const req = https.request(
      parsed,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body)
        },
        timeout: 30000
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          let data = {};
          try { data = JSON.parse(raw); } catch { data = { raw }; }
          resolve({ status: res.statusCode || 0, data });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Gemini API timeout')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

const CONTENT_TYPE_GUIDES = {
  fb_group: 'Bài đăng hội nhóm Facebook ngắn gọn, thu hút, có bullet rõ ràng và lời kêu gọi hành động ở cuối.',
  fb_fanpage: 'Bài đăng Fanpage chuyên nghiệp, đáng tin cậy, trình bày thoáng mắt, có hashtag phù hợp.',
  fb_story: 'Câu chữ siêu ngắn (1-3 câu) nổi bật để gắn lên Story Facebook.',
  tiktok_caption: 'Tiêu đề + caption ngắn thu hút trên TikTok kèm 5-7 hashtag tìm kiếm tự nhiên.',
  youtube_desc: 'Tiêu đề hấp dẫn dưới 90 ký tự + mô tả chi tiết chuẩn SEO YouTube.'
};

async function generateContent(secretsStore, { topicText = '', contentType = 'fb_group', tone = 'Thân thiện, rõ ràng', customPrompt = '' }) {
  const { geminiKeys, geminiModel } = secretsStore.getRawSecrets();
  if (!Array.isArray(geminiKeys) || geminiKeys.length === 0) {
    throw new Error('Chưa nhập Gemini API Key. Hãy vào mục Cài đặt & API Keys để dán key trước.');
  }

  const guide = CONTENT_TYPE_GUIDES[contentType] || CONTENT_TYPE_GUIDES.fb_group;
  const prompt = [
    'Bạn là trợ lý viết nội dung truyền thông & tuyển dụng tiếng Việt thực chiến.',
    `Yêu cầu định dạng: ${guide}`,
    `Giọng văn: ${tone}.`,
    topicText ? `Thông tin gốc cần bám sát:\n${topicText}` : '',
    customPrompt ? `Ghi chú thêm của người dùng:\n${customPrompt}` : '',
    'Chỉ trả về nội dung thành phẩm sẵn sàng đăng (không thêm lời giải thích dư thừa). Không tự bịa thông tin liên hệ ngoài thông tin gốc.'
  ].filter(Boolean).join('\n\n');

  let lastErr = 'Không gọi được Gemini API';
  const model = geminiModel || 'gemini-2.5-flash-lite';

  for (let i = 0; i < geminiKeys.length; i++) {
    const key = geminiKeys[i];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const resp = await postJson(url, {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.7, maxOutputTokens: 1024 }
    });

    if (resp.status >= 200 && resp.status < 300) {
      const candidate = resp.data && resp.data.candidates && resp.data.candidates[0];
      const text =
        candidate &&
        candidate.content &&
        Array.isArray(candidate.content.parts) &&
        candidate.content.parts.map((p) => p.text || '').join('').trim();
      if (text) {
        return { success: true, text, model, keyIndexUsed: i };
      }
    }

    lastErr = (resp.data && resp.data.error && resp.data.error.message) || `HTTP ${resp.status}`;
    if (resp.status !== 429 && resp.status !== 503) {
      break;
    }
  }

  throw new Error(`Gemini AI lỗi: ${lastErr}`);
}

module.exports = {
  generateContent,
  CONTENT_TYPE_GUIDES
};
