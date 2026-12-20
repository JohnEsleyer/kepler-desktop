import React, { useEffect, useState } from 'react';
import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  DecoratorNode,
  LexicalNode,
  NodeKey,
  ParagraphNode,
  SerializedLexicalNode,
  Spread,
  TextNode,
} from 'lexical';
import { $isCodeNode } from '@lexical/code';
import { TextMatchTransformer } from '@lexical/markdown';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { KaTeXMathViewer } from './KaTeXMathPlugin';

export type SerializedMathNode = Spread<
  {
    equation: string;
    display: boolean;
  },
  SerializedLexicalNode
>;

const MATH_PRESETS: Array<{ label: string; snippet: string }> = [
  { label: 'Fraction', snippet: '\\frac{a}{b}' },
  { label: 'Root', snippet: '\\sqrt{x}' },
  { label: 'Integral', snippet: '\\int_{a}^{b} f(x)\\,\\dd x' },
  { label: 'Sum', snippet: '\\sum_{i=1}^{n} x_i' },
  { label: 'Limit', snippet: '\\lim_{x \\to \\infty} f(x)' },
  { label: 'Deriv', snippet: '\\dv{y}{x}' },
  { label: 'Partial', snippet: '\\pdv{f}{x}' },
  { label: 'Bra-Ket', snippet: '\\braket{\\phi}{\\psi}' },
  { label: 'Norm', snippet: '\\norm{v}' },
  { label: 'Matrix', snippet: '\\begin{pmatrix}\na & b \\\\\nc & d\n\\end{pmatrix}' },
  { label: 'Cases', snippet: '\\begin{cases}\nx, & x \\ge 0 \\\\\n-x, & x < 0\n\\end{cases}' },
  { label: 'Sets', snippet: '\\R, \\N, \\Z, \\Q, \\C' },
];

/**
 * Interactive KaTeX math renderer allowing double-click equation editing.
 */
const InteractiveMathViewer: React.FC<{
  nodeKey: NodeKey;
  math: string;
  block: boolean;
  editor: any;
}> = ({ nodeKey, math, block, editor }) => {
  const [editing, setEditing] = useState(false);
  const [tempMath, setTempMath] = useState(math);

  const save = () => {
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if ($isMathNode(node)) {
        node.setEquation(tempMath.trim());
      }
    });
    setEditing(false);
  };

  return (
    <span
      contentEditable={false}
      className={`group relative cursor-pointer select-none ${
        block ? 'my-2 block w-full' : 'inline-block'
      }`}
      onDoubleClick={() => {
        setTempMath(math);
        setEditing(true);
      }}
      title="Double-click to edit LaTeX formula"
    >
      {block ? (
        <span className="block rounded-xl border border-indigo-500/20 bg-[#060b1a] px-4 py-3 transition hover:border-indigo-400/40">
          <KaTeXMathViewer math={math} block={block} />
        </span>
      ) : (
        <KaTeXMathViewer math={math} block={block} />
      )}
      {editing && (
        <span
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditing(false);
          }}
        >
          <span className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#070b14] p-4 shadow-2xl">
            <span className="mb-2 block text-xs font-bold text-white">Edit LaTeX Equation</span>
            <textarea
              rows={3}
              value={tempMath}
              onChange={(e) => setTempMath(e.target.value)}
              className="w-full resize-none rounded-xl border border-slate-700 bg-slate-900 p-2.5 font-mono text-xs text-indigo-200 outline-none focus:border-indigo-500"
            />
            <span className="my-2 flex flex-wrap gap-1">
              {MATH_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setTempMath(preset.snippet)}
                  className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300 hover:bg-indigo-500/20 hover:text-indigo-200"
                >
                  {preset.label}
                </button>
              ))}
            </span>
            <span className="my-2 block rounded-lg bg-black/50 p-2 text-center">
              <KaTeXMathViewer math={tempMath || '...'} block={block} />
            </span>
            <span className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Apply Formula
              </button>
            </span>
          </span>
        </span>
      )}
    </span>
  );
};

/**
 * A Lexical decorator node that renders a KaTeX expression.
 */
export class MathNode extends DecoratorNode<React.ReactElement> {
  __equation: string;
  __display: boolean;

  static getType(): string {
    return 'math';
  }

  static clone(node: MathNode): MathNode {
    return new MathNode(node.__equation, node.__display, node.__key);
  }

  constructor(equation: string, display = false, key?: NodeKey) {
    super(key);
    this.__equation = equation;
    this.__display = display;
  }

  createDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = this.__display ? 'math-node math-node-block' : 'math-node';
    span.setAttribute('contenteditable', 'false');
    return span;
  }

  updateDOM(): false {
    return false;
  }

  isInline(): boolean {
    return !this.__display;
  }

  getEquation(): string {
    return this.__equation;
  }

  getDisplay(): boolean {
    return this.__display;
  }

  setEquation(equation: string): void {
    const writable = this.getWritable();
    writable.__equation = equation;
  }

  exportJSON(): SerializedMathNode {
    return {
      type: 'math',
      version: 1,
      equation: this.__equation,
      display: this.__display,
    };
  }

  static importJSON(serialized: SerializedMathNode): MathNode {
    return $createMathNode(serialized.equation, serialized.display);
  }

  decorate(editor: any): React.ReactElement {
    return (
      <InteractiveMathViewer
        nodeKey={this.__key}
        math={this.__equation}
        block={this.__display}
        editor={editor}
      />
    );
  }
}

export function $createMathNode(equation: string, display = false): MathNode {
  return new MathNode(equation, display);
}

export function $isMathNode(node: LexicalNode | null | undefined): node is MathNode {
  return node instanceof MathNode;
}

export const MATH_RE =
  /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$(?!\s)(?!\d+\$)([^$\n]*?[^\s$])\$|\\\(([^\n]+?)\\\)/;

/**
 * Normalizes multi-line and block math strings prior to Lexical markdown import
 * so that fenced math, \[...\], and equations like:
 * $$
 * \frac{a}{b}
 * $$
 * are collapsed into clean $$\\frac{a}{b}$$ blocks rather than split into 3 disconnected paragraphs.
 */
