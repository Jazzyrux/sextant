/**
 * The class a layer icon needs besides `data-icon`.
 *
 * A layer names its icon either as a Material Symbols glyph
 * (`account_balance`) or as an emoji (`🛰️`). The glyph only draws when its
 * span carries the class the icon-font stylesheet hooks onto; without it the
 * system font paints the ligature word across the layer name. An emoji keeps
 * the system stack, so it gets no class. See `.data-icon` in radio.css.
 */
const GLYPH_NAME = /^[a-z][a-z0-9_]*$/;

export function glyphClass(icon) {
  return GLYPH_NAME.test(String(icon ?? '')) ? 'material-symbols-outlined' : '';
}
