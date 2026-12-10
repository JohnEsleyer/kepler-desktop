import React, { useEffect, useRef } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

/**
 * Kepler math shorthands shared by the desktop KaTeX renderer and the Android
 * KaTeX view. Keys include the leading backslash, values are KaTeX expansions.
 */
export const KEPLER_KATEX_MACROS: Record<string, string> = {
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\Q': '\\mathbb{Q}',
  '\\C': '\\mathbb{C}',
  '\\F': '\\mathbb{F}',
  '\\H': '\\mathbb{H}',
  '\\dd': '\\mathrm{d}',
  '\\dv': '\\frac{\\mathrm{d}#1}{\\mathrm{d}#2}',
  '\\pdv': '\\frac{\\partial #1}{\\partial #2}',
  '\\grad': '\\nabla',
  '\\curl': '\\nabla \\times',
  '\\divg': '\\nabla \\cdot',
  '\\ket': '\\left|#1\\right\\rangle',
  '\\bra': '\\left\\langle#1\\right|',
  '\\braket': '\\left\\langle#1\\middle|#2\\right\\rangle',
  '\\expval': '\\left\\langle#1\\right\\rangle',
  '\\abs': '\\left|#1\\right|',
  '\\norm': '\\left\\|#1\\right\\|',
  '\\inner': '\\left\\langle#1, #2\\right\\rangle',
  '\\floor': '\\left\\lfloor#1\\right\\rfloor',
  '\\ceil': '\\left\\lceil#1\\right\\rceil',
  '\\T': '^{\\mathsf{T}}',
  '\\dag': '^{\\dagger}',
};

/**
 * Renders a LaTeX expression with KaTeX. Used by the Lexical math decorator
 * node and anywhere else a formula needs to be displayed.
 */
export const KaTeXMathViewer: React.FC<{ math: string; block?: boolean }> = ({ math, block }) => {
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    try {
      katex.render(math, containerRef.current, {
        displayMode: !!block,
        throwOnError: false,
        strict: false,
        trust: true,
        macros: KEPLER_KATEX_MACROS,
      });
    } catch {
      containerRef.current.textContent = math;
    }
  }, [math, block]);

  return (
    <span
      ref={containerRef}
      contentEditable={false}
      className={
        block
          ? 'my-2 block w-full overflow-x-auto overflow-y-hidden text-center scrollbar-none'
          : 'mx-1 inline-block align-middle'
      }
    />
  );
};
