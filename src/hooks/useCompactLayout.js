import { useEffect, useState } from 'react';
import { COMPACT_LAYOUT_QUERY } from '../lib/config';

// Matches phones and touch-only tablets (complement of WIDE_LAYOUT_QUERY).
export default function useCompactLayout() {
  const [compact, setCompact] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia(COMPACT_LAYOUT_QUERY).matches
  ));

  useEffect(() => {
    const media = window.matchMedia(COMPACT_LAYOUT_QUERY);
    const onChange = () => setCompact(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return compact;
}
