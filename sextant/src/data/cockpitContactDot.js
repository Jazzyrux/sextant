/**
 * Lazily create the shared white contact glyph used by aircraft layers while
 * the first-person cockpit is active. Cesium multiplies this white texture by
 * the billboard color, so civilian and military owners retain their provenance
 * colors without maintaining separate image assets.
 *
 * The cockpit's far contacts used to be a ring + centre dot, which read as a
 * radar pip rather than traffic. This draws a compact nose-up aircraft instead:
 * fuselage, swept wing, tailplane. It stays a single 24 px source downsampled
 * to COCKPIT_CONTACT_SIZE_PX, so it is legible at cockpit scale without
 * becoming a floating model-sized shape, and the shape rotates with the same
 * course projection as the near contacts.
 *
 * @returns {string} One stable data-URL identity shared by every billboard.
 */
export function cockpitContactDotImage() {
  if (cockpitContactDotImage._dataUrl) return cockpitContactDotImage._dataUrl;

  const canvas = document.createElement('canvas');
  canvas.width = 24;
  canvas.height = 24;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 24, 24);

  // Nose up (−Y), wings level. White fill only: the layer tint (civilian
  // cyan-white, military amber, tracked highlight) supplies the provenance
  // colour, exactly as the old pip relied on the same multiply contract.
  ctx.beginPath();
  ctx.moveTo(12, 1.5); // nose
  ctx.lineTo(14.2, 6.6);
  ctx.lineTo(14.2, 10.3);
  ctx.lineTo(22.6, 14.4); // right wing
  ctx.lineTo(22.6, 16.4);
  ctx.lineTo(14.2, 13.1);
  ctx.lineTo(14.2, 18.2);
  ctx.lineTo(17.1, 20.4); // right tailplane
  ctx.lineTo(17.1, 22);
  ctx.lineTo(12, 20.7);
  ctx.lineTo(6.9, 22); // left tailplane
  ctx.lineTo(6.9, 20.4);
  ctx.lineTo(9.8, 18.2);
  ctx.lineTo(9.8, 13.1);
  ctx.lineTo(1.4, 16.4); // left wing
  ctx.lineTo(1.4, 14.4);
  ctx.lineTo(9.8, 10.3);
  ctx.lineTo(9.8, 6.6);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.fill();
  // A hairline keeps the white airframe readable over a bright cloud or city
  // without adding a glow/shadow pass per contact.
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = 'rgba(4, 18, 24, 0.62)';
  ctx.stroke();

  // Billboard.image assigns a fresh texture-atlas id to non-string sources.
  // Returning the same canvas for hundreds of contacts therefore still made
  // Cesium upload/repack hundreds of identical textures at cockpit entry.
  // A stable URL is keyed once and shared by the entire fleet.
  cockpitContactDotImage._dataUrl = canvas.toDataURL('image/png');
  return cockpitContactDotImage._dataUrl;
}

cockpitContactDotImage._dataUrl = null;
