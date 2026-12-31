import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Hash,
  MessageSquareQuote,
  Palette,
  Pencil,
  Plus,
  Save,
  Smile,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { PageTag } from '../types/vault';
import { getTagColorTheme, TAG_COLOR_THEMES } from '../lib/tagColors';
import { EmojiPicker } from './ui/EmojiPicker';
import { useDialog } from './ui/CustomUI';

interface TagsScreenProps {
  bookId: string;
  itemId: string;
  shortId: string;
  itemKind: 'chapter' | 'subpage';
  itemTitle: string;
  breadcrumbPath: string;
  tags: PageTag[];
  onSaveTag: (tag: PageTag) => Promise<void>;
  onDeleteTag: (tagId: string) => Promise<void>;
  onBack: () => void;
}

export const TagsScreen: React.FC<TagsScreenProps> = ({
  bookId,
  itemId,
  shortId,
  itemKind,
  itemTitle,
  breadcrumbPath,
  tags,
  onSaveTag,
  onDeleteTag,
  onBack,
}) => {
  const { showConfirm } = useDialog();

  const [isEditing, setIsEditing] = useState(false);
  const [editingId, setEditingId] = useState<string>('');
  const [emoji, setEmoji] = useState<string>('🪐');
  const [color, setColor] = useState<string>('indigo');
  const [keywords, setKeywords] = useState<string[]>([]);
  const [keywordInput, setKeywordInput] = useState<string>('');
  const [sentences, setSentences] = useState<string[]>([]);
  const [sentenceInput, setSentenceInput] = useState<string>('');
  const [emojiAnchor, setEmojiAnchor] = useState<DOMRect | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  const activeTheme = useMemo(() => getTagColorTheme(color), [color]);

  const startCreate = () => {
    setEditingId('');
    setEmoji('🪐');
    setColor('indigo');
    setKeywords([]);
    setKeywordInput('');
    setSentences([]);
    setSentenceInput('');
    setEmojiAnchor(null);
    setIsEditing(true);
  };

  const startEdit = (tag: PageTag) => {
    setEditingId(tag.id);
    setEmoji(tag.emoji || '');
    setColor(tag.color || 'indigo');
    setKeywords([...(tag.keywords || [])]);
    setKeywordInput('');
    setSentences([...(tag.sentences || [])]);
    setSentenceInput('');
    setEmojiAnchor(null);
    setIsEditing(true);
  };

  const commitKeyword = (raw?: string) => {
    const src = raw !== undefined ? raw : keywordInput;
    const parts = src
      .split(/[\s,]+/)
      .map((p) => p.trim().replace(/^#+/, ''))
      .filter(Boolean);
    if (parts.length === 0) return;
    setKeywords((prev) => {
      const existingLower = new Set(prev.map((k) => k.toLowerCase()));
      const next = [...prev];
      for (const p of parts) {
        if (!existingLower.has(p.toLowerCase())) {
          existingLower.add(p.toLowerCase());
          next.push(p);
        }
      }
      return next;
    });
    setKeywordInput('');
  };

  const commitSentence = (raw?: string) => {
    const clean = (raw !== undefined ? raw : sentenceInput).trim();
    if (!clean) return;
    setSentences((prev) => {
      if (prev.some((s) => s.toLowerCase() === clean.toLowerCase())) return prev;
      return [...prev, clean];
    });
    setSentenceInput('');
  };

  const handleSave = async () => {
    if (saving) return;
    const pendingKeywords = keywordInput
      .split(/[\s,]+/)
      .map((p) => p.trim().replace(/^#+/, ''))
      .filter(Boolean);
    const mergedKw = Array.from(
      new Set([...keywords, ...pendingKeywords].map((k) => k.trim()).filter(Boolean))
    );
    const pendingSent = sentenceInput.trim();
    const mergedSent = pendingSent
      ? Array.from(new Set([...sentences, pendingSent]))
      : [...sentences];

    setSaving(true);
    try {
      await onSaveTag({
        id: editingId,
        bookId,
        itemId,
        itemKind,
        emoji: emoji.trim(),
        color,
        keywords: mergedKw,
        sentences: mergedSent,
        updatedAt: Date.now(),
      });
      setEmojiAnchor(null);
      setIsEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (tag: PageTag) => {
    const ok = await showConfirm({
      title: 'Delete Tag Entry',
      message: `Remove this tag shortcut from "${itemTitle}"?`,
      confirmText: 'Delete',
      isDanger: true,
    });
    if (!ok) return;
    await onDeleteTag(tag.id);
    if (editingId === tag.id) setIsEditing(false);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#020617] text-slate-100">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-800/80 bg-[#070b14] px-5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={isEditing ? () => { setEmojiAnchor(null); setIsEditing(false); } : onBack}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 hover:text-white"
          >
            <ArrowLeft size={14} />
            <span>{isEditing ? 'Cancel' : 'Editor'}</span>
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Tag size={14} className="shrink-0 text-indigo-400" />
              <h2 className="truncate text-sm font-bold text-white">
                {isEditing ? (editingId ? 'Edit Tag' : 'New Tag') : 'Quick Switch Tags'}
              </h2>
              <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                @{shortId}
              </span>
              <span className="rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-indigo-300">
                {itemKind === 'subpage' ? 'Subpage' : 'Chapter'}
              </span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500" title={breadcrumbPath}>
              {breadcrumbPath}
            </p>
          </div>
        </div>

        {!isEditing && (
          <button
            type="button"
            onClick={startCreate}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/30 transition hover:bg-indigo-500"
          >
            <Plus size={14} />
            <span>Add Tag</span>
          </button>
        )}
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-2xl space-y-5">
          {isEditing ? (
            <div className="space-y-5">
              {/* Live Quick Switch Preview */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Quick Switch Preview
                </span>
                <div className={`flex items-center gap-3 rounded-xl border p-3.5 transition ${activeTheme.border} ${activeTheme.bg}`}>
                  <div className={`font-emoji flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-lg ${activeTheme.border} ${activeTheme.bgActive}`}>
                    {emoji ? emoji : <Tag size={16} className={activeTheme.text} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-bold text-white">{itemTitle}</span>
                      <span className="shrink-0 rounded bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                        @{shortId}
                      </span>
                    </div>
                    <p className="truncate font-mono text-[10px] text-slate-400">{breadcrumbPath}</p>
                    {(keywords.length > 0 || sentences.length > 0) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {keywords.slice(0, 5).map((kw) => (
                          <span
                            key={kw}
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${activeTheme.chip}`}
                          >
                            #{kw}
                          </span>
                        ))}
                        {sentences[0] && (
                          <span className="truncate text-[10px] italic text-slate-300">
                            &ldquo;{sentences[0]}&rdquo;
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Emoji & Color Theme */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Emoji Selector (Kepler Todo searchable Unicode EmojiPicker) */}
                <div className="rounded-xl border border-slate-800 bg-[#070b14] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                      <Smile size={14} className="text-indigo-400" />
                      <span>Emoji Icon</span>
                    </div>
                    {emoji && (
                      <button
                        type="button"
                        onClick={() => setEmoji('')}
                        className="text-[10px] text-slate-400 hover:text-rose-300"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setEmojiAnchor((cur) => (cur ? null : rect));
                      }}
                      className={`font-emoji flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-xl transition hover:scale-105 ${activeTheme.border} ${activeTheme.bgActive}`}
                      title="Open full emoji picker"
                    >
                      {emoji || '＋'}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setEmojiAnchor(rect);
                      }}
                      className="flex min-w-0 flex-1 items-center justify-between rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-left text-xs text-slate-300 transition hover:border-indigo-500/60 hover:text-white"
                    >
                      <span className="truncate">{emoji ? 'Change emoji...' : 'Browse all emojis...'}</span>
                      <Smile size={14} className="shrink-0 text-slate-500" />
                    </button>
                  </div>
                </div>

                {/* Color Theme Selector */}
                <div className="rounded-xl border border-slate-800 bg-[#070b14] p-4 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <Palette size={14} className="text-indigo-400" />
                    <span>Color Theme</span>
                    <span className={`ml-auto text-[10px] font-medium ${activeTheme.text}`}>
                      {activeTheme.label}
                    </span>
                  </div>
                  <div className="grid grid-cols-6 gap-2">
                    {TAG_COLOR_THEMES.map((t) => {
                      const selected = t.id === color;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          title={t.label}
                          onClick={() => setColor(t.id)}
                          className={`h-8 w-full rounded-lg transition ${t.swatch} ${
                            selected
                              ? 'scale-105 ring-2 ring-white ring-offset-2 ring-offset-[#070b14]'
                              : 'opacity-70 hover:opacity-100'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* One-word Keyword Tags */}
              <div className="rounded-xl border border-slate-800 bg-[#070b14] p-4 space-y-3">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <Hash size={14} className="text-indigo-400" />
                    <span>One-Word Keyword Tags</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Searchable in Quick Switch with <code className="text-indigo-300">#keyword</code>. Separate with Space, Comma, or Enter.
                  </p>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={keywordInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val.endsWith(',') || val.endsWith(' ')) {
                        commitKeyword(val);
                      } else {
                        setKeywordInput(val);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitKeyword();
                      }
                    }}
                    placeholder="e.g. physics, orbit, transfer..."
                    className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => commitKeyword()}
                    className="shrink-0 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
                  >
                    Add
                  </button>
                </div>

                {keywords.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {keywords.map((kw) => (
                      <span
                        key={kw}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${activeTheme.chip}`}
                      >
                        #{kw}
                        <button
                          type="button"
                          onClick={() => setKeywords((prev) => prev.filter((item) => item !== kw))}
                          className="rounded-full p-0.5 opacity-70 hover:bg-black/30 hover:opacity-100"
                        >
                          <X size={10} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Sentence Tags */}
              <div className="rounded-xl border border-slate-800 bg-[#070b14] p-4 space-y-3">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <MessageSquareQuote size={14} className="text-indigo-400" />
                    <span>Sentence Tags</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Full descriptive phrases or questions. Searchable in Quick Switch with <code className="text-indigo-300">&quot;sentence&quot;</code>.
                  </p>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={sentenceInput}
                    onChange={(e) => setSentenceInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitSentence();
                      }
                    }}
                    placeholder="e.g. how Hohmann transfers save delta-v fuel"
                    className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => commitSentence()}
                    className="shrink-0 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
                  >
                    Add
                  </button>
                </div>

                {sentences.length > 0 && (
                  <div className="space-y-1.5">
                    {sentences.map((s) => (
                      <div
                        key={s}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs text-slate-200"
                      >
                        <span className="min-w-0 flex-1 italic">&ldquo;{s}&rdquo;</span>
                        <button
                          type="button"
                          onClick={() => setSentences((prev) => prev.filter((item) => item !== s))}
                          className="shrink-0 rounded p-1 text-slate-500 transition hover:bg-rose-950/40 hover:text-rose-400"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Save Row */}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => { setEmojiAnchor(null); setIsEditing(false); }}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 transition hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => { void handleSave(); }}
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/30 transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  <Save size={13} />
                  <span>{saving ? 'Saving...' : editingId ? 'Update Tag' : 'Save Tag'}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Quick Switch Tip Banner */}
              <div className="rounded-xl border border-indigo-500/20 bg-indigo-950/20 p-3.5 text-[11px] leading-relaxed text-slate-300">
                <span className="font-semibold text-indigo-300">Quick Switch tip:</span>{' '}
                Find this {itemKind} anytime using{' '}
                <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-indigo-200">@{shortId}</code>,{' '}
                <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-indigo-200">#keyword</code>, or{' '}
                <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-indigo-200">&quot;sentence&quot;</code>.
                Tags are completely optional.
              </div>

              {tags.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-[#070b14]/60 px-6 py-14 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900 text-slate-500">
                    <Tag size={22} className="text-indigo-400" />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-slate-200">No tags yet</p>
                  <p className="mt-1 max-w-xs text-xs text-slate-500">
                    Create optional shortcut tags with an emoji, color theme, keywords, and sentences for instant Quick Switch jumping.
                  </p>
                  <button
                    type="button"
                    onClick={startCreate}
                    className="mt-4 flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/30 transition hover:bg-indigo-500"
                  >
                    <Plus size={14} />
                    <span>Create First Tag</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {tags.map((tag) => {
                    const theme = getTagColorTheme(tag.color);
                    return (
                      <div
                        key={tag.id}
                        className={`rounded-2xl border p-4 transition ${theme.border} ${theme.bg}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-3">
                            <div className={`font-emoji flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-lg ${theme.border} ${theme.bgActive}`}>
                              {tag.emoji || <Tag size={16} className={theme.text} />}
                            </div>
                            <div className="min-w-0 space-y-2">
                              <div className="flex items-center gap-2">
                                <span className={`h-2 w-2 rounded-full ${theme.dot}`} />
                                <span className={`text-xs font-bold ${theme.text}`}>{theme.label}</span>
                                <span className="font-mono text-[10px] text-slate-500">
                                  {(tag.keywords || []).length} kw · {(tag.sentences || []).length} sent
                                </span>
                              </div>

                              {(tag.keywords || []).length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {tag.keywords.map((kw) => (
                                    <span
                                      key={kw}
                                      className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${theme.chip}`}
                                    >
                                      #{kw}
                                    </span>
                                  ))}
                                </div>
                              )}

                              {(tag.sentences || []).length > 0 && (
                                <div className="space-y-1">
                                  {tag.sentences.map((s) => (
                                    <p key={s} className="text-xs italic text-slate-200/90">
                                      &ldquo;{s}&rdquo;
                                    </p>
                                  ))}
                                </div>
                              )}

                              {(tag.keywords || []).length === 0 && (tag.sentences || []).length === 0 && (
                                <p className="text-[11px] italic text-slate-500">
                                  No keywords or sentences attached yet.
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startEdit(tag)}
                              className="rounded-lg border border-slate-700/60 bg-black/30 p-1.5 text-slate-300 transition hover:bg-slate-800 hover:text-white"
                              title="Edit tag"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => { void handleDelete(tag); }}
                              className="rounded-lg border border-slate-700/60 bg-black/30 p-1.5 text-slate-400 transition hover:border-rose-500/40 hover:bg-rose-950/40 hover:text-rose-400"
                              title="Delete tag"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <EmojiPicker
        isOpen={Boolean(emojiAnchor)}
        anchorRect={emojiAnchor}
        onSelect={(em) => setEmoji(em)}
        onClear={() => setEmoji('')}
        onClose={() => setEmojiAnchor(null)}
      />
    </div>
  );
};