export function normalizeMarkdownMath(content: string): string {
  if (!content) return '';

  const normalizeSegment = (segment: string): string => {
    let out = segment;

    // 1. Fenced math blocks -> display math.
    out = out.replace(/```(?:math|latex|katex)\s*\n([\s\S]*?)\n\s*```/gi, (_, eq) => `$$${eq.trim()}$$`);

    // 2. LaTeX display/inline delimiters.
    out = out.replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, (_, eq) => `$$${eq.trim()}$$`);
    out = out.replace(/\\\(([\s\S]*?)\\\)/g, (_, eq) => `$${eq.trim()}$`);

    // 3. Bare environments emitted by LLMs (no $...$ wrapper).
    out = out.replace(
      /(^|\n)[ \t]*(\\begin\{(equation\*?|align\*?|gather\*?|multline\*?|eqnarray\*?|split|aligned|alignedat|gathered|cases|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|array)\}[\s\S]*?\\end\{\3\})[ \t]*(?=\n|$)/g,
      (_, lead, eq) => `${lead}$$${eq.trim()}$$`
    );

    // 4. Collapse multi-line $$ ... $$ into a single line so markdown import
    // does not split the equation across paragraphs. Row separators `\\`
    // remain valid with collapsed whitespace.
    out = out.replace(/\$\$([\s\S]*?)\$\$/g, (_, eq) => {
      const cleaned = eq.replace(/\r?\n[ \t]*/g, ' ').replace(/[ \t]{2,}/g, ' ').trim();
      return `$$${cleaned}$$`;
    });
    out = out.replace(/[ \t]*\$\$[ \t]*\r?\n[ \t]*/g, '\n$$$$').replace(/[ \t]*\r?\n[ \t]*\$\$[ \t]*/g, '$$$$');

    // 5. Bare LaTeX lines (no delimiters). Only wrap lines that look like
    // pure LaTeX so prose containing a stray command is left untouched.
    const isBareLatexLine = (line: string) => {
      const t = line.trim();
      if (!t || t.startsWith('$$') || t.startsWith('$') || t.startsWith('\\')) return false;
      if (!/\\[a-zA-Z]+/.test(t)) return false;
      if (/[.!?]\s+[A-Za-z]/.test(t)) return false;
      if (/\\(?:begin|end)\{/.test(t)) return false;
      const stripped = t.replace(/\\[a-zA-Z]+/g, '').replace(/[{}^_&\\\s\d+\-*/=<>()[\].,;:'|]/g, '');
      return stripped.length <= 2;
    };
    const lines = out.split('\n').map((line) => {
      if (!isBareLatexLine(line)) return line;
      const t = line.trim();
      // Single symbol/short expression -> inline math; longer -> display math.
      return t.length > 28 || /\\frac|\\sum|\\int|\\begin|\\lim/.test(t) ? `$$${t}$$` : `$${t}$`;
    });
    out = lines.join('\n');
    return out;
  };

  // Preserve non-math fenced code blocks untouched.
  const parts = content.split(/(```(?!\s*(?:math|latex|katex))[\s\S]*?```)/gi);
  return parts
    .map((part, index) => {
      if (index % 2 === 1) return part;
      return normalizeSegment(part);
    })
    .join('');
}

function isCurrencyLikeInline(content: string): boolean {
  if (!content) return true;
  // Inline math must not start or end with whitespace: this alone filters
  // "$5 and $10" and most currency ranges.
  if (/^\s|\s$/.test(content)) return true;
  // Pure numbers / comma-separated amounts are almost certainly currency.
  if (/^\d+(?:[.,]\d+)?$/.test(content.trim())) return true;
  if (/^\d[\d,.]*\s?(?:USD|EUR|GBP|usd|eur|gbp)$/.test(content.trim())) return true;
  return false;
}

/**
 * Markdown transformer so `$inline$` and `$$display$$` survive
 * `$convertToMarkdownString` / `$convertFromMarkdownString`.
 */
export const MATH_TRANSFORMER: TextMatchTransformer = {
  dependencies: [MathNode],
  export: (node) => {
    if (!$isMathNode(node)) return null;
    const equation = node.getEquation().trim();
    return node.getDisplay() ? `$$${equation}$$` : `$${equation}$`;
  },
  importRegExp: MATH_RE,
  regExp: MATH_RE,
  replace: (textNode: TextNode, match: RegExpMatchArray) => {
    const full = match[0];
    const rawEquation = match[1] ?? match[2] ?? match[3] ?? match[4] ?? '';
    const isInline = match[3] !== undefined || match[4] !== undefined;
    if (isInline && isCurrencyLikeInline(rawEquation)) return;
    const equation = rawEquation.trim();
    if (!equation) return;

    const text = textNode.getTextContent();
    const index = text.indexOf(full);
    if (index === -1) return;

    const before = text.slice(0, index);
    const after = text.slice(index + full.length);
    const isBlock = match[1] !== undefined || match[2] !== undefined;

    const replacement: LexicalNode[] = [];
    if (before) replacement.push($createTextNode(before));
    replacement.push($createMathNode(equation, isBlock));
    if (after) {
      replacement.push($createTextNode(after));
    } else {
      replacement.push($createTextNode(' '));
    }

    for (const rep of replacement) {
      textNode.insertBefore(rep);
    }
    const sel = $getSelection();
    if ($isRangeSelection(sel) && (sel.anchor.getNode() === textNode || sel.focus.getNode() === textNode)) {
      (replacement[replacement.length - 1] as any).select();
    }
    textNode.remove();
  },
  type: 'text-match',
};

/**
 * Converts freshly typed `$...$` / `$$...$$` text into math nodes live,
 * and reconciles markdown files where `$$` appears as isolated boundary paragraphs.
 */
export function MathPlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    // 1. Reconcile markdown where `$$` is split into isolated paragraphs
    const removeParagraphTransform = editor.registerNodeTransform(ParagraphNode, (pNode) => {
      const text = pNode.getTextContent().trim();
      if (text === '$$') {
        const nextNode = pNode.getNextSibling();
        if (nextNode && $isParagraphNode(nextNode)) {
          const formula = nextNode.getTextContent().trim();
          const endNode = nextNode.getNextSibling();
          if (endNode && $isParagraphNode(endNode) && endNode.getTextContent().trim() === '$$') {
            const mathNode = $createMathNode(formula, true);
            const newP = $createParagraphNode();
            newP.append(mathNode);
            pNode.insertBefore(newP);
            pNode.remove();
            nextNode.remove();
            endNode.remove();
          }
        }
      }
    });

    // 2. Convert inline and display math typed into TextNodes
    const removeTextTransform = editor.registerNodeTransform(TextNode, (node) => {
      const parent = node.getParent();
      if ($isCodeNode(parent)) return;
      if (node.getMode() === 'token') return;

      const text = node.getTextContent();
      const match = MATH_RE.exec(text);
      if (!match || match.index === undefined) return;

      // Respect escaped dollars: \$5 stays literal text.
      if (match.index > 0 && text[match.index - 1] === '\\') return;

      const equation = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? '').trim();
      if (!equation) return;

      const before = text.slice(0, match.index).replace(/\\\$/, '$');
      const after = text.slice(match.index + match[0].length);
      const isBlock = match[1] !== undefined || match[2] !== undefined;

      const replacement: LexicalNode[] = [];
      if (before) replacement.push($createTextNode(before));
      replacement.push($createMathNode(equation, isBlock));
      if (after) {
        replacement.push($createTextNode(after));
      } else {
        replacement.push($createTextNode(' '));
      }

      for (const rep of replacement) {
        node.insertBefore(rep);
      }
      const sel = $getSelection();
      if ($isRangeSelection(sel) && (sel.anchor.getNode() === node || sel.focus.getNode() === node)) {
        (replacement[replacement.length - 1] as any).select();
      }
      node.remove();
    });

    return () => {
      removeParagraphTransform();
      removeTextTransform();
    };
  }, [editor]);

  return null;
}
