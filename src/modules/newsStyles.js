const NEWS_STYLES = {
  storytelling: {
    label: 'Kể chuyện đời sống',
    instruction: 'Kể tự nhiên, gần gũi; mở bằng tình huống cụ thể trong nguồn rồi kể diễn biến. Không tự nhận câu chuyện đang gây sốt.',
    heading: 'Đời sống',
    hashtags: '#doisong #tintuc'
  },
  warning: {
    label: 'Cảnh báo hữu ích',
    instruction: 'Nêu nguy cơ, dấu hiệu nhận biết và cách phòng tránh nếu nguồn có thông tin đó. Không tự kết luận ai phạm tội hay thêm lời khuyên chưa có căn cứ.',
    heading: 'Cảnh báo',
    hashtags: '#canhbao #tintuc'
  },
  humorous: {
    label: 'Hài hước, dí dỏm',
    instruction: 'Dí dỏm nhẹ, câu ngắn, dùng cách nói đời thường. Không chế nhạo nạn nhân, không đùa về thương vong; gặp tin nghiêm trọng chuyển sang tường thuật chừng mực.',
    heading: 'Chuyện hôm nay',
    hashtags: '#doisong #chuyenhomnay'
  },
  debate: {
    label: 'Góc nhìn đa chiều',
    instruction: 'Phân biệt sự kiện và ý kiến. Chỉ trình bày các quan điểm có trong nguồn, không bịa hai phe hay phản ứng cộng đồng. Có thể kết bằng câu hỏi cụ thể, không kích động công kích.',
    heading: 'Góc nhìn',
    hashtags: '#gocnhin #tintuc'
  },
  esports_hype: {
    label: 'Esports • Sôi nổi như caster',
    instruction: 'Nhịp nhanh, có năng lượng như bình luận viên esports; dùng thuật ngữ game đúng ngữ cảnh, giải thích ngắn khi cần. Giữ nguyên tên đội, tuyển thủ, giải đấu, tỷ số và lịch thi đấu; không bịa diễn biến.',
    heading: 'Esports',
    hashtags: '#esports #gaming'
  },
  esports_analysis: {
    label: 'Esports • Phân tích trận đấu',
    instruction: 'Đi từ kết quả tới bước ngoặt và yếu tố chiến thuật được nguồn mô tả. Tách dữ kiện và nhận định; không suy đoán nội bộ hoặc chuyển nhượng.',
    heading: 'Góc nhìn esports',
    hashtags: '#esports #phantichtrandau'
  },
  current_affairs: {
    label: 'Thời sự • Trung lập, rõ nguồn',
    instruction: 'Tường thuật trung lập, chừng mực: ai, việc gì, ở đâu, khi nào, tác động nào được xác nhận. Giữ các từ nghi vấn, dự kiến theo cơ quan công bố; tôn trọng nạn nhân.',
    heading: 'Thời sự',
    hashtags: '#thoisu #tintuc'
  },
  news_brief: {
    label: 'Tin nhanh • Ngắn gọn, đi thẳng ý',
    instruction: 'Viết bản tin khoảng 80–140 chữ nếu nguồn đủ dữ kiện: mở bằng diễn biến chính, tiếp theo 2–3 thông tin cần biết. Câu ngắn, không dẫn dắt dài.',
    heading: 'Tin nhanh',
    hashtags: '#tinnhanh #tintuc'
  },
  tech_explainer: {
    label: 'Công nghệ • Giải thích dễ hiểu',
    instruction: 'Mở bằng tính năng hoặc thay đổi cụ thể và tác động với người dùng. Giải thích thuật ngữ dễ hiểu, giữ đúng thông số, phiên bản, giá trong nguồn.',
    heading: 'Công nghệ',
    hashtags: '#congnghe #tincongnghe'
  },
  tech_review: {
    label: 'Công nghệ • Đánh giá thực tế',
    instruction: 'Nêu điểm mới, giới hạn và nhóm người dùng phù hợp theo dữ kiện nguồn. Phân biệt thông số hãng công bố với kết quả thử nghiệm.',
    heading: 'Góc nhìn công nghệ',
    hashtags: '#congnghe #sanpham'
  },
  ai_update: {
    label: 'AI • Cập nhật khả năng và giới hạn',
    instruction: 'Nêu công cụ hoặc mô hình AI mới làm được gì, giới hạn, điều kiện sử dụng và đối tượng được tiếp cận theo nguồn. Không thổi phồng khả năng.',
    heading: 'Cập nhật AI',
    hashtags: '#AI #congnghe'
  }
};

function resolveNewsStyle(style) {
  return Object.hasOwn(NEWS_STYLES, style) ? style : 'storytelling';
}

module.exports = {
  NEWS_STYLES,
  resolveNewsStyle
};
