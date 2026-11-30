'use client';

import { useState } from 'react';
import { regeneratePublicPhotoVariantsBatchAction } from '@/photo/actions';

const BATCH_SIZE = 6;

export default function RegeneratePublicPhotoVariantsButton() {
  const [isPending, setIsPending] = useState(false);
  const [message, setMessage] = useState('');

  const regenerateAll = async () => {
    if (isPending) return;

    setIsPending(true);
    setMessage('Preparing photo variants…');

    let offset = 0;
    const failedIds: string[] = [];

    try {
      while (true) {
        const result = await regeneratePublicPhotoVariantsBatchAction(offset, BATCH_SIZE);
        failedIds.push(...result.failedIds);
        offset += result.processed;
        setMessage(`Rebuilt ${offset} public photos…`);

        if (result.processed < BATCH_SIZE) break;
      }

      setMessage(failedIds.length > 0
        ? `Rebuilt ${offset}; ${failedIds.length} failed (${failedIds.join(', ')})`
        : `Image variants rebuilt for ${offset} public photos`);
    } catch {
      setMessage(`Stopped after ${offset} photos. Retry to continue.`);
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="button"
        disabled={isPending}
        onClick={regenerateAll}
      >
        {isPending ? 'Rebuilding…' : 'Rebuild public image variants'}
      </button>
      {message && <span className="text-xs text-dim">{message}</span>}
    </div>
  );
}
