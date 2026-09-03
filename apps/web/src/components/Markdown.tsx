import { Fragment, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { findRefs } from "@jevan/shared";
import { CitationChip } from "./CitationChip.js";

interface Props {
  content: string;
  /** Refs that were actually retrieved. Anything else renders as plain text. */
  knownRefs: ReadonlySet<string>;
}

/**
 * Replace bare verse refs inside a text node with CitationChips.
 *
 * Done at the text-node level rather than on the raw markdown string so we never
 * rewrite inside a code span or a link target.
 */
function withChips(text: string, knownRefs: ReadonlySet<string>): ReactNode {
  const matches = findRefs(text);
  if (matches.length === 0) return text;

  const parts: ReactNode[] = [];
  let cursor = 0;
  matches.forEach((m, i) => {
    if (m.index > cursor) parts.push(text.slice(cursor, m.index));
    parts.push(
      <CitationChip key={`${m.ref}-${i}`} ref_={m.ref} known={knownRefs.has(m.ref)} />,
    );
    cursor = m.index + m.raw.length;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));

  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>{p}</Fragment>
      ))}
    </>
  );
}

/**
 * Streaming-safe markdown.
 *
 * Two things matter here:
 *  1. It must tolerate INCOMPLETE markdown. A half-written `**bold` arrives on
 *     nearly every turn, and react-markdown's answer is to render it as literal
 *     text until the closing delimiter arrives — which is exactly what we want,
 *     and why we do not pre-process or "repair" the string. Repairing it would
 *     make the text visibly jump as delimiters resolved.
 *  2. Raw HTML stays disabled. Model output is untrusted input, and there is no
 *     dangerouslySetInnerHTML anywhere in this component.
 */
export function Markdown({ content, knownRefs }: Props): JSX.Element {
  const components: Components = {
    // Chips are injected per text node, inside whatever inline context it sits in.
    p: ({ children }) => <p>{mapChildren(children, knownRefs)}</p>,
    li: ({ children }) => <li>{mapChildren(children, knownRefs)}</li>,
    strong: ({ children }) => <strong>{mapChildren(children, knownRefs)}</strong>,
    em: ({ children }) => <em>{mapChildren(children, knownRefs)}</em>,
    blockquote: ({ children }) => <blockquote>{children}</blockquote>,
    // A model-emitted link is not something we want the reader clicking blind.
    a: ({ children }) => <span>{children}</span>,
  };

  return (
    <div className="prose-jevan">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
}

function mapChildren(children: ReactNode, knownRefs: ReadonlySet<string>): ReactNode {
  if (typeof children === "string") return withChips(children, knownRefs);
  if (Array.isArray(children)) {
    return children.map((child, i) =>
      typeof child === "string" ? (
        <Fragment key={i}>{withChips(child, knownRefs)}</Fragment>
      ) : (
        <Fragment key={i}>{child}</Fragment>
      ),
    );
  }
  return children;
}
