import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { parseMarkdown, type Inline } from '@/utils/assistant';

/** Renders an answer without HTML injection: only paragraphs, lists, bold, code and checked links. */
function InlineText({ parts, onNavigate }: { parts: Inline[]; onNavigate?: () => void }) {
  return <>{parts.map((part, index) => {
    if (part.kind === 'bold') return <strong key={index}>{part.text}</strong>;
    if (part.kind === 'code') return <code key={index} className="rounded bg-muted px-1 text-[0.85em]">{part.text}</code>;
    if (part.kind === 'link') return part.internal
      ? <Link key={index} to={part.href} state={{ helpFrom: 'chat' }} onClick={onNavigate} className="font-medium text-primary underline underline-offset-2">{part.text}</Link>
      : <a key={index} href={part.href} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">{part.text}</a>;
    return <Fragment key={index}>{part.text}</Fragment>;
  })}</>;
}

export default function AssistantMarkdown({ text, onNavigate }: { text: string; onNavigate?: () => void }) {
  return <div className="space-y-2">{parseMarkdown(text).map((block, index) => {
    if (block.kind === 'p') return <p key={index}>{block.lines.map((line, i) => <Fragment key={i}>{i > 0 && <br />}<InlineText parts={line} onNavigate={onNavigate} /></Fragment>)}</p>;
    const List = block.kind === 'ul' ? 'ul' : 'ol';
    return <List key={index} className={block.kind === 'ul' ? 'list-disc space-y-1 pl-5' : 'list-decimal space-y-1 pl-5'}>
      {block.items.map((item, i) => <li key={i}><InlineText parts={item} onNavigate={onNavigate} /></li>)}
    </List>;
  })}</div>;
}
