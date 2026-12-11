const HELP_TOPICS = {
  dashboard: {
    title: 'Tổng quan Social MMO Suite',
    summary: 'Màn hình theo dõi nhanh sức khỏe 50 nick Facebook, 50 nick TikTok, dung lượng Session Vault, trạng thái API Keys và các tác vụ đang chạy ngầm.',
    prerequisites: [
      'Đã kích hoạt bản quyền Made by Torisu.',
      'Máy có cài sẵn Google Chrome hoặc Microsoft Edge.'
    ],
    steps: [
      'Bước 1: Vào "Cài đặt & API Keys" nếu muốn dùng AI Gemini, Meta Fanpage API hoặc YouTube API.',
      'Bước 2: Vào "Kho Tài Khoản" để thêm nick Facebook / TikTok (tối đa 50 nick mỗi nền tảng).',
      'Bước 3: Chọn "Nuôi Nick" hoặc "Đăng Bài & Lên Lịch" — mọi tác vụ sẽ chạy ngầm gọn nhẹ.'
    ],
    tips: [
      'Session Vault chỉ lưu cookie & phiên đăng nhập (~20-100KB/nick) thay vì thư mục Chrome hàng GB.'
    ]
  },
  accounts_fb: {
    title: 'Kho 50 Tài Khoản Facebook & Session Vault',
    summary: 'Quản lý tối đa 50 nick Facebook dùng chung cho cả Nuôi nick, Quét nhóm và Đăng bài hội nhóm.',
    prerequisites: ['Tài khoản Facebook (UID/Pass/2FA hoặc Cookie).'],
    steps: [
      'Cách 1 (Nhanh nhất): Bấm "Nạp Cookie" rồi dán chuỗi cookie (c_user=...; xs=...) hoặc JSON cookie.',
      'Cách 2: Bấm "Nhập hàng loạt" theo dạng UID|Mật_khẩu|Mã_2FA mỗi dòng 1 nick.',
      'Cách 3: Bấm "Đăng nhập QR / Cửa sổ tạm" để tự đăng nhập 1 lần — phần mềm tự lưu session nhẹ rồi xóa ngay thư mục Chrome tạm.'
    ],
    tips: [
      'Nên bấm "Check Live" định kỳ để biết nick nào còn sống, nick nào cần đăng nhập lại.'
    ]
  },
  accounts_tiktok: {
    title: 'Kho 50 Tài Khoản TikTok & Session Vault',
    summary: 'Quản lý tối đa 50 nick TikTok để nuôi tương tác và đăng video theo cách truyền thống chạy ngầm.',
    prerequisites: ['Tài khoản TikTok hoặc điện thoại có app TikTok để quét mã QR.'],
    steps: [
      'Bước 1: Thêm tài khoản TikTok (nhập @username hoặc nhập hàng loạt).',
      'Bước 2: Bấm "Đăng nhập QR" để mở cửa sổ quét QR 1 lần duy nhất (hoặc dán Cookie TikTok).',
      'Bước 3: Khi đăng nhập xong, Session Vault tự động lưu phiên và đóng dọn sạch cửa sổ.'
    ],
    tips: [
      'TikTok không mở API đăng video phổ thông cho cá nhân, nên phần mềm dùng session TikTok Studio chạy ngầm rất ổn định.'
    ]
  },
  session_vault: {
    title: 'Session Vault là gì & Tại sao nhẹ?',
    summary: 'Thay vì tạo 50 thư mục Chrome đầy bộ nhớ đệm (nặng 20-40GB), Session Vault chỉ lưu Cookies và LocalStorage đã mã hóa AES-256-GCM.',
    prerequisites: [],
    steps: [
      'Mỗi nick chỉ tốn khoảng 20KB - 100KB trên ổ đĩa.',
      '100 nick Facebook + TikTok chỉ chiếm chưa tới 10MB dung lượng.',
      'Khi chạy tác vụ, app nạp phiên vào trình duyệt ngầm rồi cập nhật lại phiên mới và dọn sạch bộ nhớ.'
    ],
    tips: ['Không bấm đăng xuất trên điện thoại/trình duyệt khác khi đang dùng cùng cookie đó.']
  },
  farm_fb: {
    title: 'Nuôi Nick Facebook Tự Động',
    summary: 'Giúp tài khoản Facebook tăng độ tin cậy tự nhiên bằng cách lướt bảng tin, thả cảm xúc và ghé thăm Fanpage mục tiêu hoàn toàn chạy ngầm.',
    prerequisites: ['Nick Facebook ở trạng thái LIVE trong Kho Tài Khoản.'],
    steps: [
      'Bước 1: Chọn 1 hoặc nhiều nick Facebook muốn nuôi.',
      'Bước 2: Điều chỉnh số lượt lướt, tỷ lệ thả Like (khuyên 10% - 20%) và link Fanpage cần tương tác (nếu có).',
      'Bước 3: Bấm "Chạy nuôi nick ngầm" và theo dõi nhật ký ở khung Console bên dưới.'
    ],
    tips: ['Không nên bật thả Like quá dày (>40%) đối với nick mới lập.']
  },
  farm_tiktok: {
    title: 'Nuôi Nick TikTok Tự Động',
    summary: 'Tự động xem video Dành cho bạn (For You), thả tim có chọn lọc và tìm kiếm theo từ khóa ngách để làm ấm tài khoản TikTok.',
    prerequisites: ['Nick TikTok ở trạng thái LIVE trong Kho Tài Khoản.'],
    steps: [
      'Bước 1: Chọn 1 hoặc nhiều nick TikTok cần nuôi.',
      'Bước 2: Nhập số lượng video muốn xem và từ khóa chủ đề muốn TikTok đề xuất (ví dụ: việc làm, bán hàng...).',
      'Bước 3: Bấm "Chạy nuôi TikTok ngầm".'
    ],
    tips: ['Xem mỗi video 8-16 giây giúp tài khoản giống người dùng thật nhất.']
  },
  tiktok_seeding: {
    title: 'Seeding Kênh TikTok Mục Tiêu (Hàng Loạt)',
    summary: 'Cho dàn nick TikTok đã LIVE tìm kiếm tự nhiên kênh mục tiêu, bấm Follow, xem video, thả tim và bình luận ngẫu nhiên từ danh sách mẫu bạn nhập.',
    prerequisites: [
      'Ít nhất 1 nick TikTok đang LIVE trong Kho Tài Khoản.',
      '@username hoặc link kênh TikTok cần seeding.'
    ],
    steps: [
      'Bước 1: Chọn 1 hoặc bấm "Chọn tất cả LIVE" để chọn dàn nick TikTok đi seeding.',
      'Bước 2: Nhập @username (hoặc link https://www.tiktok.com/@...), từ khóa tìm kiếm (nếu muốn tăng độ tự nhiên) và số video tương tác mỗi nick.',
      'Bước 3: Tích chọn Follow / Thả tim / Bình luận và nhập các câu bình luận (mỗi dòng 1 câu), rồi bấm "Chạy Seeding Kênh TikTok".'
    ],
    tips: [
      'Nên soạn 5–10 câu bình luận tự nhiên khác nhau để mỗi nick chọn ngẫu nhiên, tránh lặp giống hệt nhau.'
    ]
  },
  publish_meta_api: {
    title: 'Lên Lịch Fanpage & Khung Giờ Vàng (Meta API)',
    summary: 'Chọn đúng Fanpage cần đăng, đăng ngay hoặc rải hàng loạt theo các khung giờ vàng trong ngày suốt 1–30 ngày qua Meta Graph API hoặc hàng đợi Lịch Đã Hẹn.',
    prerequisites: ['Đã lưu ít nhất 1 Fanpage (Page ID + Page Access Token) trong mục Cài đặt & API Keys.'],
    steps: [
      'Bước 1: Chọn Fanpage mục tiêu ở ô "Chọn Fanpage đăng" (có thể lưu nhiều Fanpage trong Cài đặt).',
      'Bước 2: Chọn "Bài viết Fanpage" hoặc "Story Ảnh", nhập nội dung & ảnh.',
      'Bước 3: Bấm "Đăng ngay" hoặc chọn mẫu Khung Giờ Vàng (`3 Giờ vàng`, `4 Bài viết`, `4 Story`...), chọn Ngày bắt đầu + Số ngày rải rồi bấm "Rải lịch theo khung giờ".'
    ],
    tips: [
      'Chế độ "Đẩy thẳng lên Meta API" cho phép tắt máy tính mà Meta vẫn tự đăng đúng giờ (yêu cầu cách hiện tại >= 10 phút và chỉ áp dụng cho Bài viết).',
      'Muốn hẹn giờ Story Fanpage, hãy chọn chế độ "Lưu vào Lịch Đã Hẹn trong app".'
    ]
  },
  publish_groups: {
    title: 'Đăng Hội Nhóm Facebook (Nhiều Nick)',
    summary: 'Chọn 1 hoặc nhiều nick Facebook (tối đa 50 nick) để đăng bài hàng loạt vào các hội nhóm Facebook hoàn toàn chạy ngầm.',
    prerequisites: [
      'Ít nhất 1 nick Facebook đã LIVE.',
      'Danh sách nhóm đã quét hoặc nhập URL nhóm vào tab Nhóm Facebook.'
    ],
    steps: [
      'Bước 1: Giữ Ctrl để chọn nhiều nick FB, hoặc bấm nhanh nút "Chọn tất cả LIVE".',
      'Bước 2: Nhập nội dung + chọn ảnh, giữ Ctrl chọn các hội nhóm mục tiêu.',
      'Bước 3: Bật "Chia đều nhóm cho các nick" để chia nhóm xoay vòng chống spam, đặt giãn cách (15–30s) rồi bấm "Đăng hội nhóm hàng loạt".'
    ],
    tips: ['Bật chế độ Chia đều hội nhóm giúp nhiều nick cùng phối hợp phủ nhóm nhanh mà vẫn an toàn.']
  },
  publish_profile: {
    title: 'Đăng Bài Tường Cá Nhân FB (Hàng Loạt)',
    summary: 'Đăng cùng lúc bài viết kèm ảnh lên tường cá nhân của nhiều nick Facebook đang LIVE chạy ngầm.',
    prerequisites: ['Ít nhất 1 nick Facebook đã LIVE.'],
    steps: [
      'Bước 1: Chọn nhiều nick Facebook hoặc bấm "Chọn tất cả LIVE".',
      'Bước 2: Nhập nội dung bài viết và chọn ảnh đính kèm (tùy chọn).',
      'Bước 3: Bấm "Đăng tường hàng loạt" hoặc "Thêm vào lịch".'
    ],
    tips: ['Nên xen kẽ đăng tường cá nhân sau khi nuôi nick để tăng độ tin cậy cho tài khoản.']
  },
  publish_story: {
    title: 'Đăng Story Cá Nhân FB (Hàng Loạt)',
    summary: 'Tự động đăng Story ảnh lên hàng loạt nick Facebook cá nhân chạy ngầm qua Session Vault.',
    prerequisites: ['Ít nhất 1 nick Facebook đã LIVE.', 'Ít nhất 1 file ảnh từ máy tính.'],
    steps: [
      'Bước 1: Chọn 1 hoặc nhiều nick Facebook (bấm nhanh "Chọn tất cả LIVE").',
      'Bước 2: Bấm "Chọn ảnh Story" (ảnh dọc 9:16 hiển thị đẹp nhất).',
      'Bước 3: Bấm "Đăng Story hàng loạt" hoặc "Thêm vào lịch".'
    ],
    tips: ['Mỗi nick chỉ cần đăng 1–2 Story mỗi ngày để giữ tương tác tự nhiên.']
  },
  publish_tiktok: {
    title: 'Đăng Video TikTok Hàng Loạt (Chạy Ngầm)',
    summary: 'Tự động đăng video MP4/MOV kèm mô tả và hashtag lên một hoặc nhiều nick TikTok cùng đợt hoàn toàn chạy ngầm qua TikTok Studio.',
    prerequisites: ['Một hoặc nhiều nick TikTok đã đăng nhập (LIVE).', 'File video (.mp4 / .mov) trên máy.'],
    steps: [
      'Bước 1: Chọn 1 hoặc bấm "Chọn tất cả LIVE" để chọn nhiều nick TikTok muốn đăng.',
      'Bước 2: Bấm "Chọn file video" trên máy, nhập mô tả và #hashtag.',
      'Bước 3: Bấm "Đăng TikTok hàng loạt" hoặc "Hẹn giờ đăng TikTok" để phần mềm lần lượt xử lý từng nick.'
    ],
    tips: ['Nếu muốn quan sát quá trình đăng lần đầu, có thể tắt tạm "Chạy ngầm" trong Cài đặt.']
  },
  publish_youtube: {
    title: 'Đăng Video / Shorts lên YouTube (API)',
    summary: 'Tải video trực tiếp lên kênh YouTube đang kết nối OAuth qua YouTube Data API v3.',
    prerequisites: ['Đã dán file JSON OAuth và bấm "Kết nối Google" trong Cài đặt & API Keys.'],
    steps: [
      'Bước 1: Kiểm tra tên Kênh YouTube hiển thị ở khung phía trên (nếu muốn đổi kênh khác, vào Cài đặt kết nối lại tài khoản Google tương ứng).',
      'Bước 2: Chọn file video, điền tiêu đề, mô tả và chế độ hiển thị.',
      'Bước 3: Bấm "Tải lên YouTube API".'
    ],
    tips: ['Video dọc dưới 60 giây có gắn #Shorts sẽ tự hiển thị ở mục YouTube Shorts.']
  },
  combo_scanner: {
    title: 'Quét Thư Mục Video Combo & File .txt (16:9 / 9:16)',
    summary: 'Tự động quét thư mục chứa video (.mp4/.mov) và file .txt đi kèm (TITLE: / DESCRIPTION:), áp dụng đúng chuẩn caption từng nền tảng.',
    prerequisites: [
      'Thư mục chứa video (.mp4/.mov) và file .txt cùng tên (hoặc thư mục con 16x9/ và 9x16/).'
    ],
    steps: [
      'Bước 1: Bấm "Chọn thư mục" rồi bấm "Quét thư mục". App sẽ tự ghép từng video với file .txt để lấy Title và Description.',
      'Bước 2: Chọn chế độ Caption — Dùng caption quét từ .txt (YouTube 16:9 lấy cả Title + Description; Fanpage 16:9, Reels 9:16, TikTok 9:16 và YouTube Shorts 9:16 chỉ lấy Title) hoặc chuyển sang Tự điền caption thủ công.',
      'Bước 3: Chọn Fanpage, nick TikTok, ngày + khung giờ rồi bấm "Lên lịch cả Combo đa nền tảng" hoặc gửi lẻ từng video.'
    ],
    tips: [
      'Cấu trúc file .txt chuẩn gồm dòng "TITLE: ..." và "DESCRIPTION: ..." (nếu không ghi nhãn, dòng đầu được hiểu là Title, các dòng sau là Description).'
    ]
  },
  groups_scan: {
    title: 'Quét & Tham Gia Hội Nhóm Facebook',
    summary: 'Tìm nhóm Facebook theo từ khóa tuyển dụng/MMO, lưu lại danh sách và tự động bấm Tham gia nhóm chạy ngầm.',
    prerequisites: ['Nick Facebook đã đăng nhập LIVE.'],
    steps: [
      'Bước 1: Chọn nick Facebook và nhập từ khóa (vd: "việc làm bình dương") hoặc để trống để quét nhóm đã tham gia.',
      'Bước 2: Bấm "Quét nhóm".',
      'Bước 3: Chọn nhóm mới tìm được và bấm "Tham gia nhóm đã chọn".'
    ],
    tips: ['Mỗi nick chỉ nên xin vào 5-10 nhóm mỗi ngày để giữ độ an toàn.']
  },
  news_radar: {
    title: 'Trạm Săn Tin Nóng (News Radar)',
    summary: 'Quét tin tức mới nhất từ báo lớn Việt Nam (VnExpress, Dân Trí, Tuổi Trẻ, Người Lao Động) & Google News, tự tải ảnh nét và biên tập lại theo 11 phong cách bằng Gemini AI.',
    prerequisites: [
      'Kết nối Internet để quét RSS tin tức mới nhất.',
      'Nên cấu hình ít nhất 1 Gemini API Key trong Cài đặt (nếu chưa có key, app vẫn tự tóm tắt theo mẫu chuẩn).'
    ],
    steps: [
      'Bước 1: Chọn Chủ đề tin (Thời sự, Cảnh báo lừa đảo, Đời sống, Lao động, Công nghệ, Esports...) hoặc nhập từ khóa rồi bấm "Quét tin nóng".',
      'Bước 2: Chọn Phong cách viết ở cột phải rồi bấm "Biên tập bài này" ở tin bạn thích — hệ thống sẽ đọc bài gốc, tải ảnh HD và viết lại.',
      'Bước 3: Kiểm tra nội dung & ảnh xem trước, sau đó bấm "Gửi sang Fanpage" hoặc "Gửi sang Đăng Hàng Loạt FB".'
    ],
    tips: [
      'Hệ thống luôn giữ lại nguồn báo ở cuối bài để tăng độ tin cậy khi đăng Fanpage hoặc Hội nhóm.',
      'Có thể chỉnh sửa lại vài câu mở đầu trước khi bấm đăng để bài mang dấu ấn riêng của trang bạn.'
    ]
  },
  ai_topics: {
    title: 'Chiến dịch / Nội dung gốc',
    summary: 'Lưu trữ sẵn thông tin thực tế của từng công việc tuyển dụng, sản phẩm hoặc chiến dịch MMO để tái sử dụng nhanh mỗi khi cần AI viết bài.',
    prerequisites: [
      'Thông tin thực tế, chính xác của chiến dịch (tên vị trí/sản phẩm, địa điểm, mức lương/giá bán, quyền lợi, thông tin liên hệ...).'
    ],
    steps: [
      'Bước 1: Nhập tên chiến dịch vào ô "Tên chiến dịch / Công việc / Sản phẩm".',
      'Bước 2: Điền đầy đủ dữ liệu thực tế vào ô "Thông tin chi tiết" rồi bấm "Lưu Chiến Dịch".',
      'Bước 3: Khi cần dùng lại, bấm trực tiếp vào tên một chiến dịch trong danh sách bên dưới để nạp nhanh nội dung lên form cho Trợ lý AI ở cột phải; bấm "Xóa" nếu không còn sử dụng.'
    ],
    tips: [
      'Nội dung gốc càng rõ số liệu thực tế (lương, ca làm, địa chỉ, SĐT/Zalo) thì AI bên cột phải viết bài càng sát và ít bịa thông tin.',
      'Mọi chiến dịch được lưu cục bộ trên máy nên bạn có thể tái sử dụng nhiều lần cho nhiều nền tảng khác nhau.'
    ]
  },
  ai_content: {
    title: 'Trợ Lý Viết Bài AI (Gemini)',
    summary: 'Tự động tạo bài đăng tuyển dụng, bài bán hàng MMO, caption TikTok, câu chữ Story từ thông tin chiến dịch gốc.',
    prerequisites: ['Đã lưu ít nhất 1 Gemini API Key trong Cài đặt & API Keys.'],
    steps: [
      'Bước 1: Chọn hoặc tạo một Chiến dịch mẫu ở cột trái (lương, địa điểm, phúc lợi...).',
      'Bước 2: Chọn loại bài muốn viết (Bài nhóm FB, Fanpage, Story, TikTok...).',
      'Bước 3: Bấm "Viết bài bằng AI" rồi copy hoặc gửi thẳng sang tab Đăng bài.'
    ],
    tips: ['Có thể thêm 2-3 Gemini API Key để phần mềm tự xoay vòng nếu 1 key bị giới hạn lượt gọi.']
  },
  api_gemini: {
    title: 'Hướng dẫn tạo & lấy Google Gemini API Key (Miễn phí)',
    summary: 'Gemini API Key giúp phần mềm viết bài tuyển dụng, soạn caption và gợi ý nội dung tự động.',
    prerequisites: ['Có tài khoản Gmail bình thường.'],
    steps: [
      'Bước 1: Bấm nút "Mở Google AI Studio" bên dưới để truy cập https://aistudio.google.com/apikey',
      'Bước 2: Đăng nhập Gmail -> Bấm nút "Create API key" -> Chọn hoặc tạo 1 Project mới.',
      'Bước 3: Copy chuỗi key (thường bắt đầu bằng AIza...) rồi dán vào ô trong Social MMO Suite và bấm "Lưu Key".',
      'Bước 4: Sau khi lưu, key sẽ tự động ẩn đi để bảo mật. Bấm "Test Key" để kiểm tra kết nối.'
    ],
    tips: ['Không chia sẻ ảnh chụp màn hình lúc chưa lưu ẩn API Key.'],
    externalLink: 'https://aistudio.google.com/apikey'
  },
  api_meta: {
    title: 'Hướng dẫn lấy Meta Page ID & Page Access Token',
    summary: 'Dùng để đăng bài, đăng ảnh, lên lịch và đăng Story lên Fanpage Facebook siêu nhẹ qua API chính thức.',
    prerequisites: ['Bạn là Quản trị viên (Admin) của Fanpage Facebook.'],
    steps: [
      'Bước 1: Mở Meta for Developers (https://developers.facebook.com/tools/explorer/)',
      'Bước 2: Chọn App của bạn (hoặc tạo App loại Business) -> Ở mục User or Page chọn "Get Page Access Token".',
      'Bước 3: Cấp quyền: pages_manage_posts, pages_read_engagement, pages_show_list.',
      'Bước 4: Copy Page ID (dãy số ID của Fanpage) và Page Access Token (bắt đầu bằng EAA...) dán vào đây rồi bấm Lưu & Test.'
    ],
    tips: ['Nên đổi sang Long-lived Page Access Token để dùng lâu dài không phải lấy lại mỗi giờ.'],
    externalLink: 'https://developers.facebook.com/tools/explorer/'
  },
  api_youtube: {
    title: 'Hướng dẫn lấy YouTube OAuth JSON',
    summary: 'Cho phép phần mềm tải video lên kênh YouTube của bạn hoàn toàn tự động qua API.',
    prerequisites: ['Tài khoản Google có kênh YouTube.'],
    steps: [
      'Bước 1: Truy cập Google Cloud Console -> Tạo Project mới -> Bật "YouTube Data API v3".',
      'Bước 2: Vào "APIs & Services" -> "Credentials" -> "Create Credentials" -> "OAuth client ID" (chọn Desktop app hoặc Web app).',
      'Bước 3: Tải file JSON về, mở bằng Notepad copy toàn bộ nội dung dán vào ô trong app và bấm Lưu.'
    ],
    tips: ['Nhớ thêm email của bạn vào mục Test Users trong OAuth Consent Screen nếu app đang ở chế độ Testing.'],
    externalLink: 'https://console.cloud.google.com/apis/credentials'
  },
  api_sheets: {
    title: 'Hướng dẫn lấy Google Sheets Webhook (Tùy chọn)',
    summary: 'Dùng để đẩy tự động thông tin ứng viên hoặc báo cáo bài đăng về file Google Sheets của team.',
    prerequisites: ['1 file Google Sheets.'],
    steps: [
      'Bước 1: Mở Google Sheets -> Tiện ích mở rộng -> Apps Script.',
      'Bước 2: Dán hàm doPost(e) nhận dữ liệu JSON và ghi dòng mới vào Sheet.',
      'Bước 3: Chọn Deploy -> Web app (Who has access: Anyone) -> Copy đường dẫn kết thúc bằng /exec dán vào đây.'
    ],
    tips: ['Chỉ dán link bắt đầu bằng https://script.google.com/macros/s/...']
  },
  license: {
    title: 'Kích hoạt Bản quyền — Made by Torisu',
    summary: 'Mỗi máy tính Windows có một Mã máy (HWID) riêng biệt. Bạn có thể Dùng thử 3 ngày tự động, gửi yêu cầu duyệt 1 chạm qua Telegram của Torisu, hoặc nhập Key thủ công.',
    prerequisites: [],
    steps: [
      'Cách 1 (Dùng thử): Bấm "🎁 Dùng thử miễn phí 3 ngày" để mở khóa ngay 1 lần/máy.',
      'Cách 2 (Duyệt tự động qua Telegram): Điền Tên + Zalo/SĐT rồi bấm "Gửi yêu cầu kích hoạt". Khi Torisu chạm duyệt trên điện thoại, phần mềm tự mở khóa sau vài giây.',
      'Cách 3 (Nhập Key thủ công): Bấm "Copy Mã Máy" gửi cho Torisu, nhận chuỗi TORISU-... dán vào ô và bấm "Kích hoạt ngay".'
    ],
    tips: ['Bản quyền được lưu an toàn trong thư mục dữ liệu người dùng, không bị mất khi cập nhật phiên bản mới.']
  },
  vault_security: {
    title: 'Bảo mật 4 lớp cho API Keys & Session Vault',
    summary: 'Social MMO Suite bảo vệ API Key của bạn qua 4 hàng rào độc lập, giúp xem lại key khi cần mà vẫn an toàn hơn lưu thường.',
    prerequisites: [],
    steps: [
      'Lớp 1 — Windows DPAPI + AES-256-GCM: Khóa chủ bảo vệ két được chính Windows quản lý theo tài khoản Windows của bạn.',
      'Lớp 2 — Token phiên nội bộ: Chỉ cửa sổ ứng dụng Social MMO Suite mới được phép gọi API điều khiển nội bộ.',
      'Lớp 3 — Mật khẩu két (tùy chọn): Mặc định không cho xem lại key. Nếu bạn đặt Mật khẩu két, mọi lần bấm biểu tượng Con mắt (👁) đều phải nhập đúng mật khẩu; nhập sai 5 lần sẽ tự khóa 5 phút.',
      'Lớp 4 — Tự ẩn sau 20 giây: Key hiện ra kèm nút Copy và tự động xóa khỏi màn hình sau 20 giây, không ghi vào Nhật ký Console.'
    ],
    tips: [
      'Bạn có thể bấm nút × để xóa riêng 1 key hoặc bấm "Xóa TẤT CẢ API Keys" để làm sạch toàn bộ két ngay lập tức.'
    ]
  }
};

module.exports = {
  HELP_TOPICS
};
