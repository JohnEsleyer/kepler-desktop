declare module 'unicode-emoji-json/data-by-group.json' {
  export interface UnicodeEmojiEntry {
    emoji: string;
    skin_tone_support: boolean;
    name: string;
    slug: string;
    unicode_version: string;
    emoji_version: string;
  }

  export interface UnicodeEmojiGroup {
    name: string;
    slug: string;
    emojis: UnicodeEmojiEntry[];
  }

  const groups: UnicodeEmojiGroup[];
  export default groups;
}
