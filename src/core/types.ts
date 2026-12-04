/** Colours told apart. */
export type StickerColour = 'red' | 'green' | 'white' | 'yellow' | 'none' | 'unknown';
/** A colour, and whether a drawing is seen on it. */
export interface Sticker { colour: StickerColour; baby?: boolean }
