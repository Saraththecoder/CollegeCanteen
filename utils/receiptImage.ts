import { Order } from '../types';
import { APP_NAME } from '../constants';
import { formatDate, formatPrice, formatTime } from './formatters';

function loadSvgAsImage(svgElement: SVGSVGElement): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    try {
      const cloned = svgElement.cloneNode(true) as SVGSVGElement;
      if (!cloned.getAttribute('xmlns')) {
        cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      }
      const xml = new XMLSerializer().serializeToString(cloned);
      const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    } catch {
      resolve(null);
    }
  });
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function drawDashedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  color = '#d4d4d8'
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

export async function downloadReceiptSlipImage(
  order: Order,
  qrSvgElement?: SVGSVGElement | null
): Promise<void> {
  const width = 760;
  const padX = 52;
  const innerWidth = width - padX * 2;

  // Offscreen canvas for accurate text measurement
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) throw new Error('Canvas 2D context unavailable');

  mCtx.font = '500 22px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const itemLinesList = order.items.map((item) =>
    wrapTextLines(mCtx, `${item.quantity}x ${item.name}`, innerWidth - 150)
  );
  const noteLines = order.cookingNote
    ? wrapTextLines(mCtx, `Note: ${order.cookingNote}`, innerWidth - 20)
    : [];

  const metaRows: Array<[string, string]> = [
    ['Order ID:', `#${order.id.slice(0, 8)}`],
    ['Date:', formatDate(order.scheduledTime)],
    ['Slot:', formatTime(order.scheduledTime)],
    ['Customer:', order.customerName],
    ['Phone:', order.customerMobile],
    [
      'Payment:',
      `${
        order.paymentMethod === 'RAZORPAY'
          ? 'RAZORPAY ONLINE'
          : (order.paymentMethod || 'UPI QR').toUpperCase()
      }${order.paymentVerified ? ' • VERIFIED' : ''}`,
    ],
  ];
  if (order.transactionId) {
    metaRows.push(['Ref ID:', order.transactionId]);
  }

  // Compute dynamic paper height
  const headerHeight = 250;
  const otpCardHeight = 190;
  const metaHeight = metaRows.length * 36 + 34;
  const itemsHeight =
    60 +
    itemLinesList.reduce((acc, lines) => acc + Math.max(1, lines.length) * 30 + 14, 0) +
    (noteLines.length > 0 ? noteLines.length * 28 + 30 : 0) +
    28;
  const totalHeight = 105;
  const footerHeight = 135;
  const toothHeight = 16;

  const totalCanvasHeight =
    headerHeight + otpCardHeight + metaHeight + itemsHeight + totalHeight + footerHeight + toothHeight;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalCanvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // Clear transparent background then draw thermal paper sheet with serrated bottom
  ctx.clearRect(0, 0, width, totalCanvasHeight);

  const paperBottom = totalCanvasHeight - toothHeight;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, 0);
  ctx.lineTo(width, paperBottom);
  const toothWidth = 20;
  for (let x = width; x > 0; x -= toothWidth) {
    const midX = Math.max(0, x - toothWidth / 2);
    const nextX = Math.max(0, x - toothWidth);
    ctx.lineTo(midX, paperBottom + toothHeight);
    ctx.lineTo(nextX, paperBottom);
  }
  ctx.closePath();
  ctx.fill();

  // Subtle side hairline border
  ctx.strokeStyle = '#e4e4e7';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 0, width - 2, paperBottom);

  let y = 56;

  // Brand Title
  ctx.fillStyle = '#09090b';
  ctx.textAlign = 'center';
  ctx.font = '900 36px Georgia, "Times New Roman", serif';
  ctx.fillText(APP_NAME.toUpperCase(), width / 2, y);

  y += 32;
  ctx.fillStyle = '#71717a';
  ctx.font = '600 17px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText('OFFICIAL CAMPUS ORDER SLIP', width / 2, y);

  // Token Box
  y += 34;
  const tokenBoxW = 240;
  const tokenBoxH = 92;
  const tokenBoxX = (width - tokenBoxW) / 2;
  ctx.fillStyle = '#f4f4f5';
  ctx.fillRect(tokenBoxX, y, tokenBoxW, tokenBoxH);
  ctx.strokeStyle = '#d4d4d8';
  ctx.lineWidth = 2;
  ctx.strokeRect(tokenBoxX, y, tokenBoxW, tokenBoxH);

  ctx.fillStyle = '#71717a';
  ctx.font = '600 16px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText('TOKEN #', width / 2, y + 30);

  ctx.fillStyle = '#09090b';
  ctx.font = '900 42px Georgia, "Times New Roman", serif';
  ctx.fillText(`#${order.orderToken || order.id.slice(0, 4)}`, width / 2, y + 76);

  y += tokenBoxH + 34;
  drawDashedLine(ctx, padX, width - padX, y, '#d4d4d8');

  // OTP + QR Card
  y += 28;
  const cardH = 152;
  ctx.fillStyle = '#fafafa';
  ctx.fillRect(padX, y, innerWidth, cardH);
  ctx.strokeStyle = '#e4e4e7';
  ctx.lineWidth = 2;
  ctx.strokeRect(padX, y, innerWidth, cardH);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#71717a';
  ctx.font = '600 16px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText('PICKUP CODE (OTP)', padX + 24, y + 40);

  ctx.fillStyle = '#09090b';
  ctx.font = '900 46px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText(order.pickupCode || 'N/A', padX + 24, y + 96);

  ctx.fillStyle = '#71717a';
  ctx.font = '500 16px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText('Show this code at counter', padX + 24, y + 128);

  if (qrSvgElement) {
    const qrImg = await loadSvgAsImage(qrSvgElement);
    if (qrImg) {
      const qrSize = 112;
      const qrX = width - padX - qrSize - 24;
      const qrY = y + 20;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);
      ctx.strokeStyle = '#e4e4e7';
      ctx.strokeRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);
      ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
    }
  }

  y += cardH + 36;

  // Metadata Rows
  for (const [label, value] of metaRows) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#52525b';
    ctx.font = '500 20px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    ctx.fillText(label, padX, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#09090b';
    ctx.font = '700 20px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    const maxVal = value.length > 30 ? `${value.slice(0, 29)}...` : value;
    ctx.fillText(maxVal, width - padX, y);
    y += 36;
  }

  y += 6;
  drawDashedLine(ctx, padX, width - padX, y, '#e4e4e7');
  y += 34;

  // Items Header
  ctx.textAlign = 'left';
  ctx.fillStyle = '#a1a1aa';
  ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText('ITEM', padX, y);
  ctx.textAlign = 'right';
  ctx.fillText('AMOUNT', width - padX, y);
  y += 36;

  // Items List
  order.items.forEach((item, idx) => {
    const lines = itemLinesList[idx];
    ctx.textAlign = 'left';
    ctx.fillStyle = '#18181b';
    ctx.font = '600 22px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    lines.forEach((line, lineIdx) => {
      ctx.fillText(line, padX, y + lineIdx * 30);
    });

    ctx.textAlign = 'right';
    ctx.fillStyle = '#09090b';
    ctx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    ctx.fillText(formatPrice(item.price * item.quantity), width - padX, y);

    y += Math.max(1, lines.length) * 30 + 14;
  });

  if (noteLines.length > 0) {
    y += 4;
    drawDashedLine(ctx, padX, width - padX, y, '#e4e4e7');
    y += 28;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#3f3f46';
    ctx.font = '500 19px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    noteLines.forEach((line) => {
      ctx.fillText(line, padX, y);
      y += 28;
    });
  }

  y += 8;
  drawDashedLine(ctx, padX, width - padX, y, '#e4e4e7');
  y += 44;

  // Grand Total
  ctx.textAlign = 'left';
  ctx.fillStyle = '#09090b';
  ctx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText('GRAND TOTAL (INCL. TAXES)', padX, y);

  ctx.textAlign = 'right';
  ctx.font = '900 32px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText(formatPrice(order.totalAmount), width - padX, y + 2);

  y += 42;
  drawDashedLine(ctx, padX, width - padX, y, '#d4d4d8');
  y += 38;

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#71717a';
  ctx.font = '500 18px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText('Thank you for dining with us!', width / 2, y);
  y += 26;
  ctx.fillText('Keep this receipt handy until meal collection.', width / 2, y);

  // Trigger PNG download
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) throw new Error('Failed to generate PNG receipt');

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const tokenLabel = order.orderToken || order.id.slice(0, 6);
  link.href = url;
  link.download = `aits-canteen-slip-${tokenLabel}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
