'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

interface TickerItem {
  text: string;
  link: string | null;
}

export function NewsTicker() {
  const [items, setItems] = useState<TickerItem[]>([]);

  useEffect(() => {
    fetch('/api/ticker')
      .then(res => res.json())
      .then((data: TickerItem[]) => {
        if (Array.isArray(data) && data.length > 0) setItems(data);
      })
      .catch(() => {});
  }, []);

  if (items.length === 0) return null;

  const separator = <span className="mx-3 text-blue-500/40 select-none">&#x25C6;</span>;

  const content = items.map((item, i) => (
    <span key={i} className="inline-flex items-center whitespace-nowrap">
      {i > 0 && separator}
      {item.link ? (
        <Link href={item.link} className="hover:underline hover:text-blue-400 transition-colors">
          {item.text}
        </Link>
      ) : (
        <span>{item.text}</span>
      )}
    </span>
  ));

  return (
    <div className="w-full bg-[#060D1B] border-b border-navy-800 overflow-hidden group">
      <div className="h-7 flex items-center">
        <div className="animate-marquee group-hover:[animation-play-state:paused] inline-flex items-center">
          <span className="inline-flex items-center text-xs text-white/70 font-sans">
            {content}
          </span>
          {separator}
          <span className="inline-flex items-center text-xs text-white/70 font-sans">
            {content}
          </span>
        </div>
      </div>
    </div>
  );
}
