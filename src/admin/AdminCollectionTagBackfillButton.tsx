'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { backfillTopLevelCollectionTagsAction } from '@/album/actions';

export default function AdminCollectionTagBackfillButton() {
  const router = useRouter();
  const [isRunning, setIsRunning] = useState(false);
  const [summary, setSummary] = useState('');

  const handleClick = async () => {
    setIsRunning(true);
    setSummary('');
    try {
      const response = await backfillTopLevelCollectionTagsAction();
      if ('results' in response && Array.isArray(response.results)) {
        const text = response.results.length
          ? response.results
            .map(item => `${item.slug} (#${item.tag}): +${item.newlyTaggedCount}/${item.totalPhotos}`)
            .join(' · ')
          : 'No collection photos needed tagging.';
        setSummary(text);
        router.refresh();
      }
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="button"
        disabled={isRunning}
        onClick={() => void handleClick()}
      >
        {isRunning ? 'Tagging…' : 'Backfill collection tags'}
      </button>
      {summary && (
        <span className="text-xs text-emerald-700 dark:text-emerald-400">
          {summary}
        </span>
      )}
    </div>
  );
}
