import { useEffect, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { logWarn } from '../../lib/errorLog';

// Reads a tour step aloud. Plays only when clicked; clicking again stops it,
// and so does leaving the step (it unmounts). Each click starts from the top.
export default function NarrationButton({ src }) {
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef(null);

  const stop = () => {
    const audio = audioRef.current;
    audioRef.current = null;
    audio?.pause();
  };
  useEffect(() => stop, []);

  const toggle = () => {
    if (playing) {
      stop();
      setPlaying(false);
      return;
    }
    const audio = new Audio(src);
    audioRef.current = audio;
    setPlaying(true);
    audio.addEventListener('ended', () => { if (audioRef.current === audio) setPlaying(false); });
    audio.play().catch((err) => {
      // Stopped before it began, which isn't a failure.
      if (audioRef.current !== audio) return;
      setPlaying(false);
      logWarn('Could not play the tour narration', err);
    });
  };

  // The name stays the same while playing (aria-pressed says which), so the
  // slide's live region isn't read out again over the narration.
  return (
    <button type="button" className="slide-tour-speaker" aria-label="Play narration" aria-pressed={playing} title={playing ? 'Stop narration' : 'Play narration'} onClick={toggle}>
      {playing ? <Square size={15} fill="currentColor" /> : <Volume2 size={20} />}
    </button>
  );
}
