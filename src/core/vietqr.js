const QRCode = require('qrcode');

const DONATE_INFO = {
  bankName: 'Techcombank',
  bankBin: '970407',
  accountNumber: '5566778110',
  accountName: 'PHAM MINH TRI',
  defaultMessage: 'Ung ho Social MMO Suite'
};

function crc16Ccitt(str) {
  let crc = 0xffff;
  const buf = Buffer.from(String(str), 'utf8');
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i] << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(id, value) {
  const val = String(value || '');
  return `${id}${String(val.length).padStart(2, '0')}${val}`;
}

function sanitizeAscii(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 ._-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildVietQrPayload({
  bankBin = DONATE_INFO.bankBin,
  accountNumber = DONATE_INFO.accountNumber,
  amount = 0,
  message = DONATE_INFO.defaultMessage
} = {}) {
  const numAmount = Math.max(0, Math.round(Number(amount) || 0));
  const merchantBankInfo = tlv('00', bankBin) + tlv('01', accountNumber);
  const tag38 = tlv('00', 'A000000727') + tlv('01', merchantBankInfo) + tlv('02', 'QRIBFTTA');

  let body = '';
  body += tlv('00', '01');
  body += tlv('01', numAmount > 0 ? '12' : '11');
  body += tlv('38', tag38);
  body += tlv('53', '704');
  if (numAmount > 0) {
    body += tlv('54', String(numAmount));
  }
  body += tlv('58', 'VN');

  const cleanMsg = sanitizeAscii(message).slice(0, 50);
  if (cleanMsg) {
    body += tlv('62', tlv('08', cleanMsg));
  }

  const bodyWithCrcTag = `${body}6304`;
  return `${bodyWithCrcTag}${crc16Ccitt(bodyWithCrcTag)}`;
}

async function generateDonateQr({ amount = 0, message = DONATE_INFO.defaultMessage } = {}) {
  const cleanAmount = Math.max(0, Math.round(Number(amount) || 0));
  const payload = buildVietQrPayload({
    bankBin: DONATE_INFO.bankBin,
    accountNumber: DONATE_INFO.accountNumber,
    amount: cleanAmount,
    message
  });

  const svg = await QRCode.toString(payload, {
    type: 'svg',
    margin: 2,
    width: 240,
    color: {
      dark: '#0f172a',
      light: '#ffffff'
    }
  });

  return {
    ...DONATE_INFO,
    amount: cleanAmount,
    message: sanitizeAscii(message).slice(0, 50) || DONATE_INFO.defaultMessage,
    payload,
    svg
  };
}

module.exports = {
  DONATE_INFO,
  crc16Ccitt,
  buildVietQrPayload,
  generateDonateQr
};
