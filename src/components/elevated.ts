export const ELEVATED_CONTROL = "bg-bui-surface shadow-bui-hairline";
/** A card in the conversation, a question or an approval: the floating surface, resting on the page without a heavy drop shadow. */
export const ELEVATED_CARD = "bg-bui-surface ring-[0.5px] ring-bui-strong";
export const ELEVATED_FLOAT = `${ELEVATED_CARD} shadow-bui-overlay`;
/** The hover tint alone, for a control whose aria-expanded is not a menu of its own. */
export const ELEVATED_TINT = "transition-colors duration-[120ms] hover:bg-bui-hover";
export const ELEVATED_HOVER = `${ELEVATED_TINT} aria-expanded:bg-bui-selected`;
/** The hover tint as a plain fill, for a trigger whose aria-expanded sits on a wrapping button. */
export const ELEVATED_OPEN = "bg-bui-selected";
