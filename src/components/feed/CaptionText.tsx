'use client';

import Link from 'next/link';
import React from 'react';

export function CaptionText({ text }: { text: string }) {
  if (!text) return null;
  const tokens = text.split(/(\s+)/);

  return (
    <p className="text-xs leading-relaxed text-white/95 drop-shadow-sm sm:text-sm">
      {tokens.map((token, idx) => {
        if (/^#[\p{L}\p{N}_]{2,40}$/u.test(token)) {
          const tag = token.slice(1).toLowerCase();
          return (
            <Link
              key={idx}
              href={`/?hashtag=${encodeURIComponent(tag)}`}
              className="font-bold text-cyan-300 hover:underline"
            >
              {token}
            </Link>
          );
        }
        if (/^@[a-zA-Z0-9_.]{3,30}$/.test(token)) {
          const username = token.slice(1).toLowerCase();
          return (
            <Link
              key={idx}
              href={`/profile/${encodeURIComponent(username)}`}
              className="font-bold text-rose-300 hover:underline"
            >
              {token}
            </Link>
          );
        }
        return <React.Fragment key={idx}>{token}</React.Fragment>;
      })}
    </p>
  );
}
