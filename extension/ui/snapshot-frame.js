/* The same 2x frame surrounds DOM captures and data-only PNGs. */
globalThis.SFUSnapshotFrame = (() => {
  const light = {
    background:'#f3f5f8', panel:'#fff', inset:'#f1f3f7', line:'#e1e6ed',
    text:'#101827', muted:'#596679', accent:'#b5121b'
  };
  const dark = { dark:true,
    background:'#171b24', panel:'#1b202b', inset:'#252c38', line:'#303746',
    text:'#f4f7fb', muted:'#b8c0cc', accent:'#ff6069'
  };

  // Pixel geometry of icons/icon48.png, so even synchronous exports need no image load.
  function drawLogo(ctx, x, y) {
    ctx.fillStyle = '#b4232a';
    ctx.beginPath();
    ctx.roundRect(x, y, 18, 18, 3);
    ctx.fill();
    ctx.fillStyle = '#fff';
    const block = (left, top, width, height) =>
      ctx.fillRect(x + left * .375, y + top * .375, width * .375, height * .375);
    block(10, 6, 8, 28);
    block(18, 6, 12, 4);
    block(26, 10, 8, 8);
    block(18, 18, 12, 4);
    block(22, 22, 8, 4);
    block(26, 26, 8, 4);
    block(30, 30, 8, 4);
  }

  function palette(theme) {
    return theme === 'dark' || (theme !== 'light' && globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches)
      ? dark : light;
  }

  function draw(canvas, width, height, padding, context, title, colors) {
    canvas.width = width * 2;
    canvas.height = height * 2;
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, width, height);
    ctx.font = 'bold 12px system-ui';
    const brandX = width - padding - ctx.measureText('SFU Helper').width;
    drawLogo(ctx, Math.round(brandX - 23), 10);
    ctx.fillStyle = colors.text;
    ctx.fillText('SFU Helper', brandX, 24);
    const caption = 'Chrome extension';
    ctx.font = '9px system-ui';
    const captionX = width - padding - ctx.measureText(caption).width;
    const textWidth = Math.min(brandX - 23, captionX) - 12 - padding;
    ctx.fillStyle = colors.muted;
    ctx.fillText(caption, captionX, 40);
    ctx.fillStyle = colors.text;
    ctx.font = 'bold 12px system-ui';
    ctx.fillText(context, padding, 24, textWidth);
    ctx.font = 'bold 16px system-ui';
    ctx.fillText(title, padding, 48, textWidth);
    ctx.textBaseline = 'top';
    return ctx;
  }

  return {draw, palette};
})();
